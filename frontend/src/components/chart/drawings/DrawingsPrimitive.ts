import type {
  ISeriesApi,
  IChartApiBase,
  SeriesType,
  Time,
  IPrimitivePaneView,
  SeriesAttachedParameter,
  PrimitiveHoveredItem,
  IPrimitivePaneRenderer,
  ISeriesPrimitiveAxisView,
  PrimitivePaneViewZOrder,
} from 'lightweight-charts';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { ISeriesPrimitive } from 'lightweight-charts';
import type { Drawing, FRVPDrawing, FibDrawing } from '../../../types/drawing';
import type { Bar } from '../../../services/marketDataService';
import { COLOR_TEXT_MUTED, COLOR_LABEL_TEXT } from '../../../constants/colors';
import { FONT_FAMILY } from '../../../constants/layout';
import { contrastText } from '../hooks/labelUtils';
import { debugLog } from '../../../utils/debugLog';
import { stackAxisLabels } from '../utils/stackAxisLabels';
import { countdownBadgeHalfH } from '../CountdownPrimitive';
import { PRICE_AXIS_LABEL_H, PRICE_SCALE_FONT_SIZE } from '../chartTheme';
import { HLinePaneView } from './HLineRenderer';
import { OvalPaneView } from './OvalRenderer';
import { ArrowPathPaneView } from './ArrowPathRenderer';
import { RulerPaneView } from './RulerRenderer';
import { FreeDrawPaneView } from './FreeDrawRenderer';
import { RectPaneView } from './RectRenderer';
import { MarkerPaneView } from './MarkerRenderer';
import { FRVPPaneView } from './FRVPRenderer';
import { FibPaneView } from './FibRenderer';
import { VLinePaneView } from './VLineRenderer';
import { PositionPaneView } from './PositionRenderer';
import type { Contract } from '../../../services/marketDataService';
import { COLOR_BUY, COLOR_SELL, COLOR_TEXT_DIM } from '../../../constants/colors';
import { computeRangeBounds, buildRangeVolumeMap } from './frvpRangeVolume';

type DrawingPaneView =
  | HLinePaneView | VLinePaneView | RectPaneView | OvalPaneView | ArrowPathPaneView
  | RulerPaneView | FreeDrawPaneView | MarkerPaneView | FRVPPaneView | FibPaneView | PositionPaneView;

/**
 * Transient creation previews, in paint order (later = on top).
 * Each drawing module exports a factory (ovalPreview, rectPreview, ...) that builds the view.
 */
const PREVIEW_ORDER = ['oval', 'rect', 'arrowpath', 'ruler', 'freedraw', 'frvp', 'frvpRange', 'fib', 'selection'] as const;
export type PreviewKind = typeof PREVIEW_ORDER[number];

// ---------------------------------------------------------------------------
// Price axis label for drawings (shows price on the right Y-axis scale)
// ---------------------------------------------------------------------------
const contrastTextColor = (hex: string) => contrastText(hex, COLOR_LABEL_TEXT);

export interface IAxisCoordinator {
  registerAxisLabel(id: string, price: number, color: string, text: string, textColor: string): void;
  unregisterAxisLabel(id: string): void;
  setDraggingLabel(id: string | null): void;
}

interface AxisLabelItem { y: number; text: string; color: string; textColor: string; selected: boolean }

/**
 * Price-scale labels of hlines, studies, orders and alerts: full scale width,
 * same font as the current-price badge (CountdownPrimitive), so every label on
 * the scale has the same size.
 */
class StackedAxisLabelsRenderer implements IPrimitivePaneRenderer {
  private readonly _items: AxisLabelItem[];
  constructor(items: AxisLabelItem[]) { this._items = items; }

