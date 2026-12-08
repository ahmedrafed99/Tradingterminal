import type { Contract } from '../../services/marketDataService';
import type { Timeframe } from './instrumentSlice';
import type { LineStyle, StrokeWidth } from '../../types/drawing';
import { DEFAULT_PINNED } from './instrumentSlice';
import {
  getLayout, MAX_CHARTS, MIN_SPLIT_FRACTION, SINGLE_LAYOUT_ID, DUAL_LAYOUT_ID,
  type SplitSizes,
} from '../../constants/chartLayouts';

// ---------------------------------------------------------------------------
// Per-chart state for the multi-chart layout. Chart index 0 is the first pane.
// ---------------------------------------------------------------------------

export type DomBarPlacement = 'left' | 'right' | 'middle';

export interface DomSettings {
  enabled: boolean;
  color: string;
  hoverExpand: boolean;
  rowLayout: 'count' | 'price';
  rowSize: number;
  barPlacement: DomBarPlacement;
  barOffset: number;
  barLength: number;
}

export const DOM_DEFAULTS: DomSettings = {
  enabled: false,
  color: '#808080',
  hoverExpand: true,
  rowLayout: 'price',
  rowSize: 1,
  barPlacement: 'left',
  barOffset: 0,
  barLength: 30,
};

/** One technical indicator (study) on a chart; see chart/indicators/studies/catalog.ts. */
export interface StudyInstance {
  /** Unique per chart. */
  uid: string;
  /** Catalog id (sma, rsi, macd...). */
  type: string;
  params: Record<string, number | string>;
  /** Colour per output key. */
  colors: Record<string, string>;
  /** Thickness / dash per line output key; missing = the output's default (see catalog.ts). */
  lines?: Record<string, StudyLineStyle>;
  /** What the study shows besides its lines; missing = the study's default (see studyDisplay in catalog.ts). */
  display?: StudyDisplay;
}

/** Same fields and options as a drawing's line (types/drawing). */
export interface StudyLineStyle {
  strokeWidth?: StrokeWidth;
  lineStyle?: LineStyle;
}

export interface StudyDisplay {
  /** Value labels on the price scale. */
  priceLabels?: boolean;
  /** Values after the name in the chart legend. */
  legendValues?: boolean;
  /** Dotted horizontal line at each line's last value. */
  priceLine?: boolean;
}

export interface ChartPane {
  contract: Contract | null;
  timeframe: Timeframe;
  dom: DomSettings;
  bidAskEnabled: boolean;
  /** Volume histogram along the bottom of the chart. */
  volumeEnabled: boolean;
  /** Technical indicators on this chart, in the order they were added. */
  studies: StudyInstance[];
  /** Analysis shown on this chart (docs/shared/analyses/). Missing = the instrument's Default. */
  analysisId?: string;
}

/** What changes on one chart is mirrored to every chart in the layout. */
export interface LayoutSync {
  symbol: boolean;
  interval: boolean;
  crosshair: boolean;
  time: boolean;
}

export const LAYOUT_SYNC_DEFAULTS: LayoutSync = {
  symbol: false,
  interval: false,
  crosshair: true,
  time: false,
};

type PaneSeed = Partial<Omit<ChartPane, 'dom'>> & { dom?: Partial<DomSettings> };

export function newPane(from?: PaneSeed): ChartPane {
  return {
    contract: from?.contract ?? null,
    timeframe: from?.timeframe ?? DEFAULT_PINNED[0],
    dom: { ...DOM_DEFAULTS, ...(from?.dom ?? {}) },
    bidAskEnabled: from?.bidAskEnabled ?? false,
    volumeEnabled: from?.volumeEnabled ?? false,
    studies: Array.isArray(from?.studies) ? from.studies.filter((x) => x && typeof x.uid === 'string' && typeof x.type === 'string') : [],
    ...(typeof from?.analysisId === 'string' ? { analysisId: from.analysisId } : {}),
  };
}

