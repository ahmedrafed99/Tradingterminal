import {
  LineSeries, HistogramSeries, LineStyle,
  type IChartApi, type ISeriesApi, type ISeriesPrimitive, type Time, type UTCTimestamp,
  type PriceFormat, type LineData, type HistogramData, type WhitespaceData, type MouseEventParams, type AutoscaleInfo,
} from 'lightweight-charts';
import type { Bar } from '../../../../services/marketDataService';
import type { StudyInstance } from '../../../../store/slices/chartPanesSlice';
import { firstIndexAtOrAfter } from '../../barWindow';
import { getStudyDef, studyDisplay, studyLineStyle, type BarArrays, type StudyDef, type OutputDef } from './catalog';
import type { Arr } from './math';
import type { StudyLegendStore, LegendValue } from './studyLegendStore';
import type { IAxisCoordinator } from '../../drawings/DrawingsPrimitive';
import { contrastText } from '../../hooks/labelUtils';
import { COLOR_LABEL_TEXT } from '../../../../constants/colors';
import { LINE_STYLE_TO_LWC } from '../../toolbar/lineStyleDefs';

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
 *
 * It also feeds the legends (values under the crosshair, where each study pane
 * starts) and opens a study's settings when its line or pane is double-clicked.
 *
 * Price-scale labels of studies on the price chart go through the chart's own
 * label system (the axis coordinator, see DrawingsPrimitive), so they follow the
 * same rules as order / alert / line labels: no overlaps, clear of the current-
 * price badge, under dragged and selected labels. Studies in their own pane keep
 * the library's labels (nothing else shares that scale).
 */

/** Minimum time between recomputes while live ticks stream in. */
const LIVE_THROTTLE_MS = 250;
/** Relative height of the price pane vs. one study pane. */
const MAIN_PANE_STRETCH = 4;
const LEVEL_COLOR = '#787b86';
/** How close (px) a double-click must be to a study line on the price chart to hit it. */
const LINE_HIT_PX = 6;
const PANE_PRICE_FORMAT: PriceFormat = { type: 'price', precision: 2, minMove: 0.01 };

type StudySeries = ISeriesApi<'Line'> | ISeriesApi<'Histogram'>;

interface Entry {
  inst: StudyInstance;
  def: StudyDef;
  series: { out: OutputDef; api: StudySeries }[];
  /** Chart pane the study is drawn in (0 = price chart). */
  pane: number;
}

interface PointValue { value: number; color: string }

interface Sources {
  getBars: () => Bar[];
  getWindowStartSec: () => number;
  getEndSec: () => number;
  getMainPriceFormat: () => PriceFormat;
  legend: StudyLegendStore;
  /** Double-click on a study's line or pane. */
  onOpenSettings: (uid: string) => void;
  /** Stacks price-scale labels on the price chart (null until the chart's drawings layer exists). */
  getAxisCoordinator: () => IAxisCoordinator | null;
}

const AXIS_LABEL_PREFIX = 'study:';

export class StudiesController {
  private _chart: IChartApi;
  private _src: Sources;
  private _entries: Entry[] = [];
  private _dirty = false;
  private _fingerprint = '';
  private _prev = { n: 0, firstT: '', windowStart: 0, endSec: Infinity };
  private _timer: ReturnType<typeof setTimeout> | null = null;
  private _lastRun = 0;
  private _times = new Float64Array(0);
  private _timesFirst = '';
  private _disposed = false;
  /** Last-bar value of each series (legend when the crosshair is off the chart). */
  private _lastValues = new Map<StudySeries, PointValue>();
  /** Values at the crosshair, or null when it is off the chart. */
  private _hoverValues: Map<StudySeries, PointValue> | null = null;
  private _lastCrosshair: MouseEventParams<Time> | null = null;
  /** Axis-label ids currently registered with the coordinator. */
  private _axisLabels = new Set<string>();

  constructor(chart: IChartApi, sources: Sources) {
    this._chart = chart;
    this._src = sources;
    chart.subscribeCrosshairMove(this._onCrosshair);
    chart.subscribeDblClick(this._onDblClick);
  }

