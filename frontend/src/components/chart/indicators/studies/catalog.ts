import {
  type Arr, sma, ema, rma, wma, stdev, highest, lowest, rollingSum, combine, safeDiv,
  trueRange, rsi, stoch, nanArray,
} from './math';
import type { StudyLineStyle } from '../../../../store/slices/chartPanesSlice';

/**
 * Catalog of chart studies (technical indicators). Each entry declares its
 * inputs, its plotted outputs and a pure compute function over the bar arrays.
 * The Indicators popup, settings dialog, legend and chart renderer all read
 * from here — add a study by adding an entry to STUDIES.
 */

export interface BarArrays {
  /** Bar open time, unix seconds. */
  t: Arr; o: Arr; h: Arr; l: Arr; c: Arr; v: Arr;
}

export const SOURCES = ['close', 'open', 'high', 'low', 'hl2', 'hlc3', 'ohlc4'] as const;
export type Source = typeof SOURCES[number];

export interface ParamDef {
  key: string;
  label: string;
  kind: 'int' | 'float' | 'source';
  default: number | Source;
  min?: number;
  max?: number;
  step?: number;
}

export interface OutputDef {
  key: string;
  label: string;
  /** line = connected line, dots = point markers, histogram = bars from 0. */
  style: 'line' | 'dots' | 'histogram';
  color: string;
  /** Histogram only: colour for bars below zero (sign) or falling bars (slope). */
  colorDown?: string;
  colorMode?: 'sign' | 'slope';
  lineWidth?: 1 | 2 | 3;
}

export type StudyCategory = 'Moving averages' | 'Bands & channels' | 'Trend' | 'Oscillators' | 'Volume' | 'Volatility';

export type ParamValues = Record<string, number | string>;

export interface StudyDef {
  id: string;
  name: string;
  /** Short name used in the legend, followed by the numeric inputs ("EMA 20"). */
  short: string;
  category: StudyCategory;
  /** true = drawn in its own pane under the chart; false = on the price chart. */
  pane: boolean;
  params: ParamDef[];
  outputs: OutputDef[];
  /** Horizontal reference lines (pane studies). */
  levels?: number[];
  compute: (d: BarArrays, p: ParamValues) => Record<string, Arr>;
}

// ---------------------------------------------------------------------------

const C_BLUE = '#2962ff';
const C_ORANGE = '#ff9800';
const C_PURPLE = '#9c6ade';
const C_TEAL = '#26a69a';
const C_RED = '#ef5350';
const C_GREY = '#9e9e9e';
const C_YELLOW = '#f5c542';

const len = (key = 'length', d = 14, label = 'Length'): ParamDef => ({ key, label, kind: 'int', default: d, min: 1, max: 1000, step: 1 });
const mult = (key: string, label: string, d: number, step = 0.1): ParamDef => ({ key, label, kind: 'float', default: d, min: 0, max: 100, step });
const src: ParamDef = { key: 'source', label: 'Source', kind: 'source', default: 'close' };

const line = (key: string, label: string, color: string, lineWidth: 1 | 2 | 3 = 2): OutputDef => ({ key, label, style: 'line', color, lineWidth });

function source(d: BarArrays, s: Source): Arr {
  const n = d.c.length;
  switch (s) {
    case 'open': return d.o;
    case 'high': return d.h;
    case 'low': return d.l;
    case 'hl2': return combine(n, (i) => (d.h[i] + d.l[i]) / 2);
    case 'hlc3': return combine(n, (i) => (d.h[i] + d.l[i] + d.c[i]) / 3);
    case 'ohlc4': return combine(n, (i) => (d.o[i] + d.h[i] + d.l[i] + d.c[i]) / 4);
    default: return d.c;
  }
}

const num = (p: ParamValues, k: string) => Math.max(0, Number(p[k]) || 0);
const int = (p: ParamValues, k: string) => Math.max(1, Math.round(Number(p[k]) || 1));
const srcOf = (d: BarArrays, p: ParamValues) => source(d, (p.source as Source) ?? 'close');

function hma(a: Arr, n: number): Arr {
  const half = wma(a, Math.max(1, Math.floor(n / 2))), full = wma(a, n);
  return wma(combine(a.length, (i) => 2 * half[i] - full[i]), Math.max(1, Math.round(Math.sqrt(n))));
}

