/**
 * FRVP profile rows, computed from a price → volume map and cached.
 *
 * The volume map can hold ~1M tick levels (e.g. BTC, all history at 0.1 tick).
 * Walking it (or calling Map.get per level) on every frame / mouse move froze the
 * chart, so:
 *  - each map gets a dense array snapshot (one Float64Array slot per tick level),
 *    built once; live trades go through addVolumeAtPrice, which updates both;
 *  - rows are computed from that array and cached per (map version, settings, pixel height);
 *  - raw tick rows thinner than a pixel are merged into one row per pixel
 *    (volume = max of the merged levels, so the shape is unchanged).
 */

export interface ProfileRow {
  lo: number;   // price bounds of the row
  hi: number;
  mid: number;  // price the row is centred on (also the hover-animation key)
  vol: number;
}

export interface Profile {
  rows: ProfileRow[];  // ascending price, zero-volume rows dropped
  maxVol: number;
  pocIdx: number;      // index in rows
  raw: boolean;        // tick-level rows (no gap between rows when drawn)
}

export interface ProfileOptions {
  pMin: number;
  pMax: number;
  tickSize: number;
  /** Fixed price height per row ('price' row mode), or 0. */
  rowSizePrice: number;
  /** Number of equal rows ('count' row mode), or 0 for raw tick levels. */
  numBars: number;
}

const tickToPrice = (i: number, tick: number) => Math.round(i * tick * 1e10) / 1e10;

// ---------------------------------------------------------------------------
// Dense snapshot of a volume map
// ---------------------------------------------------------------------------

/** Above this many tick levels a dense array is too big — rows are built from the Map instead. */
const MAX_DENSE_SPAN = 5_000_000;

interface Dense { tick: number; minIdx: number; vols: Float64Array }

const denseCache = new WeakMap<Map<number, number>, Dense | null>();
const versions = new WeakMap<Map<number, number>, number>();

function buildDense(vmap: Map<number, number>, tick: number): Dense | null {
  let minIdx = Infinity, maxIdx = -Infinity;
  for (const price of vmap.keys()) {
    const i = Math.round(price / tick);
    if (i < minIdx) minIdx = i;
    if (i > maxIdx) maxIdx = i;
  }
  if (!(maxIdx >= minIdx) || maxIdx - minIdx + 1 > MAX_DENSE_SPAN) return null;
  const vols = new Float64Array(maxIdx - minIdx + 1);
  for (const [price, vol] of vmap) vols[Math.round(price / tick) - minIdx] += vol;
  return { tick, minIdx, vols };
}

function getDense(vmap: Map<number, number>, tick: number): Dense | null {
  const cached = denseCache.get(vmap);
  if (cached !== undefined && (cached === null || cached.tick === tick)) return cached;
  const dense = buildDense(vmap, tick);
  denseCache.set(vmap, dense);
  return dense;
}

/**
 * Add traded volume at a price to a volume map (live trades). Use this instead of
 * map.set so the FRVP snapshot and cached rows stay in sync.
 */
export function addVolumeAtPrice(vmap: Map<number, number>, price: number, size: number, tickSize: number): void {
  const tick = tickSize > 0 ? tickSize : 0.01;
  const idx = Math.round(price / tick);
  const key = tickToPrice(idx, tick);
  vmap.set(key, (vmap.get(key) ?? 0) + size);

  const dense = denseCache.get(vmap);
  if (dense) {
    const k = idx - dense.minIdx;
    if (dense.tick === tick && k >= 0 && k < dense.vols.length) dense.vols[k] += size;
    else denseCache.delete(vmap); // outside the snapshot: rebuild on next draw
  }
  versions.set(vmap, (versions.get(vmap) ?? 0) + 1);
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

/** Volume per tick level inside [pMin, pMax], ascending: cb(levelIndex, vol). */
function forEachLevel(
  vmap: Map<number, number>, dense: Dense | null, pMin: number, pMax: number, tick: number,
  cb: (idx: number, vol: number) => void,
): void {
  const loIdx = Math.ceil(pMin / tick - 1e-9);
  const hiIdx = Math.floor(pMax / tick + 1e-9);
  if (dense) {
    const { minIdx, vols } = dense;
    const from = Math.max(loIdx, minIdx), to = Math.min(hiIdx, minIdx + vols.length - 1);
    for (let i = from; i <= to; i++) {
      const v = vols[i - minIdx];
      if (v > 0) cb(i, v);
    }
    return;
  }
  const levels: [number, number][] = [];
  for (const [price, vol] of vmap) {
    const i = Math.round(price / tick);
    if (i >= loIdx && i <= hiIdx && vol > 0) levels.push([i, vol]);
  }
  levels.sort((a, b) => a[0] - b[0]);
  for (const [i, v] of levels) cb(i, v);
}

function finish(rows: ProfileRow[], raw: boolean): Profile | null {
  let maxVol = 0, pocIdx = 0;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].vol > maxVol) { maxVol = rows[i].vol; pocIdx = i; }
  }
  return maxVol > 0 ? { rows, maxVol, pocIdx, raw } : null;
}