  /** Primitive to attach to the candle series: its redraws drive `requestSync`. */
  createSyncPrimitive(): ISeriesPrimitive<Time> {
    return {
      paneViews: () => { this.requestSync(); this._publishPaneTops(); return []; },
      updateAllViews: () => {},
    };
  }

  /**
   * Brings the chart in line with the saved studies, touching only what changed:
   * removed studies lose their series, new ones are added, edited inputs rebuild
   * just that study, colour edits restyle in place. Never rebuilds the others,
   * so adding / removing / editing one study doesn't make the chart blink.
   */
  setStudies(instances: StudyInstance[]): void {
    const valid = instances.filter((i) => getStudyDef(i.type));
    const wanted = new Map(valid.map((i) => [i.uid, i]));
    const structural = (i: StudyInstance) => `${i.type}:${JSON.stringify(i.params)}`;
    const panesBefore = this._chart.panes().length;
    const byUid = new Map(this._entries.map((e) => [e.inst.uid, e]));
    let changed = false;

    // Removed studies
    for (const e of this._entries) {
      if (!wanted.has(e.inst.uid)) { this._removeEntry(e); byUid.delete(e.inst.uid); changed = true; }
    }

    const next: Entry[] = [];
    for (const inst of valid) {
      const old = byUid.get(inst.uid);
      if (!old) {
        next.push(this._createEntry(inst, null));
        changed = true;
      } else if (structural(old.inst) !== structural(inst)) {
        // Inputs changed: rebuild this study in the same pane
        const pane = old.def.pane ? this._paneOf(old) : 0;
        const paneApi = pane > 0 ? this._chart.panes()[pane] : undefined;
        paneApi?.setPreserveEmptyPane(true);
        this._removeEntry(old);
        next.push(this._createEntry(inst, pane));
        paneApi?.setPreserveEmptyPane(false);
        changed = true;
      } else {
        // Same inputs: only colours / display options may differ
        old.inst = inst;
        const lastValueVisible = this._libraryLabels(old.def, inst);
        for (const s of old.series) s.api.applyOptions({ color: this._color(old, s.out), lastValueVisible, ...this._styleOptions(old, s.out) });
        next.push(old);
      }
    }
    this._entries = next;
    for (const e of this._entries) e.pane = this._paneOf(e);

    // Give brand-new panes their default size; leave panes the user already resized alone
    const panes = this._chart.panes();
    if (panes.length > panesBefore) {
      if (panesBefore <= 1) panes[0].setStretchFactor(MAIN_PANE_STRETCH);
      for (let i = Math.max(1, panesBefore); i < panes.length; i++) panes[i].setStretchFactor(1);
    }

    this._dirty = true;
    if (changed) this._fingerprint = '';
    this.requestSync();
    this._publishValues();
    this._syncAxisLabels();
  }

  /** Library-drawn value labels: only for studies in their own pane (price-chart ones use the coordinator). */
  private _libraryLabels(def: StudyDef, inst: StudyInstance): boolean {
    return def.pane && studyDisplay(def, inst.display).priceLabels;
  }

  /** Registers each price-chart study's last value with the axis coordinator, and drops stale ones. */
  private _syncAxisLabels(): void {
    const coord = this._src.getAxisCoordinator();
    if (!coord) return;
    const precision = (this._src.getMainPriceFormat() as { precision?: number }).precision ?? 2;
    const keep = new Set<string>();
    for (const e of this._entries) {
      if (e.def.pane || !studyDisplay(e.def, e.inst.display).priceLabels) continue;
      for (const s of e.series) {
        const v = this._lastValues.get(s.api);
        if (!v) continue;
        const id = `${AXIS_LABEL_PREFIX}${e.inst.uid}:${s.out.key}`;
        // Same number format as the other price-scale labels (horizontal lines, orders)
        const text = v.value.toLocaleString('en-US', { minimumFractionDigits: precision, maximumFractionDigits: precision });
        coord.registerAxisLabel(id, v.value, v.color, text, contrastText(v.color, COLOR_LABEL_TEXT));
        keep.add(id);
      }
    }
    for (const id of this._axisLabels) if (!keep.has(id)) coord.unregisterAxisLabel(id);
    this._axisLabels = keep;
  }

