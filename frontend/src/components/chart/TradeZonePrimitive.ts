import type {
  IChartApiBase,
  ISeriesApi,
  SeriesType,
  Time,
  SeriesAttachedParameter,
  ISeriesPrimitive,
  IPrimitivePaneView,
  IPrimitivePaneRenderer,
} from 'lightweight-charts';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { Trade } from '../../services/tradeService';
import { OrderSide } from '../../types/enums';
import { floorToCandlePeriod } from './barUtils';
import { buildEntryMap } from '../../utils/tradeMatching';

// ── Types ──────────────────────────────────────────────────────────────────

export interface TradeZone {
  entryTrade: Trade;
  exitTrade: Trade;
  profitable: boolean;
}

// ── Trade Matching ─────────────────────────────────────────────────────────

/**
 * Match visible closing trades to their opening half-turns.
 * Returns a TradeZone for each successfully matched pair.
 */
export function matchTrades(
  sessionTrades: Trade[],
  visibleTradeIds: string[],
  contractId: string,
): TradeZone[] {
  const entryMap = buildEntryMap(sessionTrades);
  const zones: TradeZone[] = [];

  for (const tradeId of visibleTradeIds) {
    const exit = sessionTrades.find(
      (t) =>
        t.id === tradeId &&
        String(t.contractId) === String(contractId) &&
        t.profitAndLoss != null &&
        !t.voided,
    );
    if (!exit) continue;
    const entry = entryMap.get(exit.id);
    if (!entry) continue;

    zones.push({
      entryTrade: entry,
      exitTrade: exit,
      profitable: (exit.profitAndLoss ?? 0) > 0,
    });
  }

  return zones;
}

// ── Renderer ───────────────────────────────────────────────────────────────

import { COLOR_BUY, COLOR_SELL, COLOR_BTN_SELL_HOVER } from '../../constants/colors';
import { drawMarkerLabel } from './drawings/markerLabel';

const GREEN = COLOR_BUY;
const RED = COLOR_SELL;
const MIN_RECT_W = 6; // minimum rectangle width in CSS px

class TradeZoneRenderer implements IPrimitivePaneRenderer {
  private _zones: TradeZone[];
  private _series: ISeriesApi<SeriesType, Time>;
  private _chart: IChartApiBase<Time>;
  private _periodSec: number;
  private _decimals: number;
  private _extendRight: boolean;

  constructor(
    zones: TradeZone[],
    series: ISeriesApi<SeriesType, Time>,
    chart: IChartApiBase<Time>,
    periodSec: number,
    decimals: number,
    extendRight: boolean,
  ) {
    this._zones = zones;
    this._series = series;
    this._chart = chart;
    this._periodSec = periodSec;
    this._decimals = decimals;
    this._extendRight = extendRight;
  }

  draw(target: CanvasRenderingTarget2D): void {
    target.useBitmapCoordinateSpace(
      ({ context: ctx, verticalPixelRatio: vpr, horizontalPixelRatio: hpr, bitmapSize }) => {
        for (const zone of this._zones) {
          this._drawZone(ctx, zone, vpr, hpr, bitmapSize.width);
        }
      },
    );
  }

