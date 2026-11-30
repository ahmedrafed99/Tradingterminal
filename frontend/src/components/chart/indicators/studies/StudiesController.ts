import {
  LineSeries, HistogramSeries, LineStyle,
  type IChartApi, type ISeriesApi, type ISeriesPrimitive, type Time, type UTCTimestamp,
  type PriceFormat, type LineData, type HistogramData, type WhitespaceData,
} from 'lightweight-charts';
import type { Bar } from '../../../../services/marketDataService';
import type { StudyInstance } from '../../../../store/slices/chartPanesSlice';
import { firstIndexAtOrAfter } from '../../barWindow';
import { getStudyDef, type BarArrays, type StudyDef, type OutputDef } from './catalog';
import type { Arr } from './math';

/**
 * Draws a chart's studies (indicators) with the chart library's own series:
 * price-chart studies on pane 0, every other study in its own pane below.
 *
 * Values are computed over the full bar history (so long averages are warmed
 * up), but only the rendered bar window is handed to the library — the same
 * window the candles use (see barWindow.ts), so studies never widen the time
 * scale. A primitive on the candle series calls `requestSync` on every redraw;
 * a cheap fingerprint of the bars decides whether anything needs recomputing,
 * so live ticks, history paging, window expansion and bar replay all flow in
 * without extra wiring.
 */

/** Minimum time between recomputes while live ticks stream in. */
const LIVE_THROTTLE_MS = 250;
/** Relative height of the price pane vs. one study pane. */
const MAIN_PANE_STRETCH = 4;
const LEVEL_COLOR = '#787b86';
const PANE_PRICE_FORMAT: PriceFormat = { type: 'price', precision: 2, minMove: 0.01 };

type StudySeries = ISeriesApi<'Line'> | ISeriesApi<'Histogram'>;

interface Entry {
  inst: StudyInstance;
  def: StudyDef;
  series: { out: OutputDef; api: StudySeries }[];
}

interface Sources {
  getBars: () => Bar[];
  getWindowStartSec: () => number;
  getEndSec: () => number;
  getMainPriceFormat: () => PriceFormat;
}

export class StudiesController {
  private _chart: IChartApi;
  private _src: Sources;
  private _entries: Entry[] = [];
  private _structureKey = '';
  private _dirty = false;
  private _fingerprint = '';
  private _prev = { n: 0, firstT: '', windowStart: 0, endSec: Infinity };
  private _timer: ReturnType<typeof setTimeout> | null = null;
  private _lastRun = 0;
  private _times = new Float64Array(0);
  private _timesFirst = '';
  private _disposed = false;

  constructor(chart: IChartApi, sources: Sources) {
    this._chart = chart;
    this._src = sources;
  }

  /** Primitive to attach to the candle series: its redraws drive `requestSync`. */
  createSyncPrimitive(): ISeriesPrimitive<Time> {
    return {
      paneViews: () => { this.requestSync(); return []; },
      updateAllViews: () => {},
    };
  }

  setStudies(instances: StudyInstance[]): void {
    const valid = instances.filter((i) => getStudyDef(i.type));
    const key = valid.map((i) => `${i.uid}:${i.type}:${JSON.stringify(i.params)}`).join('|');
    if (key === this._structureKey) {
      // Only colours may have changed
      for (const e of this._entries) {
        const inst = valid.find((i) => i.uid === e.inst.uid);
        if (!inst) continue;
        e.inst = inst;
        for (const s of e.series) s.api.applyOptions({ color: this._color(e, s.out) });
      }
      this._dirty = true;
      this.requestSync();
      return;
    }
    this._structureKey = key;
    this._removeAll();
    let paneIndex = 0;
    for (const inst of valid) {
      const def = getStudyDef(inst.type)!;
      const pane = def.pane ? ++paneIndex : 0;
      const entry: Entry = { inst, def, series: [] };
      for (const out of def.outputs) entry.series.push({ out, api: this._addSeries(entry, out, pane) });
      for (const level of def.levels ?? []) {
        entry.series[0]?.api.createPriceLine({
          price: level, color: LEVEL_COLOR, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false,
        });
      }
      this._entries.push(entry);
    }
    const panes = this._chart.panes();
    if (panes.length > 1) panes[0].setStretchFactor(MAIN_PANE_STRETCH);
    for (let i = 1; i < panes.length; i++) panes[i].setStretchFactor(1);
    this._dirty = true;
    this.requestSync();
  }

  /** Recompute soon if the bars changed (throttled while ticks stream in). */
  requestSync(): void {
    if (this._disposed || this._timer || this._entries.length === 0) return;
    if (!this._dirty && this._makeFingerprint() === this._fingerprint) return;
    const wait = this._dirty ? 0 : Math.max(0, LIVE_THROTTLE_MS - (Date.now() - this._lastRun));
    this._timer = setTimeout(() => { this._timer = null; this._sync(); }, wait);
  }

  dispose(): void {
    this._disposed = true;
    if (this._timer) clearTimeout(this._timer);
    this._timer = null;
    this._removeAll();
  }

  // -------------------------------------------------------------------------