  private _createEntry(inst: StudyInstance, pane: number | null): Entry {
    const def = getStudyDef(inst.type)!;
    // New pane studies go in a new pane at the bottom
    const paneIndex = def.pane ? (pane ?? this._chart.panes().length) : 0;
    const entry: Entry = { inst, def, series: [], pane: paneIndex };
    for (const out of def.outputs) entry.series.push({ out, api: this._addSeries(entry, out, paneIndex) });
    for (const level of def.levels ?? []) {
      entry.series[0]?.api.createPriceLine({
        price: level, color: LEVEL_COLOR, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false,
      });
    }
    return entry;
  }

  private _removeEntry(e: Entry): void {
    for (const s of e.series) {
      this._lastValues.delete(s.api);
      try { this._chart.removeSeries(s.api); } catch { /* chart already removed */ }
    }
    e.series = [];
  }

  /** Pane the study's series currently sit in (indices shift when a pane above is removed). */
  private _paneOf(e: Entry): number {
    const s = e.series[0]?.api;
    try { return s ? s.getPane().paneIndex() : e.pane; } catch { return e.pane; }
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
    this._chart.unsubscribeCrosshairMove(this._onCrosshair);
    this._chart.unsubscribeDblClick(this._onDblClick);
    this._removeAll();
    this._syncAxisLabels();
  }

  // -- Legend + double-click ------------------------------------------------

  /** True when the cursor is on a study line on the price chart (its double-click opens the study, not the chart settings). */
  isOverStudyLine(): boolean {
    const p = this._lastCrosshair;
    return !!p && (p.paneIndex ?? 0) === 0 && !!this._lineAt(p);
  }

  /** True when `param` (a crosshair move) is on any study line, in any pane: the chart shows a hand cursor there. */
  isLineAt(param: MouseEventParams<Time>): boolean {
    return !!this._lineAt(param);
  }

  private _onCrosshair = (param: MouseEventParams<Time>): void => {
    this._lastCrosshair = param;
    if (this._entries.length === 0) return;
    if (param.time === undefined) {
      if (this._hoverValues === null) return;
      this._hoverValues = null;
    } else {
      const hv = new Map<StudySeries, PointValue>();
      for (const e of this._entries) {
        for (const s of e.series) {
          const d = param.seriesData.get(s.api) as { value?: number; color?: string } | undefined;
          if (d && typeof d.value === 'number') hv.set(s.api, { value: d.value, color: d.color ?? this._color(e, s.out) });
        }
      }
      this._hoverValues = hv;
    }
    this._publishValues();
  };

  private _onDblClick = (param: MouseEventParams<Time>): void => {
    const entry = this._hitEntry(param);
    if (entry) this._src.onOpenSettings(entry.inst.uid);
  };

  /** Study under the cursor: anywhere in a study pane, or near a study line on the price chart. */
  private _hitEntry(param: MouseEventParams<Time>): Entry | undefined {
    const paneIndex = param.paneIndex ?? 0;
    if (paneIndex > 0) return this._entries.find((e) => e.pane === paneIndex);
    return this._lineAt(param);
  }

  /** Study whose line is within LINE_HIT_PX of the cursor, in the cursor's pane. */
  private _lineAt(param: MouseEventParams<Time>): Entry | undefined {
    const paneIndex = param.paneIndex ?? 0;
    const y = param.point?.y;
    if (y == null) return undefined;
    let best: Entry | undefined;
    let bestDist = LINE_HIT_PX;
    for (const e of this._entries) {
      if (e.pane !== paneIndex) continue;
      for (const s of e.series) {
        const d = param.seriesData.get(s.api) as { value?: number } | undefined;
        if (typeof d?.value !== 'number') continue;
        const sy = s.api.priceToCoordinate(d.value);
        if (sy == null) continue;
        const dist = Math.abs(sy - y);
        if (dist <= bestDist) { bestDist = dist; best = e; }
      }
    }
    return best;
  }

