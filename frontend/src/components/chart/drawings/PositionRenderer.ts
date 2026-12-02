import type { IChartApiBase, ISeriesApi, Logical, SeriesType, Time, IPrimitivePaneView, IPrimitivePaneRenderer } from 'lightweight-charts';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { PositionDrawing } from '../../../types/drawing';
import type { Contract } from '../../../services/marketDataService';
import { COLOR_BUY, COLOR_SELL, COLOR_BTN_BUY, COLOR_BTN_SELL, COLOR_BG, COLOR_TEXT_BRIGHT, COLOR_TEXT_MEDIUM, COLOR_TEXT_DIM } from '../../../constants/colors';
import { FONT_FAMILY } from '../../../constants/layout';
import { drawHandleDots } from './rendererUtils';
import { hitTestRect } from './hitTesting';
import { leftLogical } from './positionAnchor';
import { positionLabels, positionOutcome, type PositionCandle } from './positionMath';

const ZONE_ALPHA = 0.2;
const DURATION_ALPHA = 0.25;
const FONT_SIZE = 12;
const PILL_H = 22;
const HANDLE_TOL = 7;

interface Rect { x: number; y: number; w: number; h: number }
interface Geometry { x1: number; x2: number; from: number; to: number; entryY: number; targetY: number; stopY: number }

export class PositionPaneView implements IPrimitivePaneView {
  private readonly _drawing: PositionDrawing;
  private readonly _selected: boolean;
  private readonly _series: ISeriesApi<SeriesType, Time>;
  private readonly _chart: IChartApiBase<Time>;
  private readonly _contract: Contract | null;
  private readonly _decimals: number;
  /** The clickable Long / Short word in the entry pill, as last painted. */
  private _sideButton: Rect | null = null;
  private _sideHovered = false;

  constructor(
    drawing: PositionDrawing,
    selected: boolean,
    series: ISeriesApi<SeriesType, Time>,
    chart: IChartApiBase<Time>,
    contract: Contract | null,
    decimals: number,
  ) {
    this._drawing = drawing;
    this._selected = selected;
    this._series = series;
    this._chart = chart;
    this._contract = contract;
    this._decimals = decimals;
  }

  zOrder(): 'top' { return 'top'; }

  /** Highlights the Long / Short button; true when that changed. */
  setSideHovered(hovered: boolean): boolean {
    if (this._sideHovered === hovered) return false;
    this._sideHovered = hovered;
    return true;
  }

  renderer(): IPrimitivePaneRenderer {
    return { draw: (target) => this._draw(target) };
  }

  /** CSS pixel geometry; null while the chart can't place the drawing. */
  private _geometry(): Geometry | null {
    const d = this._drawing;
    const from = leftLogical(this._chart, d);
    if (from === null) return null;
    const to = from + d.widthBars;
    const x1 = this._chart.timeScale().logicalToCoordinate(from as Logical);
    const x2 = this._chart.timeScale().logicalToCoordinate(to as Logical);
    const entryY = this._series.priceToCoordinate(d.entryPrice);
    const targetY = this._series.priceToCoordinate(d.targetPrice);
    const stopY = this._series.priceToCoordinate(d.stopPrice);
    if (x1 === null || x2 === null || entryY === null || targetY === null || stopY === null) return null;
    return { x1, x2, from, to, entryY, targetY, stopY };
  }

