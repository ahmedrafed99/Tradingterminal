import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

// ---------------------------------------------------------------------------
// Shared chart-history cache.
//
// Every history request the server forwards to an exchange (public exchanges and
// broker connections) goes through getBarsCached. Closed bars are kept in SQLite
// per series (source + instrument + timeframe), so each stretch of history is
// fetched from the exchange once and then served to every user. Only the gap
// since the newest stored bar (plus 2 periods of overlap, to pick up corrections)
// is fetched again.
//
// Per series a single contiguous coverage range is tracked:
//   from_ms: every bar with t >= from_ms (and < to_ms) is stored
//   to_ms:   exclusive; bars with t < to_ms are closed and stored
// Requests for the same series run one at a time, so simultaneous loads of a
// popular chart share one upstream request. A just-fetched tail (newest bars,
// including the forming one) is reused for TAIL_FRESH_MS.
//
// Month (unit 6) and tick (unit 7) bars have no fixed period and pass through.
// ---------------------------------------------------------------------------

export interface CachedBar { t: string; o: number; h: number; l: number; c: number; v: number }

/** Fetches bars for [startMs, endMs] from the exchange — newest `limit` bars, any order. */
export type UpstreamFetch = (q: { startMs: number; endMs: number; limit: number; includePartialBar: boolean }) => Promise<CachedBar[]>;

export interface CachedBarsRequest {
  /** Series identity, e.g. `pub:binance:perpetual:BTCUSDT|2|1`. */
  key: string;
  unit: number;
  unitNumber: number;
  startMs: number;
  endMs: number;
  limit: number;
  includePartialBar: boolean;
  fetch: UpstreamFetch;
}

const UNIT_SECONDS: Record<number, number> = { 1: 1, 2: 60, 3: 3600, 4: 86_400, 5: 604_800 };

/** How long a just-fetched tail (newest bars) is reused before asking the exchange again. */
const TAIL_FRESH_MS = 5_000;
/** Largest single upstream request the cache makes (broker APIs cap at 20000). */
const MAX_UPSTREAM_LIMIT = 20_000;
/** Total bars kept across all series; least recently used series are dropped beyond this. */
const MAX_TOTAL_BARS = 10_000_000;
/** Newest bars kept per series. */
const MAX_BARS_PER_SERIES = 500_000;
/** Series not requested for this long are dropped. */
const MAX_IDLE_MS = 30 * 86_400_000;
const EVICT_EVERY_MS = 60 * 60_000;

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'bar-cache.db');

let db: Database.Database | null = null;
let evictTimer: ReturnType<typeof setInterval> | null = null;

interface Meta { key: string; from_ms: number; to_ms: number; last_used: number }
interface Row { t: number; o: number; h: number; l: number; c: number; v: number }

function createSchema(d: Database.Database): void {
  d.exec(`
    CREATE TABLE IF NOT EXISTS bar_series (
      key       TEXT    PRIMARY KEY,
      from_ms   INTEGER NOT NULL,
      to_ms     INTEGER NOT NULL,
      last_used INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS bars (
      key TEXT    NOT NULL,
      t   INTEGER NOT NULL,
      o   REAL NOT NULL, h REAL NOT NULL, l REAL NOT NULL, c REAL NOT NULL, v REAL NOT NULL,
      PRIMARY KEY (key, t)
    ) WITHOUT ROWID;
  `);
}

function getDb(): Database.Database {
  if (db) return db;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  createSchema(db);
  if (!evictTimer) {
    evictTimer = setInterval(() => { try { evict(); } catch (err) { console.error('[barCache] evict', err); } }, EVICT_EVERY_MS);
    evictTimer.unref?.();
  }
  return db;
}

/** Test hook: use another database file (e.g. ':memory:'). */
export function _useDatabaseForTests(file: string): void {
  db?.close();
  db = new Database(file);
  createSchema(db);
  tails.clear();
  locks.clear();
}

export function isCacheable(unit: number, unitNumber: number): boolean {
  return UNIT_SECONDS[unit] !== undefined && unitNumber > 0;
}

// ---------------------------------------------------------------------------
// Per-series lock and tail memo
// ---------------------------------------------------------------------------

const locks = new Map<string, Promise<unknown>>();

function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const run = prev.catch(() => undefined).then(fn);
  const tail = run.catch(() => undefined);
  locks.set(key, tail);
  void tail.then(() => { if (locks.get(key) === tail) locks.delete(key); });
  return run;
}

/** Newest bars from the last tail fetch per series, including the forming bar. */
const tails = new Map<string, { at: number; endMs: number; partial: boolean; bars: Row[] }>();

