import type { IChartApi, ISeriesApi, CandlestickData, UTCTimestamp } from 'lightweight-charts';
import type { Bar } from '../../../services/marketDataService';
import type { Order } from '../../../services/orderService';
import type { DrawingsPrimitive } from '../drawings/DrawingsPrimitive';
import type { CountdownPrimitive } from '../CountdownPrimitive';
import type { CrosshairLabelPrimitive } from '../CrosshairLabelPrimitive';
import type { TradeZonePrimitive } from '../TradeZonePrimitive';
import type { MarketDepthPrimitive } from '../MarketDepthPrimitive';
import type { NewsEventsPrimitive } from '../primitives/NewsEventsPrimitive';
import type { BidAskPrimitive } from '../BidAskPrimitive';
import type { VolumePrimitive } from '../VolumePrimitive';
import type { StudiesController } from '../indicators/studies/StudiesController';
import type { PriceLevelPrimitive } from '../primitives/PriceLevelPrimitive';

/** Which chart a hook serves: an index into the layout's chart panes, or the Strategy Lab chart. */
export type ChartId = number | 'backtest';

// ── Single order/position line entry ──────────────────────────────────────────
export type OrderLineEntry = {
  key: string;
  line: PriceLevelPrimitive;
  meta: OrderLineMeta;
  price: number;
};

// ── Preview line role (entry, SL, TP, or quick-order variants) ──
export type PreviewLineRole =
  | { kind: 'entry' }
  | { kind: 'sl' }
  | { kind: 'tp'; index: number };

// ── Bracket info shape (mirrors store's pendingBracketInfo) ──
export interface BracketInfo {
  entryPrice: number;
  slPrice: number | null;
  tpPrices: number[];
  side: number; // OrderSide
  orderSize: number;
  tpSizes: number[];
}

// ── Order line metadata ──
export type OrderLineMeta =
  | { kind: 'position' }
  | { kind: 'order'; order: Order }
  | { kind: 'phantom-bracket'; bracketType: 'sl' | 'tp'; tpIndex?: number; bracketInfo: BracketInfo };

// ── Hit-target for overlay label interactions ──
export type HitTarget = {
  el: HTMLDivElement;
  priority: number; // 0=buttons, 1=entry-click, 2=row-drag
  handler: (e: MouseEvent) => void;
};

// ── Position drag state ──
export type PosDragState = {
  isLong: boolean;
  posSize: number;
  avgPrice: number;
  direction: 'sl' | 'tp' | null;
  snappedPrice: number;
};

// ── All shared refs, declared once in the orchestrator ──
export interface ChartRefs {
  // Core chart
  container: React.RefObject<HTMLDivElement | null>;
  overlay: React.RefObject<HTMLDivElement | null>;
  chart: React.MutableRefObject<IChartApi | null>;
  series: React.MutableRefObject<ISeriesApi<'Candlestick'> | null>;

  // Data
  lastBar: React.MutableRefObject<CandlestickData<UTCTimestamp> | null>;
  dataMap: React.MutableRefObject<Map<number, number>>;
  bars: React.MutableRefObject<Bar[]>;
  /** Only bars at or after this time (unix s) are in the series — see chart/barWindow.ts. 0 = all. */
  windowStartSec: React.MutableRefObject<number>;
  /**
   * Set while a bar replay runs on this chart (see chart/replay/): the series only
   * shows bars up to `endSec`. Live data keeps flowing into refs.bars but is not drawn.
   */
  replay: React.MutableRefObject<{ endSec: number } | null>;

  // Primitives
  drawingsPrimitive: React.MutableRefObject<DrawingsPrimitive | null>;
  countdown: React.MutableRefObject<CountdownPrimitive | null>;
  crosshairLabel: React.MutableRefObject<CrosshairLabelPrimitive | null>;
  whitespaceSeries: React.MutableRefObject<ISeriesApi<'Line'> | null>;
  tradeZonePrimitive: React.MutableRefObject<TradeZonePrimitive | null>;
  domPrimitive: React.MutableRefObject<MarketDepthPrimitive | null>;
  newsEventsPrimitive: React.MutableRefObject<NewsEventsPrimitive | null>;
  bidAskPrimitive: React.MutableRefObject<BidAskPrimitive | null>;
  volumePrimitive: React.MutableRefObject<VolumePrimitive | null>;
  /** Technical indicators (studies) drawn on this chart. */
  studies: React.MutableRefObject<StudiesController | null>;

  // DOM elements
  ohlc: React.RefObject<HTMLDivElement | null>;
  instrumentLabel: React.RefObject<HTMLDivElement | null>;

  // Shared flags
  qoHovered: React.MutableRefObject<boolean>;
  labelHovered: React.MutableRefObject<boolean>;
  lastPnlCache: React.MutableRefObject<{ text: string; bg: string }>;
  isDragging: React.MutableRefObject<boolean>;
  draggingKey: React.MutableRefObject<string | null>;
  labelPosCache: React.MutableRefObject<Map<string, 'right' | 'mid'>>;

  // Hit-target registry (shared between drawings + overlay labels)
  hitTargets: React.MutableRefObject<HitTarget[]>;
  updateOverlay: React.MutableRefObject<() => void>;
  scheduleOverlaySync: React.MutableRefObject<() => void>;

  // Preview lines
  previewLines: React.MutableRefObject<PriceLevelPrimitive[]>;
  previewRoles: React.MutableRefObject<PreviewLineRole[]>;
  previewPrices: React.MutableRefObject<number[]>;

  // Order lines
  orderEntries: React.MutableRefObject<OrderLineEntry[]>;

  // Position drag-to-create SL/TP
  posDrag: React.MutableRefObject<PosDragState | null>;
  posDragLine: React.MutableRefObject<PriceLevelPrimitive | null>;

  // TP size +/- redistribution
  hoveredTpOrderId: React.MutableRefObject<string | null>;
  tpRedistInFlight: React.MutableRefObject<boolean>;

  // Scroll button
  scrollBtnShown: React.MutableRefObject<boolean>;

  // Peer-chart crosshair sync (set by ChartArea in dual-chart mode)
  peerSync: React.MutableRefObject<((price: number, time: unknown) => void) | null>;
  // True when the peer chart is the active hovered chart (suppresses QO in dual mode)
  peerHovered: React.MutableRefObject<boolean>;
}