export interface ChartPanesSlice {
  layoutId: string;
  chartPanes: ChartPane[];
  /** Index of the selected chart (blue border) — toolbar, order panel and side panels act on it. */
  selectedChart: number;
  /** Divider positions, per layout id. */
  layoutSizes: Record<string, SplitSizes>;
  layoutSync: LayoutSync;
  pendingDrillTarget: { chartId: number; time: number } | null;
  /** Trade a chart should scroll to once it shows that symbol (see chart/tradeFocus). Not persisted. */
  pendingTradeFocus: { chartId: number; contractId: string; from: number; to: number } | null;
  setPendingTradeFocus: (target: { chartId: number; contractId: string; from: number; to: number }) => void;
  clearPendingTradeFocus: () => void;
  setLayout: (layoutId: string) => void;
  setSelectedChart: (index: number) => void;
  setChartContract: (index: number, contract: Contract) => void;
  setChartTimeframe: (index: number, timeframe: Timeframe) => void;
  setChartDom: (index: number, patch: Partial<DomSettings>) => void;
  setChartBidAsk: (index: number, enabled: boolean) => void;
  setChartVolume: (index: number, enabled: boolean) => void;
  addChartStudy: (index: number, study: StudyInstance) => void;
  updateChartStudy: (index: number, uid: string, patch: Partial<Omit<StudyInstance, 'uid' | 'type'>>) => void;
  /** Removes one study by uid, or every study of a catalog type when `type` is given instead. */
  removeChartStudy: (index: number, match: { uid: string } | { type: string }) => void;
  /** Shows an analysis on one chart (never synced across charts: each chart picks its own). */
  setChartAnalysis: (index: number, analysisId: string | undefined) => void;
  setLayoutSplitSizes: (layoutId: string, path: string, sizes: number[]) => void;
  setLayoutSync: (patch: Partial<LayoutSync>) => void;
  setPendingDrillTarget: (target: { chartId: number; time: number }) => void;
  clearPendingDrillTarget: () => void;
}

type Set = {
  (partial: Partial<ChartPanesSlice>): void;
  (fn: (s: ChartPanesSlice) => Partial<ChartPanesSlice>): void;
};

function clampIndex(i: number): number {
  return Math.max(0, Math.min(MAX_CHARTS - 1, Math.floor(i)));
}

/** Panes array with `index` patched (grown with copies of chart 0 if needed). */
function patchPane(panes: ChartPane[], index: number, patch: (p: ChartPane) => ChartPane): ChartPane[] {
  const next = ensurePanes(panes, index + 1);
  next[index] = patch(next[index]);
  return next;
}

/** At least `n` panes; new ones open the same instrument + timeframe as chart 0 (like TradingView). */
function ensurePanes(panes: ChartPane[], n: number): ChartPane[] {
  const next = [...panes];
  const template = next[0];
  while (next.length < n) next.push(newPane({ contract: template?.contract, timeframe: template?.timeframe }));
  return next;
}

/** Indices of the charts currently on screen. */
function visibleIndices(layoutId: string): number[] {
  return Array.from({ length: getLayout(layoutId).count }, (_, i) => i);
}