  private _drawZone(
    ctx: CanvasRenderingContext2D,
    zone: TradeZone,
    vpr: number,
    hpr: number,
    canvasWidth: number,
  ): void {
    const entryTs = Math.floor(
      new Date(zone.entryTrade.creationTimestamp).getTime() / 1000,
    );
    const exitTs = Math.floor(
      new Date(zone.exitTrade.creationTimestamp).getTime() / 1000,
    );

    // For tick bars periodSec=0 — bar boundaries aren't fixed time intervals,
    // so we binary-search the series for the latest bar whose time ≤ the trade timestamp.
    const seriesData = this._series.data() as any[];
    const findTickBarTime = (ts: number): number | null => {
      let lo = 0, hi = seriesData.length - 1, result: number | null = null;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if ((seriesData[mid].time as number) <= ts) {
          result = seriesData[mid].time as number;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      return result;
    };

    const entryCandle = this._periodSec > 0
      ? floorToCandlePeriod(entryTs, this._periodSec)
      : (findTickBarTime(entryTs) as unknown as ReturnType<typeof floorToCandlePeriod>);
    const exitCandle = this._periodSec > 0
      ? floorToCandlePeriod(exitTs, this._periodSec)
      : (findTickBarTime(exitTs) as unknown as ReturnType<typeof floorToCandlePeriod>);

    if (entryCandle === null || exitCandle === null) return;

    const cssX1 = this._chart
      .timeScale()
      .timeToCoordinate(entryCandle as unknown as Time);
    const cssY1 = this._series.priceToCoordinate(zone.entryTrade.price);
    const cssX2 = this._chart
      .timeScale()
      .timeToCoordinate(exitCandle as unknown as Time);
    const cssY2 = this._series.priceToCoordinate(zone.exitTrade.price);

    if (cssX1 === null || cssY1 === null || cssX2 === null || cssY2 === null)
      return;

    // Ensure minimum width
    let adjCssX2: number = cssX2;
    if (Math.abs(cssX2 - cssX1) < MIN_RECT_W) {
      adjCssX2 = cssX1 + MIN_RECT_W;
    }

    const x1 = cssX1 * hpr;
    const y1 = cssY1 * vpr;
    const x2 = adjCssX2 * hpr;
    const y2 = cssY2 * vpr;

    const color = zone.profitable ? GREEN : RED;

    const rectLeft = Math.min(x1, x2);
    const rectTop = Math.min(y1, y2);
    const rectRight = this._extendRight ? canvasWidth : Math.max(x1, x2);
    const rectW = rectRight - rectLeft;
    const rectH = Math.abs(y2 - y1) || Math.round(2 * vpr); // min 2px if same price

    // Semi-transparent fill
    ctx.fillStyle = color + '25';
    ctx.fillRect(rectLeft, rectTop, rectW, rectH);

    // If extending right, overlay a stronger rectangle for entry→exit span only
    if (this._extendRight) {
      const tradeRectRight = Math.max(x1, x2);
      const tradeRectW = tradeRectRight - rectLeft;
      ctx.fillStyle = color + '40';
      ctx.fillRect(rectLeft, rectTop, tradeRectW, rectH);
    }

    // Dashed horizontal lines at entry and exit price across the rectangle
    ctx.setLineDash([Math.round(4 * hpr), Math.round(3 * hpr)]);
    ctx.strokeStyle = color + '90';
    ctx.lineWidth = Math.round(1 * hpr);
    ctx.beginPath();
    ctx.moveTo(rectLeft, y1);
    ctx.lineTo(rectLeft + rectW, y1);
    ctx.moveTo(rectLeft, y2);
    ctx.lineTo(rectLeft + rectW, y2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Look up candle data so labels sit outside the candle body
    const entryBar = seriesData.find((d: any) => d.time === entryCandle);
    const exitBar = seriesData.find((d: any) => d.time === exitCandle);

    // Long (entry side=0 buy): entry below candle, exit above
    // Short (entry side!=0 sell): entry above candle, exit below
    const isLong = zone.entryTrade.side === OrderSide.Buy;

    const entryAnchorPrice = isLong
      ? (entryBar?.low ?? zone.entryTrade.price)
      : (entryBar?.high ?? zone.entryTrade.price);
    const cssEntryAnchorY = this._series.priceToCoordinate(entryAnchorPrice);
    const entryAnchorY = cssEntryAnchorY !== null ? cssEntryAnchorY * vpr : y1;

    this._drawLabel(ctx, x1, entryAnchorY, 'Entry', zone.entryTrade, '#4a80b0', vpr, hpr, isLong ? 'below' : 'above');

    const exitAnchorPrice = isLong
      ? (exitBar?.high ?? zone.exitTrade.price)
      : (exitBar?.low ?? zone.exitTrade.price);
    const cssExitAnchorY = this._series.priceToCoordinate(exitAnchorPrice);
    const exitAnchorY = cssExitAnchorY !== null ? cssExitAnchorY * vpr : y2;

    this._drawLabel(ctx, x2, exitAnchorY, 'Exit', zone.exitTrade, COLOR_BTN_SELL_HOVER, vpr, hpr, isLong ? 'above' : 'below');

    // Dashed line from entry to exit
    ctx.setLineDash([Math.round(4 * hpr), Math.round(4 * hpr)]);
    ctx.strokeStyle = color + '60';
    ctx.lineWidth = Math.round(1 * hpr);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private _drawLabel(
    ctx: CanvasRenderingContext2D,
    x: number,
    anchorY: number,
    label: string,
    trade: Trade,
    arrowColor: string,
    vpr: number,
    hpr: number,
    placement: 'above' | 'below',
  ): void {
    const priceText = trade.price.toFixed(this._decimals);
    const text = `${label}  ${trade.size} @ ${priceText}`;
    drawMarkerLabel(ctx, { x, anchorY, text, arrowColor, placement, vpr, hpr });
  }
}

// ── PaneView ───────────────────────────────────────────────────────────────

class TradeZonePaneView implements IPrimitivePaneView {
  private _zones: TradeZone[] = [];
  private _primitive: TradeZonePrimitive;

  constructor(primitive: TradeZonePrimitive) {
    this._primitive = primitive;
  }

  setZones(zones: TradeZone[]): void {
    this._zones = zones;
  }

  zOrder(): 'top' {
    return 'top';
  }

  renderer(): IPrimitivePaneRenderer | null {
    const chart = this._primitive.getChart();
    const series = this._primitive.getSeries();
    if (!chart || !series || this._zones.length === 0) return null;
    return new TradeZoneRenderer(
      this._zones,
      series,
      chart,
      this._primitive.getPeriodSec(),
      this._primitive.getDecimals(),
      this._primitive.getExtendRight(),
    );
  }
}

// ── Primitive ──────────────────────────────────────────────────────────────

export class TradeZonePrimitive implements ISeriesPrimitive<Time> {
  private _chart: IChartApiBase<Time> | null = null;
  private _series: ISeriesApi<SeriesType, Time> | null = null;
  private _requestUpdate: (() => void) | null = null;
  private _zones: TradeZone[] = [];
  private _periodSec = 60;
  private _decimals = 2;
  private _extendRight = false;
  private _paneView: TradeZonePaneView;
  private _paneViewsArr: readonly IPrimitivePaneView[];
  private _emptyPaneViews: readonly IPrimitivePaneView[] = [];
  visible = true;

  constructor() {
    this._paneView = new TradeZonePaneView(this);
    this._paneViewsArr = [this._paneView];
  }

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

  setData(zones: TradeZone[]): void {
    this._zones = zones;
    this._paneView.setZones(zones);
    this._requestUpdate?.();
  }

  setPeriod(periodSec: number): void {
    this._periodSec = periodSec;
  }

  setDecimals(decimals: number): void {
    this._decimals = decimals;
  }

  getChart(): IChartApiBase<Time> | null {
    return this._chart;
  }

  getSeries(): ISeriesApi<SeriesType, Time> | null {
    return this._series;
  }

  getPeriodSec(): number {
    return this._periodSec;
  }

  getDecimals(): number {
    return this._decimals;
  }

  setExtendRight(extend: boolean): void {
    this._extendRight = extend;
    this._requestUpdate?.();
  }

  getExtendRight(): boolean {
    return this._extendRight;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    if (!this.visible || this._zones.length === 0) return this._emptyPaneViews;
    return this._paneViewsArr;
  }

  updateAllViews(): void {
    // no-op — renderer recalculates coordinates each frame
  }
}