  draw(target: CanvasRenderingTarget2D): void {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      ctx.font = `${PRICE_SCALE_FONT_SIZE}px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const it of this._items) {
        const y = Math.round(it.y);
        ctx.fillStyle = it.color;
        ctx.fillRect(0, y - PRICE_AXIS_LABEL_H / 2, mediaSize.width, PRICE_AXIS_LABEL_H);
        ctx.fillStyle = it.textColor;
        ctx.fillText(it.text, mediaSize.width / 2, y);
      }
    });
  }
}

class StackedAxisLabelsPaneView implements IPrimitivePaneView {
  private _items: AxisLabelItem[] = [];
  update(items: AxisLabelItem[]): void { this._items = items; }
  renderer(): IPrimitivePaneRenderer { return new StackedAxisLabelsRenderer(this._items); }
  zOrder(): PrimitivePaneViewZOrder { return 'normal'; }
}

// Custom renderer for the selected drawing's price label (draws on top of everything)
class SelectedDrawingAxisRenderer implements IPrimitivePaneRenderer {
  private _text: string;
  private _y: number;
  private _bgColor: string;
  private _textColor: string;

  constructor(text: string, y: number, bgColor: string, textColor: string) {
    this._text = text;
    this._y = y;
    this._bgColor = bgColor;
    this._textColor = textColor;
  }

  draw(target: CanvasRenderingTarget2D): void {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const vPad = (PRICE_AXIS_LABEL_H - PRICE_SCALE_FONT_SIZE) / 2;
      const totalHeight = PRICE_AXIS_LABEL_H;
      const top = this._y - totalHeight / 2;

      ctx.fillStyle = this._bgColor;
      ctx.fillRect(0, top, mediaSize.width, totalHeight);

      ctx.fillStyle = this._textColor;
      ctx.font = `bold ${PRICE_SCALE_FONT_SIZE}px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(this._text, mediaSize.width / 2, top + vPad);
    });
  }
}

class SelectedDrawingAxisPaneView implements IPrimitivePaneView {
  _text = '';
  _y = 0;
  _bgColor = COLOR_TEXT_MUTED;
  _textColor = '#ffffff';

  update(text: string, y: number, bgColor: string, textColor: string): void {
    this._text = text;
    this._y = y;
    this._bgColor = bgColor;
    this._textColor = textColor;
  }

  renderer(): IPrimitivePaneRenderer {
    return new SelectedDrawingAxisRenderer(this._text, this._y, this._bgColor, this._textColor);
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'top';
  }
}

// ---------------------------------------------------------------------------
// Main DrawingsPrimitive
// ---------------------------------------------------------------------------
export class DrawingsPrimitive implements ISeriesPrimitive<Time> {
  private _chart: IChartApiBase<Time> | null = null;
  private _series: ISeriesApi<SeriesType, Time> | null = null;
  private _requestUpdate: (() => void) | null = null;

  private _drawings: Drawing[] = [];
  private _selectedIds: string[] = [];
  private _paneViews: DrawingPaneView[] = [];

  // Shared VP VolumeMap ref for all FRVP drawings (real trade ticks, session-scoped)
  private _sharedVolumeMap: { current: Map<number, number> } = { current: new Map() };
  // Cached hover price and expand maps — restored after _rebuildViews so ticks don't blink
  private _frvpHoverPrice: number | null = null;
  // Position whose Long / Short button is under the mouse — kept across view rebuilds
  private _hoveredSideId: string | null = null;
  private _frvpExpandCache: Map<string, Map<number, number>> = new Map();
  // Raw bars for range-mode pMin/pMax computation
  private _barsRef: Bar[] = [];
  private _tickSize = 0.01;
  // Instrument of this chart — position labels depend on its tick size and market type
  private _contract: Contract | null = null;

  // Active creation previews, keyed by kind (painted in PREVIEW_ORDER)
  private _previews = new Map<PreviewKind, IPrimitivePaneView>();

  // Latest bar time — used to resolve t2Auto for range FRVPs
  private _lastBarTime = 0;