export const createChartPanesSlice = (set: Set): ChartPanesSlice => ({
  layoutId: SINGLE_LAYOUT_ID,
  chartPanes: [newPane()],
  selectedChart: 0,
  layoutSizes: {},
  layoutSync: LAYOUT_SYNC_DEFAULTS,
  pendingDrillTarget: null,
  pendingTradeFocus: null,
  setPendingTradeFocus: (pendingTradeFocus) => set({ pendingTradeFocus }),
  clearPendingTradeFocus: () => set({ pendingTradeFocus: null }),

  setLayout: (layoutId) =>
    set((s) => {
      const layout = getLayout(layoutId);
      const active = s.chartPanes[s.selectedChart] ?? s.chartPanes[0];
      const panes = [...s.chartPanes];
      // New panes take the selected chart's instrument + timeframe.
      while (panes.length < layout.count) {
        panes.push(newPane({ contract: active?.contract, timeframe: active?.timeframe }));
      }
      return {
        layoutId: layout.id,
        chartPanes: panes,
        selectedChart: s.selectedChart < layout.count ? s.selectedChart : 0,
      };
    }),

  setSelectedChart: (index) => set({ selectedChart: clampIndex(index) }),

  setChartContract: (index, contract) =>
    set((s) => {
      const targets = s.layoutSync.symbol ? visibleIndices(s.layoutId) : [clampIndex(index)];
      let panes = s.chartPanes;
      for (const i of targets) panes = patchPane(panes, i, (p) => ({ ...p, contract }));
      return { chartPanes: panes };
    }),

  setChartTimeframe: (index, timeframe) =>
    set((s) => {
      const targets = s.layoutSync.interval ? visibleIndices(s.layoutId) : [clampIndex(index)];
      let panes = s.chartPanes;
      for (const i of targets) panes = patchPane(panes, i, (p) => ({ ...p, timeframe }));
      return { chartPanes: panes };
    }),

  setChartDom: (index, patch) =>
    set((s) => ({
      chartPanes: patchPane(s.chartPanes, clampIndex(index), (p) => ({ ...p, dom: { ...p.dom, ...patch } })),
    })),

  setChartBidAsk: (index, bidAskEnabled) =>
    set((s) => ({
      chartPanes: patchPane(s.chartPanes, clampIndex(index), (p) => ({ ...p, bidAskEnabled })),
    })),

  setChartVolume: (index, volumeEnabled) =>
    set((s) => ({
      chartPanes: patchPane(s.chartPanes, clampIndex(index), (p) => ({ ...p, volumeEnabled })),
    })),

  addChartStudy: (index, study) =>
    set((s) => ({
      chartPanes: patchPane(s.chartPanes, clampIndex(index), (p) => ({ ...p, studies: [...(p.studies ?? []), study] })),
    })),

  updateChartStudy: (index, uid, patch) =>
    set((s) => ({
      chartPanes: patchPane(s.chartPanes, clampIndex(index), (p) => ({
        ...p,
        studies: (p.studies ?? []).map((st) => (st.uid === uid ? { ...st, ...patch } : st)),
      })),
    })),

  removeChartStudy: (index, match) =>
    set((s) => ({
      chartPanes: patchPane(s.chartPanes, clampIndex(index), (p) => ({
        ...p,
        studies: (p.studies ?? []).filter((st) => ('uid' in match ? st.uid !== match.uid : st.type !== match.type)),
      })),
    })),

  setChartAnalysis: (index, analysisId) =>
    set((s) => ({
      chartPanes: patchPane(s.chartPanes, clampIndex(index), (p) => {
        const { analysisId: _drop, ...rest } = p;
        return analysisId ? { ...rest, analysisId } : rest;
      }),
    })),

  setLayoutSplitSizes: (layoutId, path, sizes) =>
    set((s) => {
      const clamped = sizes.map((v) => Math.max(MIN_SPLIT_FRACTION, v));
      const total = clamped.reduce((a, b) => a + b, 0);
      return {
        layoutSizes: {
          ...s.layoutSizes,
          [layoutId]: { ...(s.layoutSizes[layoutId] ?? {}), [path]: clamped.map((v) => v / total) },
        },
      };
    }),

  // Turning a sync on aligns every chart to the selected one right away.
  setLayoutSync: (patch) =>
    set((s) => {
      const layoutSync = { ...s.layoutSync, ...patch };
      const active = s.chartPanes[s.selectedChart];
      let panes = s.chartPanes;
      if (active) {
        for (const i of visibleIndices(s.layoutId)) {
          if (patch.symbol && !s.layoutSync.symbol && active.contract) {
            panes = patchPane(panes, i, (p) => ({ ...p, contract: active.contract }));
          }
          if (patch.interval && !s.layoutSync.interval) {
            panes = patchPane(panes, i, (p) => ({ ...p, timeframe: active.timeframe }));
          }
        }
      }
      return { layoutSync, chartPanes: panes };
    }),

  setPendingDrillTarget: (pendingDrillTarget) => set({ pendingDrillTarget }),
  clearPendingDrillTarget: () => set({ pendingDrillTarget: null }),
});

