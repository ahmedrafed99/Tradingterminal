import type { Bar } from '../../../services/marketDataService';

const barTimeSec = (bar: Bar) => Math.floor(new Date(bar.t).getTime() / 1000);

/** Compute pMin/pMax from bars in [t1, t2]. Returns null if no bars in range. */
export function computeRangeBounds(bars: Bar[], t1: number, t2: number): { pMin: number; pMax: number } | null {
  const tMin = Math.min(t1, t2);
  const tMax = Math.max(t1, t2);
  let pMin = Infinity, pMax = -Infinity;
  for (const bar of bars) {
    const t = barTimeSec(bar);
    if (t < tMin || t > tMax) continue;
    if (bar.l < pMin) pMin = bar.l;
    if (bar.h > pMax) pMax = bar.h;
  }
  return pMin <= pMax ? { pMin, pMax } : null;
}

/** Above this many tick levels the dense arrays get too big — fall back to a Map. */
const MAX_DENSE_SPAN = 5_000_000;

const tickToPrice = (i: number, tick: number) => Math.round(i * tick * 1e10) / 1e10;

/**
 * Distribute each bar's volume uniformly across the tick-aligned price levels
 * between bar.l and bar.h, and return price → volume. Every level covered by a
 * bar gets a key (even at zero volume).
 *
 * Uses difference arrays: O(1) per bar + one pass over the price span, instead of
 * one Map write per tick per bar (which took ~1 s for 20k BTC 1m bars).
 */
export function buildVolumeAtPrice(
  bars: Bar[],
  tickSize: number,
  include: (bar: Bar) => boolean = () => true,
): Map<number, number> {
  const tick = tickSize > 0 ? tickSize : 0.01;
  const map = new Map<number, number>();

  // Pass 1: find the tick span of included bars.
  let minIdx = Infinity, maxIdx = -Infinity;
  for (const bar of bars) {
    if (!include(bar)) continue;
    const lo = Math.round(bar.l / tick), hi = Math.round(bar.h / tick);
    if (!(hi >= lo)) continue; // also skips NaN
    if (lo < minIdx) minIdx = lo;
    if (hi > maxIdx) maxIdx = hi;
  }
  if (minIdx > maxIdx) return map;

  const span = maxIdx - minIdx + 1;
  if (span > MAX_DENSE_SPAN) {
    for (const bar of bars) {
      if (!include(bar)) continue;
      const lo = Math.round(bar.l / tick), hi = Math.round(bar.h / tick);
      if (!(hi >= lo)) continue;
      const volPerTick = bar.v / (hi - lo + 1);
      for (let i = lo; i <= hi; i++) {
        const price = tickToPrice(i, tick);
        map.set(price, (map.get(price) ?? 0) + volPerTick);
      }
    }
    return map;
  }

  // Pass 2: range-add volPerTick (and coverage) via difference arrays.
  const volDiff = new Float64Array(span + 1);
  const covDiff = new Int32Array(span + 1);
  for (const bar of bars) {
    if (!include(bar)) continue;
    const lo = Math.round(bar.l / tick), hi = Math.round(bar.h / tick);
    if (!(hi >= lo)) continue;
    const volPerTick = bar.v / (hi - lo + 1);
    volDiff[lo - minIdx] += volPerTick;
    volDiff[hi - minIdx + 1] -= volPerTick;
    covDiff[lo - minIdx] += 1;
    covDiff[hi - minIdx + 1] -= 1;
  }

  // Pass 3: prefix-sum and emit every covered level.
  let vol = 0, cov = 0;
  for (let k = 0; k < span; k++) {
    vol += volDiff[k];
    cov += covDiff[k];
    if (cov > 0) map.set(tickToPrice(minIdx + k, tick), Math.max(0, vol));
  }
  return map;
}

/** Build a volume map from bars in [t1, t2] (see buildVolumeAtPrice). */
export function buildRangeVolumeMap(bars: Bar[], t1: number, t2: number, tickSize: number): Map<number, number> {
  const tMin = Math.min(t1, t2);
  const tMax = Math.max(t1, t2);
  return buildVolumeAtPrice(bars, tickSize, (bar) => {
    const t = barTimeSec(bar);
    return t >= tMin && t <= tMax;
  });
}