  // Price axis labels for drawings
  private _decimals = 2;
  private _priceAxisTextCache = new Map<string, string>();
  private _stackedAxisPaneView = new StackedAxisLabelsPaneView();
  private _emptyAxisViews: readonly ISeriesPrimitiveAxisView[] = [];
  private _selectedAxisPaneView = new SelectedDrawingAxisPaneView();
  private _emptyPaneViews: readonly IPrimitivePaneView[] = [];
  /** Cached de-overlapped Y for the selected hline (set in priceAxisViews) */
  private _selectedHLineAxisY: number | null = null;
  /** Current price from the countdown label — drawing labels avoid this zone */
  private _countdownPrice: number | null = null;
  /** Offset from price coordinate to geometric label center (0 when no timer row) */
  private _countdownTimerOffset = 0;
  /** External axis labels registered by order-line primitives */
  private _externalLabels = new Map<string, { price: number; color: string; text: string; textColor: string }>();
  /** ID of the external label currently being dragged — rendered elevated, excluded from stacking */
  private _draggingLabelId: string | null = null;
  private _draggingOrderAxisPaneView = new SelectedDrawingAxisPaneView();
  private _crosshairSuppressor: ((suppressed: boolean) => void) | null = null;

  /** When false, paneViews() returns empty — used to exclude drawings from screenshots */
  visible = true;

  attached(param: SeriesAttachedParameter<Time, SeriesType>): void {
    this._chart = param.chart;
    this._series = param.series;
    this._requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this._chart = null;
    this._series = null;
    this._requestUpdate = null;
  }

  /** Called by React when store drawings change */
  setDrawings(drawings: Drawing[], selectedIds: string[]): void {
    this._drawings = drawings;
    this._selectedIds = selectedIds;
    this._rebuildViews();
    this._requestUpdate?.();
  }

  /** Feed current price so drawing labels can avoid the countdown label zone */
  setCountdownPrice(price: number | null, timerOffset = 0): void {
    this._countdownPrice = price;
    this._countdownTimerOffset = timerOffset;
  }

  registerAxisLabel(id: string, price: number, color: string, text: string, textColor: string): void {
    this._externalLabels.set(id, { price, color, text, textColor });
    this._requestUpdate?.();
  }

  unregisterAxisLabel(id: string): void {
    if (this._externalLabels.delete(id)) this._requestUpdate?.();
  }

  setCrosshairSuppressor(fn: ((suppressed: boolean) => void) | null): void {
    this._crosshairSuppressor = fn;
  }

  setDraggingLabel(id: string | null): void {
    this._draggingLabelId = id;
    this._crosshairSuppressor?.(id !== null);
    this._requestUpdate?.();
  }

  /** Update decimal places for price formatting (call when contract changes) */
  setDecimals(decimals: number): void {
    this._decimals = decimals;
  }

  /** Instrument used by position drawings (call before setDrawings) */
  setContract(contract: Contract | null): void {
    this._contract = contract;
  }

  /** Pass the live VolumeMap reference from MarketDepthPrimitive for FRVP drawings */
  setSharedVolumeMap(map: Map<number, number>): void {
    this._sharedVolumeMap.current = map;
  }

  /** Update tick size for FRVP bar sizing (call when contract changes) */
  setTickSize(tickSize: number): void {
    this._tickSize = tickSize > 0 ? tickSize : 0.01;
  }

  /** Called when a range-mode FRVP's auto-computed bounds differ from the stored values */
  private _onRangeBoundsUpdate: ((id: string, pMin: number, pMax: number) => void) | null = null;
  /** Tracks last synced bounds per drawing to prevent infinite microtask loop */
  private _lastSyncedBounds = new Map<string, { pMin: number; pMax: number }>();

  /** Register a callback to sync auto-computed range bounds back to the store */
  setOnRangeBoundsUpdate(cb: (id: string, pMin: number, pMax: number) => void): void {
    this._onRangeBoundsUpdate = cb;
  }

  /** Feed raw bars for range-mode FRVP volume computation */
  setBarsRef(bars: Bar[]): void {
    this._barsRef = bars;
    const hasRange = this._drawings.some((d) => d.type === 'frvp' && (d as FRVPDrawing).mode === 'range');
    if (hasRange) {
      this._rebuildViews();
      this._requestUpdate?.();
    }
  }

  /** Compute pMin/pMax from loaded bars in [t1, t2]. Returns null if no bars in range. */
  computeRangeBounds(t1: number, t2: number): { pMin: number; pMax: number } | null {
    return computeRangeBounds(this._barsRef, t1, t2);
  }

  /** Show (or replace) a creation preview. Build the view with the drawing's preview factory. */
  setPreview(kind: PreviewKind, view: IPrimitivePaneView): void {
    this._previews.set(kind, view);
    this._requestUpdate?.();
  }