function computeProfile(vmap: Map<number, number>, o: ProfileOptions, pixelRows: number): Profile | null {
  const { pMin, pMax } = o;
  const tick = o.tickSize > 0 ? o.tickSize : 0.01;
  if (!(pMax > pMin) || vmap.size === 0) return null;
  const dense = getDense(vmap, tick);

  // Bucketed modes: 'price' (fixed height) or 'count' (numBars equal rows)
  const bucketSize = o.rowSizePrice > 0 ? o.rowSizePrice : o.numBars > 1 ? (pMax - pMin) / o.numBars : 0;
  if (bucketSize > 0) {
    const n = o.rowSizePrice > 0 ? Math.ceil((pMax - pMin) / bucketSize) : o.numBars;
    if (n < 1) return null;
    const buckets = new Float64Array(n);
    forEachLevel(vmap, dense, pMin, pMax, tick, (i, vol) => {
      buckets[Math.min(Math.max(Math.floor((tickToPrice(i, tick) - pMin) / bucketSize), 0), n - 1)] += vol;
    });
    const rows: ProfileRow[] = [];
    for (let i = 0; i < n; i++) {
      if (buckets[i] <= 0) continue;
      const lo = pMin + i * bucketSize;
      rows.push({ lo, hi: lo + bucketSize, mid: lo + bucketSize / 2, vol: buckets[i] });
    }
    return finish(rows, false);
  }

  // Raw mode: one row per tick level, or one per pixel when levels are thinner than a pixel
  const levelCount = Math.floor(pMax / tick + 1e-9) - Math.ceil(pMin / tick - 1e-9) + 1;
  const rows: ProfileRow[] = [];
  if (levelCount <= pixelRows) {
    forEachLevel(vmap, dense, pMin, pMax, tick, (i, vol) => {
      const price = tickToPrice(i, tick);
      rows.push({ lo: price - tick / 2, hi: price + tick / 2, mid: price, vol });
    });
  } else {
    const slice = (pMax - pMin) / pixelRows;
    const maxPerRow = new Float64Array(pixelRows);
    forEachLevel(vmap, dense, pMin, pMax, tick, (i, vol) => {
      const r = Math.min(Math.max(Math.floor((i * tick - pMin) / slice), 0), pixelRows - 1);
      if (vol > maxPerRow[r]) maxPerRow[r] = vol;
    });
    for (let r = 0; r < pixelRows; r++) {
      if (maxPerRow[r] <= 0) continue;
      const lo = pMin + r * slice;
      rows.push({ lo, hi: lo + slice, mid: lo + slice / 2, vol: maxPerRow[r] });
    }
  }
  return finish(rows, true);
}

const profileCache = new WeakMap<Map<number, number>, { key: string; profile: Profile | null }[]>();

/**
 * Rows to draw / hit-test. `pixelHeight` = height of [pMin, pMax] in CSS px
 * (raw tick rows are merged to at most one row per pixel).
 */
export function getProfile(vmap: Map<number, number>, o: ProfileOptions, pixelHeight: number): Profile | null {
  const pixelRows = Math.max(1, Math.ceil(pixelHeight));
  const key = `${versions.get(vmap) ?? 0}|${o.pMin}|${o.pMax}|${o.tickSize}|${o.rowSizePrice}|${o.numBars}|${pixelRows}`;
  let entries = profileCache.get(vmap);
  if (!entries) { entries = []; profileCache.set(vmap, entries); }
  const hit = entries.find((e) => e.key === key);
  if (hit) return hit.profile;
  const profile = computeProfile(vmap, o, pixelRows);
  entries.push({ key, profile });
  if (entries.length > 8) entries.shift(); // several drawings share a map; old keys age out
  return profile;
}
