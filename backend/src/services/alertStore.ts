import fs from 'fs';
import path from 'path';
import type Database from 'better-sqlite3';
import { getIdentityDb } from '../identity/db';
import type { Alert, AlertStatus, CreateAlertInput, PatchAlertInput } from '../types/alert';

/**
 * Price alert persistence — one row per alert in the `alerts` table (identity database;
 * plain SQL so it moves to Postgres with the rest).
 *
 * Only ACTIVE alerts are also kept in memory, indexed by instrument, because the engine
 * reads them every few seconds. Everything else (paused, triggered, expired, per-user
 * lists) is read from the database on demand, so memory grows with what is being
 * watched, not with history.
 */

type EngineFields = Partial<Pick<Alert, 'status' | 'triggerCount' | 'lastTriggeredAt' | 'lastTriggerPrice' | 'lastFiredBarSec'>>;

interface AlertRow {
  id: string;
  user_id: number;
  contract_id: string;
  contract_name: string | null;
  condition_type: string;
  trigger_price: number;
  timeframe: string;
  repeat: string;
  label: string | null;
  expires_at: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  trigger_count: number;
  last_triggered_at: string | null;
  last_trigger_price: number | null;
  last_fired_bar_sec: number | null;
}

const COLUMNS: Record<keyof Omit<Alert, 'id'>, keyof AlertRow> = {
  userId: 'user_id',
  contractId: 'contract_id',
  contractName: 'contract_name',
  conditionType: 'condition_type',
  triggerPrice: 'trigger_price',
  timeframe: 'timeframe',
  repeat: 'repeat',
  label: 'label',
  expiresAt: 'expires_at',
  status: 'status',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  triggerCount: 'trigger_count',
  lastTriggeredAt: 'last_triggered_at',
  lastTriggerPrice: 'last_trigger_price',
  lastFiredBarSec: 'last_fired_bar_sec',
};

function fromRow(r: AlertRow): Alert {
  const a: Alert = {
    id: r.id,
    userId: r.user_id,
    contractId: r.contract_id,
    conditionType: r.condition_type as Alert['conditionType'],
    triggerPrice: r.trigger_price,
    timeframe: r.timeframe,
    repeat: r.repeat as Alert['repeat'],
    status: r.status as AlertStatus,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    triggerCount: r.trigger_count,
  };
  if (r.contract_name != null) a.contractName = r.contract_name;
  if (r.label != null) a.label = r.label;
  if (r.expires_at != null) a.expiresAt = r.expires_at;
  if (r.last_triggered_at != null) a.lastTriggeredAt = r.last_triggered_at;
  if (r.last_trigger_price != null) a.lastTriggerPrice = r.last_trigger_price;
  if (r.last_fired_bar_sec != null) a.lastFiredBarSec = r.last_fired_bar_sec;
  return a;
}

function toRow(a: Alert): AlertRow {
  return {
    id: a.id,
    user_id: a.userId,
    contract_id: a.contractId,
    contract_name: a.contractName ?? null,
    condition_type: a.conditionType,
    trigger_price: a.triggerPrice,
    timeframe: a.timeframe,
    repeat: a.repeat,
    label: a.label ?? null,
    expires_at: a.expiresAt ?? null,
    status: a.status,
    created_at: a.createdAt,
    updated_at: a.updatedAt,
    trigger_count: a.triggerCount,
    last_triggered_at: a.lastTriggeredAt ?? null,
    last_trigger_price: a.lastTriggerPrice ?? null,
    last_fired_bar_sec: a.lastFiredBarSec ?? null,
  };
}

// ---------------------------------------------------------------------------
// Database
// ---------------------------------------------------------------------------

let db: Database.Database | null = null;
let stmts: ReturnType<typeof prepare> | null = null;

function prepare(d: Database.Database) {
  const cols = Object.values(COLUMNS);
  return {
    insert: d.prepare(
      `INSERT OR IGNORE INTO alerts (id, ${cols.join(', ')}) VALUES (@id, ${cols.map((c) => `@${c}`).join(', ')})`,
    ),
    update: d.prepare(
      `UPDATE alerts SET ${cols.filter((c) => c !== 'user_id').map((c) => `${c} = @${c}`).join(', ')} WHERE id = @id`,
    ),
    remove: d.prepare('DELETE FROM alerts WHERE id = ?'),
    byId: d.prepare('SELECT * FROM alerts WHERE id = ?'),
    byUser: d.prepare('SELECT * FROM alerts WHERE user_id = ? ORDER BY created_at'),
    active: d.prepare("SELECT * FROM alerts WHERE status = 'active'"),
    countLive: d.prepare("SELECT COUNT(*) AS n FROM alerts WHERE user_id = ? AND status IN ('active', 'paused')"),
    userExists: d.prepare('SELECT 1 FROM users WHERE id = ?'),
  };
}