  /** Remove one or more creation previews. */
  clearPreview(...kinds: PreviewKind[]): void {
    let changed = false;
    for (const k of kinds) if (this._previews.delete(k)) changed = true;
    if (changed) this._requestUpdate?.();
  }

  /** Track latest bar time for t2Auto resolution in range FRVPs */
  setLastBarTime(t: number): void {
    this._lastBarTime = t;
    const hasRange = this._drawings.some((d) => d.type === 'frvp' && (d as FRVPDrawing).mode === 'range' && (d as FRVPDrawing).t2Auto);
    if (!hasRange) return;
    this._rebuildViews();
    this._requestUpdate?.();
  }

  /** Forward hover price to all FRVP pane views for bar highlight + label */
  setFRVPHoverPrice(price: number | null): void {
    this._frvpHoverPrice = price;
    let changed = false;
    for (const v of this._paneViews) {
      if (v instanceof FRVPPaneView) {
        if (v.setHoverPrice(price)) changed = true;
      }
    }
    if (changed) this._requestUpdate?.();
  }


  /** Highlight the Long / Short button of one position (null = none) */
  setHoveredSideButton(drawingId: string | null): void {
    this._hoveredSideId = drawingId;
    if (this._applySideHover()) this._requestUpdate?.();
  }

  private _applySideHover(): boolean {
    let changed = false;
    for (const v of this._paneViews) {
      if (v instanceof PositionPaneView && v.setSideHovered(v.drawingId === this._hoveredSideId)) changed = true;
    }
    return changed;
  }

  private _rebuildViews(): void {
    if (!this._series || !this._chart) {
      this._paneViews = [];
      return;
    }
    // Snapshot expand maps before wiping views so animation state survives the rebuild
    for (const v of this._paneViews) {
      if (v instanceof FRVPPaneView) {
        this._frvpExpandCache.set(v.drawingId, v.getExpandMap());
      }
    }
    this._paneViews = this._drawings.map((d) => {
      const selected = this._selectedIds.includes(d.id);
      if (d.type === 'hline') {
        return new HLinePaneView(d, selected, this._series!, this._chart!);
      } else if (d.type === 'vline') {
        return new VLinePaneView(d, selected, this._series!, this._chart!);
      } else if (d.type === 'rect') {
        return new RectPaneView(d, selected, this._series!, this._chart!);
      } else if (d.type === 'oval') {
        return new OvalPaneView(d, selected, this._series!, this._chart!);
      } else if (d.type === 'ruler') {
        return new RulerPaneView(d, selected, this._series!, this._chart!, this._decimals);
      } else if (d.type === 'arrowpath') {
        return new ArrowPathPaneView(d, selected, this._series!, this._chart!);
      } else if (d.type === 'marker') {
        return new MarkerPaneView(d, selected, this._series!, this._chart!);
      } else if (d.type === 'frvp') {
        const frvp = d as FRVPDrawing;
        if (frvp.mode === 'range' && frvp.t2 !== undefined) {
          // Resolve effective t2: auto-follow latest bar when t2Auto is true
          const effectiveT2 = frvp.t2Auto && this._lastBarTime > 0 ? this._lastBarTime : frvp.t2;
          const effectiveFrvp = effectiveT2 !== frvp.t2 ? { ...frvp, t2: effectiveT2 } : frvp;
          // Auto-sync pMin/pMax from actual candle range if they differ.
          // Gate with _lastSyncedBounds to prevent microtask→updateDrawing→_rebuildViews loop.
          const bounds = this.computeRangeBounds(frvp.anchorTime, effectiveT2);
          if (bounds && this._onRangeBoundsUpdate) {
            const tol = this._tickSize;
            const last = this._lastSyncedBounds.get(frvp.id);
            const alreadySynced = last &&
              Math.abs(last.pMin - bounds.pMin) <= tol &&
              Math.abs(last.pMax - bounds.pMax) <= tol;
            if (!alreadySynced && (Math.abs(bounds.pMin - frvp.pMin) > tol || Math.abs(bounds.pMax - frvp.pMax) > tol)) {
              const cb = this._onRangeBoundsUpdate;
              const id = frvp.id;
              const { pMin, pMax } = bounds;
              this._lastSyncedBounds.set(id, { pMin, pMax });
              queueMicrotask(() => cb(id, pMin, pMax));
            }
          }
          // Build volume map from bars in [t1, t2] only — not the full-session shared map.
          const rangeMap = buildRangeVolumeMap(this._barsRef, frvp.anchorTime, effectiveT2, this._tickSize);
          return new FRVPPaneView(effectiveFrvp, selected, this._series!, this._chart!, { current: rangeMap }, this._tickSize, this._requestUpdate);
        }
        return new FRVPPaneView(d as FRVPDrawing, selected, this._series!, this._chart!, this._sharedVolumeMap, this._tickSize, this._requestUpdate);
      } else if (d.type === 'fib') {
        return new FibPaneView(d as FibDrawing, selected, this._series!, this._chart!, this._decimals);
      } else if (d.type === 'position') {
        return new PositionPaneView(d, selected, this._series!, this._chart!, this._contract, this._decimals);
      } else {
        return new FreeDrawPaneView(d, selected, this._series!, this._chart!);
      }
    });
    // Restore hover price and expand maps so ticks don't cause a one-frame blink
    this._applySideHover();
    for (const v of this._paneViews) {
      if (v instanceof FRVPPaneView) {
        if (this._frvpHoverPrice !== null) v.setHoverPrice(this._frvpHoverPrice);
        const cached = this._frvpExpandCache.get(v.drawingId);
        if (cached) v.setExpandMap(cached);
      }
    }
  }