// ---------------------------------------------------------------------------
// Storage helpers
// ---------------------------------------------------------------------------

function toRows(bars: CachedBar[]): Row[] {
  const byT = new Map<number, Row>();
  for (const b of bars) {
    const t = new Date(b.t).getTime();
    if (!Number.isFinite(t)) continue;
    byT.set(t, { t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v ?? 0 });
  }
  return [...byT.values()].sort((a, b) => a.t - b.t);
}

function toBar(r: Row): CachedBar {
  return { t: new Date(r.t).toISOString(), o: r.o, h: r.h, l: r.l, c: r.c, v: r.v };
}

function getMeta(key: string): Meta | null {
  return (getDb().prepare('SELECT * FROM bar_series WHERE key = ?').get(key) as Meta | undefined) ?? null;
}

function saveMeta(m: Meta): void {
  getDb().prepare(`INSERT INTO bar_series (key, from_ms, to_ms, last_used) VALUES (@key, @from_ms, @to_ms, @last_used)
             ON CONFLICT(key) DO UPDATE SET from_ms = @from_ms, to_ms = @to_ms, last_used = @last_used`)
    .run({ key: m.key, from_ms: m.from_ms, to_ms: m.to_ms, last_used: m.last_used });
}

function storeRows(key: string, rows: Row[]): void {
  if (rows.length === 0) return;
  const stmt = getDb().prepare('INSERT OR REPLACE INTO bars (key, t, o, h, l, c, v) VALUES (?, ?, ?, ?, ?, ?, ?)');
  getDb().transaction((rs: Row[]) => { for (const r of rs) stmt.run(key, r.t, r.o, r.h, r.l, r.c, r.v); })(rows);
}

function clearSeries(key: string): void {
  getDb().prepare('DELETE FROM bars WHERE key = ?').run(key);
}

function readRange(key: string, startMs: number, endMs: number, limit: number): Row[] {
  const rows = getDb()
    .prepare('SELECT t, o, h, l, c, v FROM bars WHERE key = ? AND t >= ? AND t <= ? ORDER BY t DESC LIMIT ?')
    .all(key, startMs, endMs, limit) as Row[];
  return rows.reverse();
}

function countRange(key: string, startMs: number, endMs: number): number {
  return (getDb().prepare('SELECT COUNT(*) AS n FROM bars WHERE key = ? AND t >= ? AND t <= ?').get(key, startMs, endMs) as { n: number }).n;
}

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

/** Bars for the request, oldest first: newest `limit` bars in [startMs, endMs]. */
export function getBarsCached(req: CachedBarsRequest): Promise<CachedBar[]> {
  if (!isCacheable(req.unit, req.unitNumber)) {
    return req.fetch({ startMs: req.startMs, endMs: req.endMs, limit: req.limit, includePartialBar: req.includePartialBar });
  }
  return withLock(req.key, () => serve(req));
}