/** Directional movement: +DI, -DI and ADX. */
function dmi(d: BarArrays, diLen: number) {
  const n = d.c.length;
  const plusDM = nanArray(n), minusDM = nanArray(n);
  for (let i = 1; i < n; i++) {
    const up = d.h[i] - d.h[i - 1], down = d.l[i - 1] - d.l[i];
    plusDM[i] = up > down && up > 0 ? up : 0;
    minusDM[i] = down > up && down > 0 ? down : 0;
  }
  const tr = rma(trueRange(d.h, d.l, d.c), diLen);
  const sp = rma(plusDM, diLen), sm = rma(minusDM, diLen);
  return {
    plus: combine(n, (i) => 100 * safeDiv(sp[i], tr[i])),
    minus: combine(n, (i) => 100 * safeDiv(sm[i], tr[i])),
  };
}

// ---------------------------------------------------------------------------

export const STUDIES: StudyDef[] = [
  // -- Moving averages --
  {
    id: 'sma', name: 'Simple Moving Average', short: 'SMA', category: 'Moving averages', pane: false,
    params: [len('length', 20), src], outputs: [line('ma', 'MA', C_BLUE)],
    compute: (d, p) => ({ ma: sma(srcOf(d, p), int(p, 'length')) }),
  },
  {
    id: 'ema', name: 'Exponential Moving Average', short: 'EMA', category: 'Moving averages', pane: false,
    params: [len('length', 20), src], outputs: [line('ma', 'MA', C_ORANGE)],
    compute: (d, p) => ({ ma: ema(srcOf(d, p), int(p, 'length')) }),
  },
  {
    id: 'wma', name: 'Weighted Moving Average', short: 'WMA', category: 'Moving averages', pane: false,
    params: [len('length', 20), src], outputs: [line('ma', 'MA', C_PURPLE)],
    compute: (d, p) => ({ ma: wma(srcOf(d, p), int(p, 'length')) }),
  },
  {
    id: 'dema', name: 'Double EMA', short: 'DEMA', category: 'Moving averages', pane: false,
    params: [len('length', 20), src], outputs: [line('ma', 'MA', C_TEAL)],
    compute: (d, p) => {
      const n = int(p, 'length'), e1 = ema(srcOf(d, p), n), e2 = ema(e1, n);
      return { ma: combine(e1.length, (i) => 2 * e1[i] - e2[i]) };
    },
  },
  {
    id: 'tema', name: 'Triple EMA', short: 'TEMA', category: 'Moving averages', pane: false,
    params: [len('length', 20), src], outputs: [line('ma', 'MA', C_RED)],
    compute: (d, p) => {
      const n = int(p, 'length'), e1 = ema(srcOf(d, p), n), e2 = ema(e1, n), e3 = ema(e2, n);
      return { ma: combine(e1.length, (i) => 3 * e1[i] - 3 * e2[i] + e3[i]) };
    },
  },
  {
    id: 'hma', name: 'Hull Moving Average', short: 'HMA', category: 'Moving averages', pane: false,
    params: [len('length', 21), src], outputs: [line('ma', 'MA', C_YELLOW)],
    compute: (d, p) => ({ ma: hma(srcOf(d, p), int(p, 'length')) }),
  },
  {
    id: 'vwma', name: 'Volume Weighted Moving Average', short: 'VWMA', category: 'Moving averages', pane: false,
    params: [len('length', 20), src], outputs: [line('ma', 'MA', C_TEAL)],
    compute: (d, p) => {
      const n = int(p, 'length'), s = srcOf(d, p);
      const pv = rollingSum(combine(s.length, (i) => s[i] * d.v[i]), n), v = rollingSum(d.v, n);
      return { ma: combine(s.length, (i) => safeDiv(pv[i], v[i])) };
    },
  },
  {
    id: 'vwap', name: 'VWAP (daily)', short: 'VWAP', category: 'Moving averages', pane: false,
    params: [{ ...src, default: 'hlc3' }], outputs: [line('vwap', 'VWAP', C_BLUE)],
    compute: (d, p) => {
      const s = srcOf(d, p), n = s.length, out = nanArray(n);
      let day = -1, pv = 0, vol = 0;
      for (let i = 0; i < n; i++) {
        const dayKey = Math.floor(d.t[i] / 86400); // resets at 00:00 UTC
        if (dayKey !== day) { day = dayKey; pv = 0; vol = 0; }
        pv += s[i] * d.v[i]; vol += d.v[i];
        out[i] = vol > 0 ? pv / vol : s[i];
      }
      return { vwap: out };
    },
  },

  // -- Bands & channels --
  {
    id: 'bb', name: 'Bollinger Bands', short: 'BB', category: 'Bands & channels', pane: false,
    params: [len('length', 20), mult('mult', 'Std dev', 2), src],
    outputs: [line('basis', 'Basis', C_ORANGE, 1), line('upper', 'Upper', C_BLUE, 1), line('lower', 'Lower', C_BLUE, 1)],
    compute: (d, p) => {
      const s = srcOf(d, p), n = int(p, 'length'), k = num(p, 'mult');
      const basis = sma(s, n), sd = stdev(s, n);
      return {
        basis,
        upper: combine(s.length, (i) => basis[i] + k * sd[i]),
        lower: combine(s.length, (i) => basis[i] - k * sd[i]),
      };
    },
  },
  {
    id: 'keltner', name: 'Keltner Channels', short: 'KC', category: 'Bands & channels', pane: false,
    params: [len('length', 20), len('atrLength', 10, 'ATR length'), mult('mult', 'Multiplier', 2)],
    outputs: [line('basis', 'Basis', C_BLUE, 1), line('upper', 'Upper', C_TEAL, 1), line('lower', 'Lower', C_TEAL, 1)],
    compute: (d, p) => {
      const basis = ema(d.c, int(p, 'length')), atr = rma(trueRange(d.h, d.l, d.c), int(p, 'atrLength')), k = num(p, 'mult');
      return {
        basis,
        upper: combine(basis.length, (i) => basis[i] + k * atr[i]),
        lower: combine(basis.length, (i) => basis[i] - k * atr[i]),
      };
    },
  },
  {
    id: 'donchian', name: 'Donchian Channels', short: 'DC', category: 'Bands & channels', pane: false,
    params: [len('length', 20)],
    outputs: [line('upper', 'Upper', C_BLUE, 1), line('basis', 'Basis', C_ORANGE, 1), line('lower', 'Lower', C_BLUE, 1)],
    compute: (d, p) => {
      const n = int(p, 'length'), upper = highest(d.h, n), lower = lowest(d.l, n);
      return { upper, lower, basis: combine(upper.length, (i) => (upper[i] + lower[i]) / 2) };
    },
  },
  {
    id: 'envelopes', name: 'Envelopes', short: 'ENV', category: 'Bands & channels', pane: false,
    params: [len('length', 20), mult('percent', 'Percent', 2.5), src],
    outputs: [line('basis', 'Basis', C_ORANGE, 1), line('upper', 'Upper', C_BLUE, 1), line('lower', 'Lower', C_BLUE, 1)],
    compute: (d, p) => {
      const basis = sma(srcOf(d, p), int(p, 'length')), k = num(p, 'percent') / 100;
      return {
        basis,
        upper: combine(basis.length, (i) => basis[i] * (1 + k)),
        lower: combine(basis.length, (i) => basis[i] * (1 - k)),
      };
    },
  },

  // -- Trend --
  {
    id: 'psar', name: 'Parabolic SAR', short: 'SAR', category: 'Trend', pane: false,
    params: [mult('start', 'Start', 0.02, 0.01), mult('increment', 'Increment', 0.02, 0.01), mult('max', 'Maximum', 0.2, 0.01)],
    outputs: [{ key: 'sar', label: 'SAR', style: 'dots', color: C_BLUE }],
    compute: (d, p) => {
      const n = d.c.length, out = nanArray(n);
      if (n < 2) return { sar: out };
      const start = num(p, 'start'), inc = num(p, 'increment'), max = num(p, 'max');
      let up = d.c[1] >= d.c[0];
      let sar = up ? d.l[0] : d.h[0], ep = up ? d.h[1] : d.l[1], af = start;
      for (let i = 1; i < n; i++) {
        sar = sar + af * (ep - sar);
        if (up) {
          sar = Math.min(sar, d.l[i - 1], i > 1 ? d.l[i - 2] : d.l[i - 1]);
          if (d.l[i] < sar) { up = false; sar = ep; ep = d.l[i]; af = start; }
          else if (d.h[i] > ep) { ep = d.h[i]; af = Math.min(max, af + inc); }
        } else {
          sar = Math.max(sar, d.h[i - 1], i > 1 ? d.h[i - 2] : d.h[i - 1]);
          if (d.h[i] > sar) { up = true; sar = ep; ep = d.h[i]; af = start; }
          else if (d.l[i] < ep) { ep = d.l[i]; af = Math.min(max, af + inc); }
        }
        out[i] = sar;
      }
      return { sar: out };
    },
  },
  {
    id: 'supertrend', name: 'Supertrend', short: 'ST', category: 'Trend', pane: false,
    params: [len('atrLength', 10, 'ATR length'), mult('mult', 'Factor', 3)],
    outputs: [line('up', 'Up trend', C_TEAL), line('down', 'Down trend', C_RED)],
    compute: (d, p) => {
      const n = d.c.length, k = num(p, 'mult');
      const atr = rma(trueRange(d.h, d.l, d.c), int(p, 'atrLength'));
      const up = nanArray(n), down = nanArray(n);
      let fUp = NaN, fDown = NaN, dir = 1;
      for (let i = 0; i < n; i++) {
        if (Number.isNaN(atr[i])) continue;
        const mid = (d.h[i] + d.l[i]) / 2;
        const bUp = mid - k * atr[i], bDown = mid + k * atr[i];
        const prevC = i > 0 ? d.c[i - 1] : d.c[i];
        fUp = Number.isNaN(fUp) || prevC < fUp ? bUp : Math.max(bUp, fUp);
        fDown = Number.isNaN(fDown) || prevC > fDown ? bDown : Math.min(bDown, fDown);
        if (dir === -1 && d.c[i] > fDown) dir = 1;
        else if (dir === 1 && d.c[i] < fUp) dir = -1;
        if (dir === 1) up[i] = fUp; else down[i] = fDown;
      }
      return { up, down };
    },
  },
  {
    id: 'adx', name: 'ADX / DMI', short: 'DMI', category: 'Trend', pane: true,
    params: [len('diLength', 14, 'DI length'), len('adxLength', 14, 'ADX smoothing')],
    outputs: [line('adx', 'ADX', C_ORANGE), line('plus', '+DI', C_TEAL, 1), line('minus', '−DI', C_RED, 1)],
    levels: [25],
    compute: (d, p) => {
      const { plus, minus } = dmi(d, int(p, 'diLength'));
      const dx = combine(plus.length, (i) => 100 * safeDiv(Math.abs(plus[i] - minus[i]), plus[i] + minus[i]));
      return { adx: rma(dx, int(p, 'adxLength')), plus, minus };
    },
  },
  {
    id: 'ao', name: 'Awesome Oscillator', short: 'AO', category: 'Trend', pane: true,
    params: [len('fast', 5, 'Fast'), len('slow', 34, 'Slow')],
    outputs: [{ key: 'ao', label: 'AO', style: 'histogram', color: C_TEAL, colorDown: C_RED, colorMode: 'slope' }],
    levels: [0],
    compute: (d, p) => {
      const hl2 = source(d, 'hl2'), f = sma(hl2, int(p, 'fast')), s = sma(hl2, int(p, 'slow'));
      return { ao: combine(hl2.length, (i) => f[i] - s[i]) };
    },
  },

  // -- Oscillators --
  {
    id: 'rsi', name: 'Relative Strength Index', short: 'RSI', category: 'Oscillators', pane: true,
    params: [len('length', 14), src], outputs: [line('rsi', 'RSI', C_PURPLE)],
    levels: [70, 30],
    compute: (d, p) => ({ rsi: rsi(srcOf(d, p), int(p, 'length')) }),
  },
  {
    id: 'macd', name: 'MACD', short: 'MACD', category: 'Oscillators', pane: true,
    params: [len('fast', 12, 'Fast'), len('slow', 26, 'Slow'), len('signal', 9, 'Signal'), src],
    outputs: [
      { key: 'hist', label: 'Histogram', style: 'histogram', color: C_TEAL, colorDown: C_RED, colorMode: 'sign' },
      line('macd', 'MACD', C_BLUE), line('signal', 'Signal', C_ORANGE),
    ],
    levels: [0],
    compute: (d, p) => {
      const s = srcOf(d, p), f = ema(s, int(p, 'fast')), sl = ema(s, int(p, 'slow'));
      const macd = combine(s.length, (i) => f[i] - sl[i]), signal = ema(macd, int(p, 'signal'));
      return { macd, signal, hist: combine(s.length, (i) => macd[i] - signal[i]) };
    },
  },
  {
    id: 'stoch', name: 'Stochastic', short: 'Stoch', category: 'Oscillators', pane: true,
    params: [len('k', 14, '%K length'), len('smoothK', 3, '%K smoothing'), len('d', 3, '%D smoothing')],
    outputs: [line('k', '%K', C_BLUE), line('d', '%D', C_ORANGE)],
    levels: [80, 20],
    compute: (d, p) => {
      const k = sma(stoch(d.c, d.h, d.l, int(p, 'k')), int(p, 'smoothK'));
      return { k, d: sma(k, int(p, 'd')) };
    },
  },
  {
    id: 'stochrsi', name: 'Stochastic RSI', short: 'Stoch RSI', category: 'Oscillators', pane: true,
    params: [len('rsiLength', 14, 'RSI length'), len('stochLength', 14, 'Stoch length'), len('smoothK', 3, '%K smoothing'), len('d', 3, '%D smoothing'), src],
    outputs: [line('k', '%K', C_BLUE), line('d', '%D', C_ORANGE)],
    levels: [80, 20],
    compute: (d, p) => {
      const r = rsi(srcOf(d, p), int(p, 'rsiLength'));
      const k = sma(stoch(r, r, r, int(p, 'stochLength')), int(p, 'smoothK'));
      return { k, d: sma(k, int(p, 'd')) };
    },
  },
  {
    id: 'cci', name: 'Commodity Channel Index', short: 'CCI', category: 'Oscillators', pane: true,
    params: [len('length', 20)], outputs: [line('cci', 'CCI', C_TEAL)],
    levels: [100, -100],
    compute: (d, p) => {
      const n = int(p, 'length'), tp = source(d, 'hlc3'), m = sma(tp, n), out = nanArray(tp.length);
      for (let i = n - 1; i < tp.length; i++) {
        let dev = 0;
        for (let k = i - n + 1; k <= i; k++) dev += Math.abs(tp[k] - m[i]);
        out[i] = safeDiv(tp[i] - m[i], 0.015 * (dev / n));
      }
      return { cci: out };
    },
  },
  {
    id: 'willr', name: 'Williams %R', short: '%R', category: 'Oscillators', pane: true,
    params: [len('length', 14)], outputs: [line('r', '%R', C_PURPLE)],
    levels: [-20, -80],
    compute: (d, p) => {
      const k = stoch(d.c, d.h, d.l, int(p, 'length'));
      return { r: combine(k.length, (i) => k[i] - 100) };
    },
  },
  {
    id: 'roc', name: 'Rate of Change', short: 'ROC', category: 'Oscillators', pane: true,
    params: [len('length', 9), src], outputs: [line('roc', 'ROC', C_BLUE)],
    levels: [0],
    compute: (d, p) => {
      const s = srcOf(d, p), n = int(p, 'length');
      return { roc: combine(s.length, (i) => i < n ? NaN : 100 * safeDiv(s[i] - s[i - n], s[i - n])) };
    },
  },
  {
    id: 'mom', name: 'Momentum', short: 'MOM', category: 'Oscillators', pane: true,
    params: [len('length', 10), src], outputs: [line('mom', 'MOM', C_ORANGE)],
    levels: [0],
    compute: (d, p) => {
      const s = srcOf(d, p), n = int(p, 'length');
      return { mom: combine(s.length, (i) => i < n ? NaN : s[i] - s[i - n]) };
    },
  },

  // -- Volume --
  {
    id: 'obv', name: 'On Balance Volume', short: 'OBV', category: 'Volume', pane: true,
    params: [], outputs: [line('obv', 'OBV', C_BLUE)],
    compute: (d) => {
      const n = d.c.length, out = new Float64Array(n);
      for (let i = 1; i < n; i++) out[i] = out[i - 1] + (d.c[i] > d.c[i - 1] ? d.v[i] : d.c[i] < d.c[i - 1] ? -d.v[i] : 0);
      return { obv: out };
    },
  },
  {
    id: 'mfi', name: 'Money Flow Index', short: 'MFI', category: 'Volume', pane: true,
    params: [len('length', 14)], outputs: [line('mfi', 'MFI', C_PURPLE)],
    levels: [80, 20],
    compute: (d, p) => {
      const tp = source(d, 'hlc3'), n = tp.length;
      const pos = new Float64Array(n), neg = new Float64Array(n);
      for (let i = 1; i < n; i++) {
        const mf = tp[i] * d.v[i];
        if (tp[i] > tp[i - 1]) pos[i] = mf; else if (tp[i] < tp[i - 1]) neg[i] = mf;
      }
      const ps = rollingSum(pos, int(p, 'length')), ns = rollingSum(neg, int(p, 'length'));
      return { mfi: combine(n, (i) => ps[i] + ns[i] === 0 ? 50 : 100 * ps[i] / (ps[i] + ns[i])) };
    },
  },
  {
    id: 'cmf', name: 'Chaikin Money Flow', short: 'CMF', category: 'Volume', pane: true,
    params: [len('length', 20)], outputs: [line('cmf', 'CMF', C_TEAL)],
    levels: [0],
    compute: (d, p) => {
      const n = d.c.length;
      const mfv = combine(n, (i) => {
        const range = d.h[i] - d.l[i];
        return range === 0 ? 0 : ((d.c[i] - d.l[i]) - (d.h[i] - d.c[i])) / range * d.v[i];
      });
      const a = rollingSum(mfv, int(p, 'length')), b = rollingSum(d.v, int(p, 'length'));
      return { cmf: combine(n, (i) => safeDiv(a[i], b[i])) };
    },
  },

  // -- Volatility --
  {
    id: 'atr', name: 'Average True Range', short: 'ATR', category: 'Volatility', pane: true,
    params: [len('length', 14)], outputs: [line('atr', 'ATR', C_RED)],
    compute: (d, p) => ({ atr: rma(trueRange(d.h, d.l, d.c), int(p, 'length')) }),
  },
  {
    id: 'bbw', name: 'Bollinger Bandwidth', short: 'BBW', category: 'Volatility', pane: true,
    params: [len('length', 20), mult('mult', 'Std dev', 2), src], outputs: [line('bbw', 'BBW', C_BLUE)],
    compute: (d, p) => {
      const s = srcOf(d, p), n = int(p, 'length'), basis = sma(s, n), sd = stdev(s, n), k = num(p, 'mult');
      return { bbw: combine(s.length, (i) => 100 * safeDiv(2 * k * sd[i], basis[i])) };
    },
  },
  {
    id: 'hv', name: 'Historical Volatility', short: 'HV', category: 'Volatility', pane: true,
    params: [len('length', 20)], outputs: [line('hv', 'HV', C_GREY)],
    compute: (d, p) => {
      const n = d.c.length;
      const ret = combine(n, (i) => i === 0 ? NaN : Math.log(d.c[i] / d.c[i - 1]));
      const sd = stdev(ret, int(p, 'length'));
      return { hv: combine(n, (i) => 100 * sd[i]) };
    },
  },
];