  private _publishValues(): void {
    const mainPrecision = (this._src.getMainPriceFormat() as { precision?: number }).precision ?? 2;
    const out = new Map<string, LegendValue[]>();
    for (const e of this._entries) {
      const vals: LegendValue[] = [];
      for (const s of e.series) {
        const v = (this._hoverValues ?? this._lastValues).get(s.api);
        if (v) vals.push({ text: formatValue(v.value, e.pane === 0 ? mainPrecision : null), color: v.color });
      }
      out.set(e.inst.uid, vals);
    }
    this._src.legend.setValues(out);
  }

  /** Where each study pane starts, so its legend can sit inside it. */
  private _publishPaneTops(): void {
    const tops = new Map<string, number>();
    const chartTop = this._chart.chartElement().getBoundingClientRect().top;
    const panes = this._chart.panes();
    for (const e of this._entries) {
      if (e.pane === 0) continue;
      const el = panes[e.pane]?.getHTMLElement();
      if (el) tops.set(e.inst.uid, Math.round(el.getBoundingClientRect().top - chartTop));
    }
    this._src.legend.setPaneTops(tops);
  }

  // -------------------------------------------------------------------------

  private _color(e: Entry, out: OutputDef): string {
    return e.inst.colors?.[out.key] ?? out.color;
  }

  /** User-set thickness / dash (line outputs) and the price-line option. */
  private _styleOptions(e: Entry, out: OutputDef) {
    const priceLineVisible = studyDisplay(e.def, e.inst.display).priceLine;
    if (out.style !== 'line') return { priceLineVisible };
    const { strokeWidth, lineStyle } = studyLineStyle(out, e.inst.lines?.[out.key]);
    return { priceLineVisible, lineWidth: strokeWidth, lineStyle: LINE_STYLE_TO_LWC[lineStyle] };
  }

  private _addSeries(e: Entry, out: OutputDef, pane: number): StudySeries {
    // Scale fits the visible values, always keeping the reference levels (RSI 70/30...) in view
    const levels = e.def.levels ?? [];
    const common = {
      priceLineStyle: LineStyle.Dotted,
      lastValueVisible: this._libraryLabels(e.def, e.inst),
      priceFormat: pane === 0 ? this._src.getMainPriceFormat() : PANE_PRICE_FORMAT,
      ...(levels.length && pane !== 0 ? {
        autoscaleInfoProvider: (base: () => AutoscaleInfo | null) => {
          const info = base();
          if (!info?.priceRange) return info;
          return {
            ...info,
            priceRange: {
              minValue: Math.min(info.priceRange.minValue, ...levels),
              maxValue: Math.max(info.priceRange.maxValue, ...levels),
            },
          };
        },
      } : {}),
    };
    if (out.style === 'histogram') {
      return this._chart.addSeries(HistogramSeries, { ...common, ...this._styleOptions(e, out), color: this._color(e, out) }, pane);
    }
    return this._chart.addSeries(LineSeries, {
      ...common,
      color: this._color(e, out),
      lineWidth: out.lineWidth ?? 2,
      ...this._styleOptions(e, out),
      crosshairMarkerVisible: out.style === 'line',
      ...(out.style === 'dots' ? { lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 1.5 } : {}),
    }, pane);
  }

  private _removeAll(): void {
    for (const e of this._entries) this._removeEntry(e);
    this._entries = [];
    this._lastValues.clear();
    this._hoverValues = null;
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
        const last = to > 0 ? this._point(d.t, arr, to - 1, e, s.out) : null;
        const lastPoint = last as { value?: number; color?: string } | null;
        if (typeof lastPoint?.value === 'number') this._lastValues.set(s.api, { value: lastPoint.value, color: lastPoint.color ?? this._color(e, s.out) });
        else this._lastValues.delete(s.api);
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
    this._publishValues();
    this._syncAxisLabels();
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

/** Legend number: price precision on the price chart, compact K/M for big pane values (OBV...). */
function formatValue(v: number, precision: number | null): string {
  if (precision !== null) return v.toFixed(precision);
  const a = Math.abs(v);
  if (a >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${(v / 1e3).toFixed(2)}K`;
  return v.toFixed(2);
}