async function serve(req: CachedBarsRequest): Promise<CachedBar[]> {
  const { key, startMs, endMs, limit } = req;
  const P = UNIT_SECONDS[req.unit] * req.unitNumber * 1000;
  const now = Date.now();
  /** Exclusive bound: bars with t < closedBefore are finished. */
  const closedBefore = Math.min(endMs, now - P) + 1;

  let meta = getMeta(key);

  // Nothing stored, or the request doesn't touch what is stored: fetch it all and
  // make it the series' coverage (replacing an unrelated older block).
  if (!meta || endMs < meta.from_ms || startMs > meta.to_ms) {
    const rows = toRows(await req.fetch({ startMs, endMs, limit, includePartialBar: req.includePartialBar }));
    const closed = rows.filter((r) => r.t < closedBefore);
    const truncated = rows.length >= limit;
    const from = truncated && rows.length > 0 ? rows[0].t : startMs;
    // Keep one coverage block per series: a newer block replaces the stored one,
    // an older unrelated one is served but not stored.
    if (closed.length > 0 && (!meta || from >= meta.to_ms)) {
      clearSeries(key);
      storeRows(key, closed);
      saveMeta({ key, from_ms: from, to_ms: closedBefore, last_used: now });
    }
    if (req.includePartialBar) tails.set(key, { at: now, endMs, partial: true, bars: rows.filter((r) => r.t >= closedBefore - 2 * P) });
    const out = rows.length > limit ? rows.slice(rows.length - limit) : rows;
    return out.map(toBar);
  }

  // ── Tail: bars newer than what is stored ─────────────────────────────────────
  let partialRows: Row[] = [];
  if (endMs >= meta.to_ms) {
    const memo = tails.get(key);
    const memoUsable = memo && now - memo.at < TAIL_FRESH_MS && memo.endMs >= Math.min(endMs, now) - TAIL_FRESH_MS
      && (memo.partial || !req.includePartialBar);
    if (memoUsable) {
      // Everything newer than what is stored — including a bar that closed since
      // the memo was taken (it isn't in the database yet).
      partialRows = memo!.bars.filter((r) => r.t >= meta!.to_ms && r.t <= endMs);
    } else {
      const tailStart = meta.to_ms - 2 * P;
      const need = Math.min(Math.ceil((endMs - tailStart) / P) + 10, MAX_UPSTREAM_LIMIT);
      const rows = toRows(await req.fetch({ startMs: tailStart, endMs, limit: need, includePartialBar: req.includePartialBar }));
      const connects = rows.length < need || (rows.length > 0 && rows[0].t <= meta.to_ms);
      const closed = rows.filter((r) => r.t < closedBefore);
      if (connects) {
        storeRows(key, closed);
        meta = { ...meta, to_ms: Math.max(meta.to_ms, closedBefore) };
      } else {
        // Gap too wide for one request: restart coverage from the fetched block.
        clearSeries(key);
        storeRows(key, closed);
        meta = { ...meta, from_ms: rows[0].t, to_ms: closedBefore };
      }
      partialRows = rows.filter((r) => r.t >= closedBefore);
      tails.set(key, { at: now, endMs, partial: req.includePartialBar, bars: rows.filter((r) => r.t >= closedBefore - 2 * P) });
    }
  }

  // ── Head: older bars, only when the stored ones can't fill the limit ─────────
  if (startMs < meta.from_ms) {
    const have = countRange(key, meta.from_ms, endMs) + partialRows.length;
    if (have < limit) {
      const need = Math.min(limit - have, MAX_UPSTREAM_LIMIT);
      const headEnd = meta.from_ms - 1;
      const rows = toRows(await req.fetch({ startMs, endMs: headEnd, limit: need, includePartialBar: false }))
        .filter((r) => r.t <= headEnd);
      storeRows(key, rows);
      // Fewer than asked for means the exchange has nothing else in [startMs, from).
      meta = { ...meta, from_ms: rows.length >= need && rows.length > 0 ? rows[0].t : startMs };
    }
  }

  saveMeta({ ...meta, last_used: now });

  const closedLimit = Math.max(0, limit - partialRows.length);
  const storedEnd = Math.min(endMs, meta.to_ms - 1);
  const closedRows = readRange(key, Math.max(startMs, meta.from_ms), storedEnd, closedLimit);
  const all = [...closedRows, ...partialRows.filter((r) => r.t > storedEnd)];
  return (all.length > limit ? all.slice(all.length - limit) : all).map(toBar);
}

// ---------------------------------------------------------------------------
// Eviction
// ---------------------------------------------------------------------------

export function evict(nowMs = Date.now()): void {
  const d = getDb();
  const all = d.prepare(`SELECT s.key, s.from_ms, s.to_ms, s.last_used, COALESCE(n.count, 0) AS count
                         FROM bar_series s LEFT JOIN (SELECT key, COUNT(*) AS count FROM bars GROUP BY key) n ON n.key = s.key
                         ORDER BY s.last_used DESC`).all() as Array<Meta & { count: number }>;
  let total = 0;
  const drop: string[] = [];
  for (const m of all) {
    if (nowMs - m.last_used > MAX_IDLE_MS || total + m.count > MAX_TOTAL_BARS) { drop.push(m.key); continue; }
    if (m.count > MAX_BARS_PER_SERIES) {
      // Trim the oldest bars and move the coverage start up.
      const cut = d.prepare('SELECT t FROM bars WHERE key = ? ORDER BY t DESC LIMIT 1 OFFSET ?').get(m.key, MAX_BARS_PER_SERIES - 1) as { t: number } | undefined;
      if (cut) {
        d.prepare('DELETE FROM bars WHERE key = ? AND t < ?').run(m.key, cut.t);
        saveMeta({ ...m, from_ms: cut.t });
        m.count = MAX_BARS_PER_SERIES;
      }
    }
    total += m.count;
  }
  if (drop.length === 0) return;
  d.transaction((keys: string[]) => {
    for (const k of keys) {
      d.prepare('DELETE FROM bars WHERE key = ?').run(k);
      d.prepare('DELETE FROM bar_series WHERE key = ?').run(k);
      tails.delete(k);
    }
  })(drop);
}