// ---------------------------------------------------------------------------
// Persistence helpers
// ---------------------------------------------------------------------------

/** Fills missing fields (settings saved by older versions) with defaults. */
export function normalizePanes(raw: unknown): ChartPane[] {
  if (!Array.isArray(raw) || raw.length === 0) return [newPane()];
  return raw.slice(0, MAX_CHARTS).map((p) => newPane(p && typeof p === 'object' ? p as PaneSeed : undefined));
}

/**
 * Converts the pre-layout settings shape (contract / timeframe / dualChart / second* / dom*)
 * into chartPanes + layoutId. Mutates and returns `saved`. No-op when nothing legacy is present.
 */
export function migrateLegacyChartSettings<T extends object>(saved: T): T {
  if (!saved || typeof saved !== 'object') return saved;
  // Old settings are untyped JSON — read their fields loosely
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const s = saved as Record<string, any>;
  const legacyKeys = ['contract', 'timeframe', 'dualChart', 'secondContract', 'secondTimeframe', 'splitRatio', 'domEnabled', 'bidAskEnabled'];
  if (!legacyKeys.some((k) => k in s)) return saved;

  if (!Array.isArray(s.chartPanes)) {
    const dom = (prefix: '' | 'second') => {
      const key = (name: string) => (prefix ? `secondDom${name}` : `dom${name}`);
      const out: Partial<DomSettings> = {};
      if (s[key('Enabled')] !== undefined) out.enabled = s[key('Enabled')];
      if (s[key('Color')] !== undefined) out.color = s[key('Color')];
      if (s[key('HoverExpand')] !== undefined) out.hoverExpand = s[key('HoverExpand')];
      if (s[key('RowLayout')] !== undefined) out.rowLayout = s[key('RowLayout')];
      if (s[key('RowSize')] !== undefined) out.rowSize = s[key('RowSize')];
      if (s[key('BarPlacement')] !== undefined) out.barPlacement = s[key('BarPlacement')];
      if (s[key('BarOffset')] !== undefined) out.barOffset = s[key('BarOffset')];
      if (s[key('BarLength')] !== undefined) out.barLength = s[key('BarLength')];
      return out;
    };
    const first = newPane({ contract: s.contract ?? null, timeframe: s.timeframe, dom: dom(''), bidAskEnabled: s.bidAskEnabled });
    const second = newPane({
      contract: s.secondContract ?? s.contract ?? null,
      timeframe: s.secondTimeframe ?? s.timeframe,
      dom: dom('second'),
      bidAskEnabled: s.secondBidAskEnabled,
    });
    s.chartPanes = [first, second];
    if (s.dualChart) {
      s.layoutId = DUAL_LAYOUT_ID;
      if (typeof s.splitRatio === 'number') {
        s.layoutSizes = { [DUAL_LAYOUT_ID]: { '': [s.splitRatio, 1 - s.splitRatio] } };
      }
    }
  }

  for (const k of [
    ...legacyKeys, 'secondBidAskEnabled',
    'domColor', 'domHoverExpand', 'domRowLayout', 'domRowSize', 'domBarPlacement', 'domBarOffset', 'domBarLength',
    'secondDomEnabled', 'secondDomColor', 'secondDomHoverExpand', 'secondDomRowLayout', 'secondDomRowSize',
    'secondDomBarPlacement', 'secondDomBarOffset', 'secondDomBarLength',
  ]) delete s[k];
  if (s.orderLinkedToChart === 'left') s.orderLinkedToChart = 0;
  else if (s.orderLinkedToChart === 'right') s.orderLinkedToChart = 1;
  return saved;
}