  private _color(e: Entry, out: OutputDef): string {
    return e.inst.colors?.[out.key] ?? out.color;
  }

  private _addSeries(e: Entry, out: OutputDef, pane: number): StudySeries {
    const range = e.def.range;
    const common = {
      priceLineVisible: false,
      // Multi-line studies on the price chart (bands, Supertrend) would crowd the price axis
      lastValueVisible: pane !== 0 || e.def.outputs.length === 1,
      priceFormat: pane === 0 ? this._src.getMainPriceFormat() : PANE_PRICE_FORMAT,
      ...(range ? { autoscaleInfoProvider: () => ({ priceRange: { minValue: range[0], maxValue: range[1] } }) } : {}),
    };
    if (out.style === 'histogram') {
      return this._chart.addSeries(HistogramSeries, { ...common, color: this._color(e, out) }, pane);
    }
    return this._chart.addSeries(LineSeries, {
      ...common,
      color: this._color(e, out),
      lineWidth: out.lineWidth ?? 2,
      crosshairMarkerVisible: out.style === 'line',
      ...(out.style === 'dots' ? { lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 1.5 } : {}),
    }, pane);
  }

  private _removeAll(): void {
    for (const e of this._entries) {
      for (const s of e.series) {
        try { this._chart.removeSeries(s.api); } catch { /* chart already removed */ }
      }
    }
    this._entries = [];
    this._structureKey = '';
  }

  private _makeFingerprint(): string {
    const bars = this._src.getBars();
    const last = bars[bars.length - 1];
    return `${bars.length}|${bars[0]?.t}|${last?.t}|${last?.c}|${last?.h}|${last?.l}|${last?.v}|${this._src.getWindowStartSec()}|${this._src.getEndSec()}`;
  }

  private _barArrays(bars: Bar[]): BarArrays {
    const n = bars.length;
    // Bar times are parsed once and reused while the history only grows at the end
    const reuse = this._timesFirst === bars[0]?.t ? Math.min(this._times.length - 1, n) : 0;
    const t = new Float64Array(n);
    if (reuse > 0) t.set(this._times.subarray(0, reuse));
    for (let i = Math.max(0, reuse); i < n; i++) t[i] = Math.floor(new Date(bars[i].t).getTime() / 1000);
    this._times = t;
    this._timesFirst = bars[0]?.t ?? '';
    const o = new Float64Array(n), h = new Float64Array(n), l = new Float64Array(n), c = new Float64Array(n), v = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const b = bars[i];
      o[i] = b.o; h[i] = b.h; l[i] = b.l; c[i] = b.c; v[i] = b.v || 0;
    }
    return { t, o, h, l, c, v };
  }

  private _sync(): void {
    if (this._disposed) return;
    this._lastRun = Date.now();
    const bars = this._src.getBars();
    const windowStart = this._src.getWindowStartSec();
    const endSec = this._src.getEndSec();
    const n = bars.length;
    const prev = this._prev;
    const incremental = !this._dirty && prev.n > 0 && (n === prev.n || n === prev.n + 1)
      && prev.firstT === bars[0]?.t && prev.windowStart === windowStart
      && endSec === Infinity && prev.endSec === Infinity;

    this._fingerprint = this._makeFingerprint();
    this._prev = { n, firstT: bars[0]?.t ?? '', windowStart, endSec };
    this._dirty = false;

    if (n === 0) {
      for (const e of this._entries) for (const s of e.series) s.api.setData([]);
      return;
    }

    const d = this._barArrays(bars);
    const from = firstIndexAtOrAfter(bars, windowStart);
    const to = endSec === Infinity ? n : firstIndexAtOrAfter(bars, endSec + 1);

    for (const e of this._entries) {
      let values: Record<string, Arr>;
      try {
        values = e.def.compute(d, e.inst.params);
      } catch {
        continue;
      }
      for (const s of e.series) {
        const arr = values[s.out.key];
        if (!arr) continue;
        if (incremental) {
          // The library only lets the last point change: re-send it, plus the new bar if one opened
          const start = Math.max(from, n === prev.n ? n - 1 : n - 2);
          for (let i = start; i < to; i++) s.api.update(this._point(d.t, arr, i, e, s.out));
        } else {
          const data = new Array(Math.max(0, to - from));
          for (let i = from; i < to; i++) data[i - from] = this._point(d.t, arr, i, e, s.out);
          s.api.setData(data);
        }
      }
    }
  }

  private _point(t: Arr, arr: Arr, i: number, e: Entry, out: OutputDef): LineData | HistogramData | WhitespaceData {
    const time = t[i] as UTCTimestamp;
    const value = arr[i];
    if (!Number.isFinite(value)) return { time };
    if (out.style !== 'histogram') return { time, value };
    const up = out.colorMode === 'slope'
      ? !(i > 0 && Number.isFinite(arr[i - 1]) && value < arr[i - 1])
      : value >= 0;
    const color = up ? this._color(e, out) : (e.inst.colors?.[`${out.key}Down`] ?? out.colorDown ?? this._color(e, out));
    return { time, value, color };
  }
}
