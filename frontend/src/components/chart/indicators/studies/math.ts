/**
 * Numeric building blocks for chart studies. Every function takes and returns
 * Float64Arrays the length of the bar array; NaN marks "no value yet" (warm-up).
 * Leading NaNs in an input are skipped: a study of a study starts once its
 * input has enough valid values.
 */

export type Arr = Float64Array;

export function nanArray(n: number): Arr {
  return new Float64Array(n).fill(NaN);
}

function firstValid(a: Arr): number {
  for (let i = 0; i < a.length; i++) if (!Number.isNaN(a[i])) return i;
  return a.length;
}

/** Simple moving average. */
export function sma(a: Arr, len: number): Arr {
  const n = a.length, out = nanArray(n), s = firstValid(a);
  let sum = 0;
  for (let i = s; i < n; i++) {
    sum += a[i];
    if (i - s >= len) sum -= a[i - len];
    if (i - s >= len - 1) out[i] = sum / len;
  }
  return out;
}

/** Exponential average with smoothing `alpha`, seeded with the SMA of the first `len` values. */
function expAverage(a: Arr, len: number, alpha: number): Arr {
  const n = a.length, out = nanArray(n), s = firstValid(a);
  if (s + len > n) return out;
  let prev = 0;
  for (let i = s; i < s + len; i++) prev += a[i];
  prev /= len;
  out[s + len - 1] = prev;
  for (let i = s + len; i < n; i++) {
    prev = alpha * a[i] + (1 - alpha) * prev;
    out[i] = prev;
  }
  return out;
}

/** Exponential moving average. */
export function ema(a: Arr, len: number): Arr {
  return expAverage(a, len, 2 / (len + 1));
}

/** Wilder's smoothing (RSI, ATR, ADX). */
export function rma(a: Arr, len: number): Arr {
  return expAverage(a, len, 1 / len);
}

/** Linearly weighted moving average. */
export function wma(a: Arr, len: number): Arr {
  const n = a.length, out = nanArray(n), s = firstValid(a);
  const denom = (len * (len + 1)) / 2;
  for (let i = s + len - 1; i < n; i++) {
    let sum = 0;
    for (let k = 0; k < len; k++) sum += a[i - k] * (len - k);
    out[i] = sum / denom;
  }
  return out;
}

/** Population standard deviation over `len` values. */
export function stdev(a: Arr, len: number): Arr {
  const n = a.length, out = nanArray(n), s = firstValid(a);
  let sum = 0, sumSq = 0;
  for (let i = s; i < n; i++) {
    sum += a[i]; sumSq += a[i] * a[i];
    if (i - s >= len) { sum -= a[i - len]; sumSq -= a[i - len] * a[i - len]; }
    if (i - s >= len - 1) {
      const mean = sum / len;
      out[i] = Math.sqrt(Math.max(0, sumSq / len - mean * mean));
    }
  }
  return out;
}

/** Highest value over the last `len` values. */
export function highest(a: Arr, len: number): Arr {
  const n = a.length, out = nanArray(n), s = firstValid(a);
  for (let i = s + len - 1; i < n; i++) {
    let m = -Infinity;
    for (let k = i - len + 1; k <= i; k++) if (a[k] > m) m = a[k];
    out[i] = m;
  }
  return out;
}

/** Lowest value over the last `len` values. */
export function lowest(a: Arr, len: number): Arr {
  const n = a.length, out = nanArray(n), s = firstValid(a);
  for (let i = s + len - 1; i < n; i++) {
    let m = Infinity;
    for (let k = i - len + 1; k <= i; k++) if (a[k] < m) m = a[k];
    out[i] = m;
  }
  return out;
}

/** Sum over the last `len` values. */
export function rollingSum(a: Arr, len: number): Arr {
  const out = sma(a, len);
  for (let i = 0; i < out.length; i++) out[i] *= len;
  return out;
}

/** Element-wise combination of arrays (NaN in → NaN out). */
export function combine(n: number, fn: (i: number) => number): Arr {
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = fn(i);
  return out;
}

/** a / b, NaN when b is 0. */
export function safeDiv(a: number, b: number): number {
  return b === 0 ? NaN : a / b;
}

/** True range of each bar. */
export function trueRange(h: Arr, l: Arr, c: Arr): Arr {
  return combine(h.length, (i) => i === 0
    ? h[i] - l[i]
    : Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])));
}

/** Relative strength index of `a`. */
export function rsi(a: Arr, len: number): Arr {
  const n = a.length;
  const up = nanArray(n), down = nanArray(n);
  for (let i = 1; i < n; i++) {
    const d = a[i] - a[i - 1];
    if (Number.isNaN(d)) continue;
    up[i] = Math.max(d, 0);
    down[i] = Math.max(-d, 0);
  }
  const au = rma(up, len), ad = rma(down, len);
  return combine(n, (i) => ad[i] === 0 ? 100 : au[i] === 0 ? 0 : 100 - 100 / (1 + au[i] / ad[i]));
}

/** Stochastic %K (unsmoothed) of `src` within the high/low range over `len` bars. */
export function stoch(src: Arr, h: Arr, l: Arr, len: number): Arr {
  const hh = highest(h, len), ll = lowest(l, len);
  return combine(src.length, (i) => 100 * safeDiv(src[i] - ll[i], hh[i] - ll[i]));
}