  private _draw(target: CanvasRenderingTarget2D): void {
    const g = this._geometry();
    if (!g) return;
    const d = this._drawing;
    const { x1, x2, entryY, targetY, stopY } = g;

    target.useMediaCoordinateSpace(({ context: ctx }) => {
      ctx.save();
      const fill = (color: string, alpha: number, left: number, ya: number, right: number, yb: number) => {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = color;
        ctx.fillRect(left, Math.min(ya, yb), right - left, Math.abs(yb - ya));
        ctx.globalAlpha = 1;
      };
      fill(COLOR_BUY, ZONE_ALPHA, x1, entryY, x2, targetY);
      fill(COLOR_SELL, ZONE_ALPHA, x1, entryY, x2, stopY);

      ctx.strokeStyle = COLOR_TEXT_MEDIUM;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x1, entryY);
      ctx.lineTo(x2, entryY);
      ctx.stroke();

      this._drawDuration(ctx, g, fill);

      // Text only shows on the selected drawing
      const labels = this._selected && this._contract ? positionLabels(d, this._contract, this._decimals) : null;
      this._sideButton = null;
      if (labels) {
        const mid = (x1 + x2) / 2;
        /** Pill centre just outside `y`, away from `other`. */
        const outside = (y: number, other: number) => y + (y < other ? -1 : 1) * (PILL_H / 2 + 3);
        drawPill(ctx, mid, outside(targetY, entryY), labels.target, COLOR_BTN_BUY);
        drawPill(ctx, mid, outside(stopY, entryY), labels.stop, COLOR_BTN_SELL);
        // The entry pill sits on the profit side of the entry line
        const entryPillY = entryY + (targetY < entryY ? -1 : 1) * (PILL_H / 2 + 3);
        const long = d.side === 'long';
        this._sideButton = drawPill(ctx, mid, entryPillY, labels.entry, COLOR_BG, COLOR_TEXT_DIM, {
          word: long ? 'Long' : 'Short',
          background: this._sideHovered ? (long ? COLOR_BUY : COLOR_SELL) : (long ? COLOR_BTN_BUY : COLOR_BTN_SELL),
          outline: this._sideHovered ? COLOR_TEXT_BRIGHT : undefined,
        });
      }

      if (this._selected) drawHandleDots(ctx, [[x1, targetY], [x1, entryY], [x1, stopY], [x2, entryY]]);
      ctx.restore();
    });
  }

  /** Stronger fill from the fill candle until the stop / target is hit (or the latest candle). */
  private _drawDuration(
    ctx: CanvasRenderingContext2D,
    g: Geometry,
    fill: (color: string, alpha: number, left: number, ya: number, right: number, yb: number) => void,
  ): void {
    const candleAt = (i: number) => {
      const bar = this._series.dataByIndex(i) as unknown as Partial<PositionCandle> | null;
      return bar && bar.high !== undefined ? (bar as PositionCandle) : null;
    };
    const outcome = positionOutcome(candleAt, g.from, g.to, this._drawing);
    if (!outcome || outcome.endIndex === outcome.fillIndex) return;

    const ts = this._chart.timeScale();
    const startX = ts.logicalToCoordinate(outcome.fillIndex as Logical);
    const endX = ts.logicalToCoordinate(outcome.endIndex as Logical);
    const exitY = this._series.priceToCoordinate(outcome.exitPrice);
    if (startX === null || endX === null || exitY === null) return;

    const winning = (outcome.exitPrice - this._drawing.entryPrice) * (this._drawing.side === 'long' ? 1 : -1) >= 0;
    const color = winning ? COLOR_BUY : COLOR_SELL;
    fill(color, DURATION_ALPHA, startX, g.entryY, endX, exitY);

    ctx.strokeStyle = color;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(startX, g.entryY);
    ctx.lineTo(endX, exitY);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  hitTest(x: number, y: number): boolean {
    const g = this._geometry();
    if (!g) return false;
    // The pill can stick out of a flat box; clicking it must not count as clicking away
    if (this._onSideButton(x, y)) return true;
    return hitTestRect(x, y, g.x1, Math.min(g.targetY, g.stopY), g.x2, Math.max(g.targetY, g.stopY), 2);
  }

  hitTestHandle(x: number, y: number): string | null {
    if (!this._selected) return null;
    const g = this._geometry();
    if (!g) return null;
    const near = (hx: number, hy: number) => Math.abs(x - hx) <= HANDLE_TOL && Math.abs(y - hy) <= HANDLE_TOL;
    if (near(g.x1, g.targetY)) return 'target';
    if (near(g.x1, g.stopY)) return 'stop';
    if (near(g.x1, g.entryY)) return 'entry';
    if (near(g.x2, g.entryY)) return 'width';
    if (this._onSideButton(x, y)) return 'side';
    return null;
  }

  private _onSideButton(x: number, y: number): boolean {
    const r = this._selected ? this._sideButton : null;
    return !!r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  }

  getBoundingBox(): { x1: number; y1: number; x2: number; y2: number } | null {
    const g = this._geometry();
    if (!g) return null;
    return { x1: g.x1, y1: Math.min(g.targetY, g.stopY), x2: g.x2, y2: Math.max(g.targetY, g.stopY) };
  }

  get drawingId(): string { return this._drawing.id; }
}

/** Paints a label pill. With `button`, its leading word is filled as a button and its area returned. */
function drawPill(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, text: string, background: string, border?: string,
  button?: { word: string; background: string; outline?: string },
): Rect | null {
  ctx.font = `${FONT_SIZE}px ${FONT_FAMILY}`;
  // Double spaces separate the parts of a label; canvas keeps them
  const width = ctx.measureText(text).width + 18;
  const left = cx - width / 2;
  const top = cy - PILL_H / 2;
  ctx.beginPath();
  ctx.roundRect(left, top, width, PILL_H, 4);
  ctx.fillStyle = background;
  ctx.fill();
  if (border) {
    ctx.strokeStyle = border;
    ctx.stroke();
  }
  let area: Rect | null = null;
  if (button) {
    area = { x: left, y: top, w: ctx.measureText(button.word).width + 14, h: PILL_H };
    ctx.beginPath();
    ctx.roundRect(area.x, area.y, area.w, area.h, [4, 0, 0, 4]);
    ctx.fillStyle = button.background;
    ctx.fill();
    if (button.outline) {
      ctx.strokeStyle = button.outline;
      ctx.stroke();
    }
  }
  ctx.fillStyle = COLOR_TEXT_BRIGHT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy);
  return area;
}