  updateAllViews(): void {
    // Called automatically by LWC on viewport change — no-op, renderers recalculate in draw
  }

  paneViews(): readonly IPrimitivePaneView[] {
    if (!this.visible) return [];
    if (this._previews.size === 0) return this._paneViews;
    const views: IPrimitivePaneView[] = [...this._paneViews];
    for (const kind of PREVIEW_ORDER) {
      const preview = this._previews.get(kind);
      if (preview) views.push(preview);
    }
    return views;
  }

  /** Labels are drawn full-width by `priceAxisPaneViews` (like the current-price badge), not as library axis views. */
  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    return this._emptyAxisViews;
  }

  /** Price-scale labels of hlines and registered labels (studies, orders, alerts), de-overlapped. */
  private _stackedAxisItems(): AxisLabelItem[] {
    const series = this._series!;
    const hlines = this._drawings.filter((d) => d.type === 'hline');
    const externalEntries = Array.from(this._externalLabels.entries());
    const items: AxisLabelItem[] = [];
    // Selected positions show their three prices on the scale
    const positions = this._drawings.filter((d) => d.type === 'position' && this._selectedIds.includes(d.id));
    if (hlines.length === 0 && externalEntries.length === 0 && positions.length === 0) return items;

    for (const d of positions) {
      if (d.type !== 'position') continue;
      for (const [price, color] of [[d.targetPrice, COLOR_BUY], [d.entryPrice, COLOR_TEXT_DIM], [d.stopPrice, COLOR_SELL]] as const) {
        const y = series.priceToCoordinate(price);
        if (y === null) continue;
        const text = price.toLocaleString('en-US', { minimumFractionDigits: this._decimals, maximumFractionDigits: this._decimals });
        items.push({ y, text, color, textColor: '#ffffff', selected: false });
      }
    }

    for (const d of hlines) {
      const y = series.priceToCoordinate(d.price);
      if (y === null) continue;
      const cacheKey = `${d.id}:${d.price}:${this._decimals}`;
      let text = this._priceAxisTextCache.get(cacheKey);
      if (text === undefined) {
        text = d.price.toLocaleString('en-US', {
          minimumFractionDigits: this._decimals,
          maximumFractionDigits: this._decimals,
        });
        this._priceAxisTextCache.set(cacheKey, text);
      }
      items.push({ y, text, color: d.color, textColor: contrastTextColor(d.color), selected: this._selectedIds.includes(d.id) });
    }

    for (const [id, label] of externalEntries) {
      if (id === this._draggingLabelId) continue;
      const y = series.priceToCoordinate(label.price);
      if (y === null) continue;
      items.push({ y, text: label.text, color: label.color, textColor: label.textColor, selected: false });
    }

    const rawCountdownY = this._countdownPrice !== null
      ? series.priceToCoordinate(this._countdownPrice)
      : null;
    const countdownY = rawCountdownY !== null ? (rawCountdownY as number) + this._countdownTimerOffset : null;
    const countdownZone = countdownBadgeHalfH(this._countdownTimerOffset) + PRICE_AXIS_LABEL_H / 2;
    return stackAxisLabels(items, countdownY, PRICE_AXIS_LABEL_H, countdownZone);
  }

  priceAxisPaneViews(): readonly IPrimitivePaneView[] {
    if (!this._series || !this.visible) return this._emptyPaneViews;

    const views: IPrimitivePaneView[] = [];

    // Stacked labels, full width; the selected hline's is drawn elevated below
    const items = this._stackedAxisItems();
    this._selectedHLineAxisY = items.find((it) => it.selected)?.y ?? null;
    if (items.length > 0) {
      this._stackedAxisPaneView.update(items.filter((it) => !it.selected));
      views.push(this._stackedAxisPaneView);
    }

    // Elevated label for a dragging order line
    if (this._draggingLabelId !== null) {
      const label = this._externalLabels.get(this._draggingLabelId);
      if (label) {
        const y = this._series.priceToCoordinate(label.price);
        if (y !== null) {
          this._draggingOrderAxisPaneView.update(label.text, y as number, label.color, label.textColor);
          views.push(this._draggingOrderAxisPaneView);
        }
      }
    }

    // Elevated label for the selected hline
    if (this._selectedIds.length === 1) {
      const selected = this._drawings.find((d) => d.id === this._selectedIds[0] && d.type === 'hline');
      if (selected && selected.type === 'hline') {
        const y = this._selectedHLineAxisY ?? this._series.priceToCoordinate(selected.price);
        debugLog.log('DrawingsPrimitive.priceAxisPaneViews HLINE DRAG', {
          drawingId: selected.id, color: selected.color, price: selected.price, y,
        });
        if (y !== null) {
          const text = selected.price.toLocaleString('en-US', {
            minimumFractionDigits: this._decimals,
            maximumFractionDigits: this._decimals,
          });
          this._selectedAxisPaneView.update(text, y, selected.color, contrastTextColor(selected.color));
          views.push(this._selectedAxisPaneView);
        }
      }
    }

    return views.length > 0 ? views : this._emptyPaneViews;
  }

  /** Check if (x, y) hits a resize handle on the selected oval or arrow path node. */
  getHandleAt(x: number, y: number): { drawingId: string; handle: string } | null {
    for (const view of this._paneViews) {
      if (!('hitTestHandle' in view)) continue;
      const handle = view.hitTestHandle(x, y);
      if (handle) return { drawingId: view.drawingId, handle };
    }
    return null;
  }

  /** Return IDs of drawings whose bounding box overlaps the given rectangle */
  getDrawingsInRect(x1: number, y1: number, x2: number, y2: number): string[] {
    const selLeft = Math.min(x1, x2);
    const selRight = Math.max(x1, x2);
    const selTop = Math.min(y1, y2);
    const selBottom = Math.max(y1, y2);
    const ids: string[] = [];
    for (const view of this._paneViews) {
      if (view instanceof MarkerPaneView) continue; // markers are not user-selectable
      const bb = view.getBoundingBox();
      if (!bb) continue;
      // AABB overlap check
      if (bb.x1 <= selRight && bb.x2 >= selLeft && bb.y1 <= selBottom && bb.y2 >= selTop) {
        ids.push(view.drawingId);
      }
    }
    return ids;
  }

  hitTest(x: number, y: number): PrimitiveHoveredItem | null {
    // Iterate in reverse (topmost first)
    for (let i = this._paneViews.length - 1; i >= 0; i--) {
      const view = this._paneViews[i];
      if (view instanceof MarkerPaneView) continue; // markers don't participate in hit testing
      if (view.hitTest(x, y)) {
        return {
          externalId: view.drawingId,
          cursorStyle: undefined,
          zOrder: 'normal',
        };
      }
    }
    return null;
  }
}