export const STUDY_CATEGORIES: StudyCategory[] = ['Moving averages', 'Bands & channels', 'Trend', 'Oscillators', 'Volume', 'Volatility'];

const BY_ID = new Map(STUDIES.map((s) => [s.id, s]));
export function getStudyDef(id: string): StudyDef | undefined {
  return BY_ID.get(id);
}

export function defaultParams(def: StudyDef): ParamValues {
  return Object.fromEntries(def.params.map((p) => [p.key, p.default]));
}

export function defaultColors(def: StudyDef): Record<string, string> {
  const out: Record<string, string> = {};
  for (const o of def.outputs) {
    out[o.key] = o.color;
    if (o.colorDown) out[`${o.key}Down`] = o.colorDown;
  }
  return out;
}

/**
 * What a study shows besides its lines. Price-scale labels default to on, except
 * multi-line studies on the price chart (bands, Supertrend), which would crowd it.
 */
export function studyDisplay(def: StudyDef, display: { priceLabels?: boolean; legendValues?: boolean; priceLine?: boolean } | undefined) {
  return {
    priceLabels: display?.priceLabels ?? (def.pane || def.outputs.length === 1),
    legendValues: display?.legendValues ?? true,
    priceLine: display?.priceLine ?? false,
  };
}

/** Thickness / style of one line output: the user's choice, else the catalog default. */
export function studyLineStyle(out: OutputDef, saved: StudyLineStyle | undefined): Required<StudyLineStyle> {
  return { strokeWidth: saved?.strokeWidth ?? out.lineWidth ?? 2, lineStyle: saved?.lineStyle ?? 'solid' };
}

/** Legend label: short name + numeric inputs, plus the source when it isn't the default. */
export function studyLabel(def: StudyDef, params: ParamValues): string {
  const parts = def.params
    .filter((p) => p.kind !== 'source' || params[p.key] !== p.default)
    .map((p) => String(params[p.key] ?? p.default));
  return parts.length ? `${def.short} ${parts.join(' ')}` : def.short;
}
