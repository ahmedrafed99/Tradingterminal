import type { Bar } from '../../services/marketDataService';
import type { Timeframe } from '../../store/useStore';
import { hasPersistedBars } from './persistentBarsCache';

/**
 * App-wide bar cache shared by every chart pane.
 *
 * Two layers, both keyed by `${contractId}:${unit}:${unitNumber}`:
 *  - live sources: charts currently showing that contract+TF register a getter
 *    for their (realtime-updated) bar array. A new pane opening the same
 *    contract+TF copies it and renders instantly, with no network request.
 *  - snapshots: bars left behind when a chart switches TF/contract or unmounts.
 *    Reused via a small incremental fetch instead of a full history request.
 * A third layer, persistentBarsCache, keeps closed bars in IndexedDB across days.
 */

export interface BarsSnapshot { bars: Bar[]; cachedAt: number }

const MAX_SNAPSHOTS = 30;

const liveSources = new Map<string, Set<() => Bar[]>>();
const snapshots = new Map<string, BarsSnapshot>();

export function barsCacheKey(contractId: string, tf: Timeframe): string {
  return `${contractId}:${tf.unit}:${tf.unitNumber}`;
}

/** Register a chart's live bar array. Returns an unregister function. */
export function registerLiveBars(key: string, getBars: () => Bar[]): () => void {
  let set = liveSources.get(key);
  if (!set) { set = new Set(); liveSources.set(key, set); }
  set.add(getBars);
  return () => {
    const s = liveSources.get(key);
    if (!s) return;
    s.delete(getBars);
    if (s.size === 0) liveSources.delete(key);
  };
}

/**
 * Copy of the bars another pane is currently displaying for this key, or null.
 * The trailing bars are cloned because realtime updates mutate them in place.
 */
export function getLiveBars(key: string): Bar[] | null {
  const set = liveSources.get(key);
  if (!set) return null;
  let best: Bar[] | null = null;
  for (const get of set) {
    const bars = get();
    if (bars.length > 0 && (!best || bars.length > best.length)) best = bars;
  }
  if (!best) return null;
  const copy = best.slice();
  for (let i = Math.max(0, copy.length - 3); i < copy.length; i++) copy[i] = { ...copy[i] };
  return copy;
}

export function setSnapshot(key: string, bars: Bar[]): void {
  if (bars.length === 0) return;
  snapshots.delete(key); // re-insert to refresh LRU order
  snapshots.set(key, { bars, cachedAt: Date.now() });
  while (snapshots.size > MAX_SNAPSHOTS) {
    const oldest = snapshots.keys().next().value;
    if (oldest === undefined) break;
    snapshots.delete(oldest);
  }
}

export function getSnapshot(key: string): BarsSnapshot | null {
  return snapshots.get(key) ?? null;
}

/** True if bars for this key are available from any pane, a snapshot, or browser storage. */
export function hasCachedBars(key: string): boolean {
  return liveSources.has(key) || snapshots.has(key) || hasPersistedBars(key);
}
