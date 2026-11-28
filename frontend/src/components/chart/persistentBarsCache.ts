import type { Bar } from '../../services/marketDataService';

/**
 * Chart history kept in IndexedDB across sessions, keyed like sharedBarsCache
 * (`${contractId}:${unit}:${unitNumber}`). On the next load the chart starts from
 * these bars and only fetches the gap up to now (see useHistoricalBars).
 *
 * Only closed bars are stored: the last bar of a saved array may still be forming,
 * so it is dropped. The incremental fetch re-reads a couple of periods before the
 * last stored bar anyway, so recent corrections from the exchange are picked up.
 *
 * Tick charts are never stored (no fixed period, no incremental fetch).
 *
 * Two object stores: `bars` holds the arrays, `meta` holds small LRU records so
 * eviction never has to read the bar arrays.
 */

const DB_NAME = 'ChartHistory';
const DB_VERSION = 1;
const BARS = 'bars';
const META = 'meta';

/** Most instrument+timeframe series kept; least recently used are dropped first. */
const MAX_SERIES = 60;
/** Newest bars kept per series (~80 bytes each). */
const MAX_BARS_PER_SERIES = 200_000;

interface SeriesMeta { key: string; savedAt: number; lastUsed: number; count: number }
export interface PersistedSeries { bars: Bar[]; savedAt: number }

let dbPromise: Promise<IDBDatabase | null> | null = null;
/** Keys known to be stored — lets hasPersistedBars stay synchronous. */
const knownKeys = new Set<string>();

function openDB(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const name of [BARS, META]) {
          if (db.objectStoreNames.contains(name)) db.deleteObjectStore(name);
        }
        db.createObjectStore(BARS);
        db.createObjectStore(META, { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null); // IndexedDB unavailable (private mode, blocked storage)
    }
  });
  return dbPromise;
}

function isTickKey(key: string): boolean {
  return key.split(':').slice(-2)[0] === '7';
}

function txDone(tx: IDBTransaction): Promise<boolean> {
  return new Promise((resolve) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
    tx.onabort = () => resolve(false);
  });
}

// Fill knownKeys at startup.
if (typeof indexedDB !== 'undefined') {
  void openDB().then((db) => {
    if (!db) return;
    try {
      const req = db.transaction(META, 'readonly').objectStore(META).getAllKeys();
      req.onsuccess = () => { for (const k of req.result) knownKeys.add(String(k)); };
    } catch { /* ignore */ }
  });
}

export function hasPersistedBars(key: string): boolean {
  return knownKeys.has(key);
}

export async function loadPersistedBars(key: string): Promise<PersistedSeries | null> {
  if (isTickKey(key)) return null;
  const db = await openDB();
  if (!db) return null;
  try {
    const tx = db.transaction([BARS, META], 'readwrite');
    const barsReq = tx.objectStore(BARS).get(key);
    const metaStore = tx.objectStore(META);
    const metaReq = metaStore.get(key);
    metaReq.onsuccess = () => {
      const meta = metaReq.result as SeriesMeta | undefined;
      if (meta) metaStore.put({ ...meta, lastUsed: Date.now() }); // LRU touch
    };
    if (!(await txDone(tx))) return null;
    const bars = barsReq.result as Bar[] | undefined;
    const meta = metaReq.result as SeriesMeta | undefined;
    if (!Array.isArray(bars) || bars.length === 0 || !meta) return null;
    return { bars, savedAt: meta.savedAt };
  } catch {
    return null;
  }
}

/** Saves the closed bars of a series (drops the trailing, possibly forming bar). */
export function persistBars(key: string, bars: Bar[]): void {
  if (isTickKey(key) || bars.length < 2) return;
  const closed = bars.slice(Math.max(0, bars.length - 1 - MAX_BARS_PER_SERIES), bars.length - 1);
  void (async () => {
    if (await writeSeries(key, closed)) { await evictOldSeries(MAX_SERIES); return; }
    // Likely out of quota — free half the series and try once more.
    await evictOldSeries(Math.floor(MAX_SERIES / 2));
    await writeSeries(key, closed);
  })();
}

async function writeSeries(key: string, bars: Bar[]): Promise<boolean> {
  const db = await openDB();
  if (!db) return false;
  try {
    const now = Date.now();
    const tx = db.transaction([BARS, META], 'readwrite');
    tx.objectStore(BARS).put(bars, key);
    tx.objectStore(META).put({ key, savedAt: now, lastUsed: now, count: bars.length } satisfies SeriesMeta);
    const ok = await txDone(tx);
    if (ok) knownKeys.add(key);
    return ok;
  } catch {
    return false;
  }
}

/** Drops least-recently-used series beyond `keep`. */
async function evictOldSeries(keep: number): Promise<void> {
  const db = await openDB();
  if (!db) return;
  try {
    const tx = db.transaction([BARS, META], 'readwrite');
    const metaStore = tx.objectStore(META);
    const req = metaStore.getAll();
    req.onsuccess = () => {
      const all = req.result as SeriesMeta[];
      if (all.length <= keep) return;
      all.sort((a, b) => b.lastUsed - a.lastUsed);
      for (const m of all.slice(keep)) {
        metaStore.delete(m.key);
        tx.objectStore(BARS).delete(m.key);
        knownKeys.delete(m.key);
      }
    };
    await txDone(tx);
  } catch { /* ignore */ }
}