function statements(): NonNullable<typeof stmts> {
  if (stmts) return stmts;
  db = getIdentityDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS alerts (
      id                 TEXT    PRIMARY KEY,
      user_id            INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      contract_id        TEXT    NOT NULL,
      contract_name      TEXT,
      condition_type     TEXT    NOT NULL,
      trigger_price      REAL    NOT NULL,
      timeframe          TEXT    NOT NULL,
      repeat             TEXT    NOT NULL,
      label              TEXT,
      expires_at         TEXT,
      status             TEXT    NOT NULL,
      created_at         TEXT    NOT NULL,
      updated_at         TEXT    NOT NULL,
      trigger_count      INTEGER NOT NULL DEFAULT 0,
      last_triggered_at  TEXT,
      last_trigger_price REAL,
      last_fired_bar_sec INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_alerts_user   ON alerts (user_id);
    CREATE INDEX IF NOT EXISTS idx_alerts_status ON alerts (status);
  `);
  stmts = prepare(db);
  return stmts;
}

/** One-time import of the old data/alerts.json file; the file is renamed afterwards. */
function importLegacyFile(): void {
  const file = path.join(__dirname, '..', '..', 'data', 'alerts.json');
  if (!fs.existsSync(file)) return;
  const s = statements();
  let imported = 0;
  let skipped = 0;
  try {
    const loaded = JSON.parse(fs.readFileSync(file, 'utf-8')) as Alert[];
    db!.transaction(() => {
      for (const a of Array.isArray(loaded) ? loaded : []) {
        // Alerts are for signed-in accounts only; drop guest leftovers and deleted accounts.
        if (typeof a.userId !== 'number' || !s.userExists.get(a.userId)) { skipped++; continue; }
        if (s.insert.run(toRow(a)).changes) imported++;
      }
    })();
    fs.renameSync(file, `${file}.migrated`);
    console.log(`[alertStore] imported ${imported} alert(s) from alerts.json (${skipped} skipped)`);
  } catch (err) {
    console.error('[alertStore] alerts.json import failed — file left in place:', err instanceof Error ? err.message : err);
  }
}

// ---------------------------------------------------------------------------
// In-memory index of active alerts (what the engine evaluates)
// ---------------------------------------------------------------------------

const activeByContract = new Map<string, Map<string, Alert>>();
let activeCount = 0;

function indexAdd(a: Alert): void {
  let m = activeByContract.get(a.contractId);
  if (!m) { m = new Map(); activeByContract.set(a.contractId, m); }
  if (!m.has(a.id)) activeCount++;
  m.set(a.id, a);
}

function indexRemove(a: Pick<Alert, 'id' | 'contractId'>): void {
  const m = activeByContract.get(a.contractId);
  if (!m?.delete(a.id)) return;
  activeCount--;
  if (m.size === 0) activeByContract.delete(a.contractId);
}

function reindex(prev: Alert | null, next: Alert | null): void {
  if (prev) indexRemove(prev);
  if (next?.status === 'active') indexAdd(next);
}

let loaded = false;
function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  importLegacyFile();
  for (const r of statements().active.all() as AlertRow[]) indexAdd(fromRow(r));
}

let counter = 0;
function nextId(): string {
  counter++;
  return `alert_${Date.now()}_${counter}`;
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export function getForUser(userId: number): Alert[] {
  return (statements().byUser.all(userId) as AlertRow[]).map(fromRow);
}

/** Alerts still watching the market (active or paused) — what the per-account cap counts. */
export function countLiveForUser(userId: number): number {
  return (statements().countLive.get(userId) as { n: number }).n;
}

export function getById(id: string): Alert | undefined {
  const r = statements().byId.get(id) as AlertRow | undefined;
  return r ? fromRow(r) : undefined;
}

/** Active alerts grouped by instrument. Read-only view — don't mutate. */
export function getActiveByContract(): ReadonlyMap<string, ReadonlyMap<string, Alert>> {
  ensureLoaded();
  return activeByContract;
}

export function countActive(): number {
  ensureLoaded();
  return activeCount;
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

export function create(input: CreateAlertInput, userId: number): Alert {
  ensureLoaded();
  const now = new Date().toISOString();
  const alert: Alert = {
    ...input,
    id: nextId(),
    userId,
    status: 'active',
    createdAt: now,
    updatedAt: now,
    triggerCount: 0,
  };
  statements().insert.run(toRow(alert));
  reindex(null, alert);
  return alert;
}

/** Merge fields into an alert (user edits and engine bookkeeping alike). */
export function update(id: string, patch: PatchAlertInput & EngineFields): Alert | null {
  ensureLoaded();
  const prev = getById(id);
  if (!prev) return null;
  const next: Alert = { ...prev, ...patch, updatedAt: new Date().toISOString() };
  // A field patched to undefined (e.g. clearing expiresAt) must be dropped, not kept.
  for (const k of Object.keys(patch) as (keyof Alert)[]) {
    if (patch[k as keyof typeof patch] === undefined) delete next[k];
  }
  statements().update.run(toRow(next));
  reindex(prev, next);
  return next;
}

/** Drop an alert from the active index when its row is gone (e.g. its account was deleted). */
export function evict(alert: Pick<Alert, 'id' | 'contractId'>): void {
  indexRemove(alert);
}

export function remove(id: string): boolean {
  ensureLoaded();
  const prev = getById(id);
  if (!prev) return false;
  statements().remove.run(id);
  reindex(prev, null);
  return true;
}
