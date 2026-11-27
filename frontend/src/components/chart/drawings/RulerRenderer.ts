import type { IChartApiBase, ISeriesApi, SeriesType, Time } from 'lightweight-charts';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { IPrimitivePaneView, IPrimitivePaneRenderer } from 'lightweight-charts';
import type { RulerDrawing, RulerMetrics } from '../../../types/drawing';
import { COLOR_BTN_SELL } from '../../../constants/colors';
import { FONT_FAMILY } from '../../../constants/layout';
import { hitTestRect } from './hitTesting';
import { formatVolume } from './rulerMetrics';
import { PreviewPaneView, drawHandleDots } from './rendererUtils';

const RULER_NEGATIVE_RECT = '#d32f2f';
const RULER_PREVIEW_COLOR = '#2962ff';
const RULER_PREVIEW_NEGATIVE_LABEL = '#8b2232';

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const red = parseInt(hex.slice(1, 3), 16);
  const green = parseInt(hex.slice(3, 5), 16);
  const blue = parseInt(hex.slice(5, 7), 16);
  return { r: red, g: green, b: blue };
}

interface RulerBoxStyle {
  rectColor: string;
  labelColor: string;
  isNegative: boolean;
  metrics: RulerMetrics | null;
  decimals: number;
  selected: boolean;
  hpr: number;
  vpr: number;
}

/**
 * Draws a ruler (shaded box, direction arrows, optional corner handles, metrics label)
 * in bitmap coordinates. Shared by the finished ruler and its creation preview.
 */
function drawRulerBox(
  ctx: CanvasRenderingContext2D,
  x1: number, y1: number, x2: number, y2: number,
  style: RulerBoxStyle,
): void {
  const { rectColor, labelColor, isNegative, metrics, decimals, selected, hpr, vpr } = style;
  const left = Math.min(x1, x2);
  const top = Math.min(y1, y2);
  const width = Math.abs(x2 - x1);
  const height = Math.abs(y2 - y1);

  if (width < 1 && height < 1) return;

  const { r: rr, g: rg, b: rb } = hexToRgb(rectColor);
  const { r: lr, g: lg, b: lb } = hexToRgb(labelColor);

  // Semi-transparent filled rectangle (no border)
  ctx.fillStyle = `rgba(${rr}, ${rg}, ${rb}, 0.25)`;
  ctx.fillRect(left, top, width, height);

  // Crossing single-direction arrows inside rectangle (touching edges)
  const arrowColor = `rgba(${rr}, ${rg}, ${rb}, 0.5)`;
  const headSize = Math.round(5 * vpr);
  const cx = left + width / 2;
  const cy = top + height / 2;

  ctx.strokeStyle = arrowColor;
  ctx.fillStyle = arrowColor;
  ctx.lineWidth = Math.round(1.5 * vpr);

  // Vertical arrow: up for positive, down for negative
  if (height > headSize * 3) {
    ctx.beginPath();
    ctx.moveTo(cx, top);
    ctx.lineTo(cx, top + height);
    ctx.stroke();
    const tipY = isNegative ? top + height : top;
    const baseY = isNegative ? tipY - headSize : tipY + headSize;
    ctx.beginPath();
    ctx.moveTo(cx, tipY);
    ctx.lineTo(cx - headSize, baseY);
    ctx.lineTo(cx + headSize, baseY);
    ctx.closePath();
    ctx.fill();
  }

  // Horizontal arrow: always left to right (time direction)
  if (width > headSize * 3) {
    ctx.beginPath();
    ctx.moveTo(left, cy);
    ctx.lineTo(left + width, cy);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(left + width, cy);
    ctx.lineTo(left + width - headSize, cy - headSize);
    ctx.lineTo(left + width - headSize, cy + headSize);
    ctx.closePath();
    ctx.fill();
  }

  if (selected) {
    drawHandleDots(
      ctx,
      [[left, top], [left + width, top], [left, top + height], [left + width, top + height]],
      Math.round(5 * vpr),
      Math.round(1.5 * vpr),
    );
  }

  if (!metrics) return;

  // Label box above top edge
  const priceStr = metrics.priceChange >= 0
    ? `+${metrics.priceChange.toFixed(decimals)}`
    : metrics.priceChange.toFixed(decimals);
  const pctStr = metrics.pctChange >= 0
    ? `(+${metrics.pctChange.toFixed(2)}%)`
    : `(${metrics.pctChange.toFixed(2)}%)`;
  const line1 = `${priceStr} ${pctStr}`;
  const line2 = `${metrics.barCount} bars, ${metrics.timeSpan}`;
  const line3 = `Vol ${formatVolume(metrics.volumeSum)}`;

  const fontSize = Math.round(12 * vpr);
  const lineHeight = Math.round(fontSize * 1.35);
  const padH = Math.round(8 * hpr);
  const padV = Math.round(5 * vpr);

  const boldFont = `bold ${fontSize}px ${FONT_FAMILY}`;
  const normalFont = `${fontSize}px ${FONT_FAMILY}`;
  ctx.font = boldFont;
  const w1 = ctx.measureText(line1).width;
  ctx.font = normalFont;
  const w2 = ctx.measureText(line2).width;
  const w3 = ctx.measureText(line3).width;
  const maxTextW = Math.max(w1, w2, w3);

  const boxW = maxTextW + padH * 2;
  const boxH = lineHeight * 3 + padV * 2;
  const boxX = left + width / 2 - boxW / 2;

  // Position above top edge, or below bottom edge if not enough room
  const gap = Math.round(6 * vpr);
  let boxY = top - boxH - gap;
  if (boxY < 0) boxY = top + height + gap;

  // Background with rounded corners
  const radius = Math.round(4 * vpr);
  ctx.fillStyle = `rgba(${lr}, ${lg}, ${lb}, 0.85)`;
  ctx.beginPath();
  ctx.moveTo(boxX + radius, boxY);
  ctx.lineTo(boxX + boxW - radius, boxY);
  ctx.quadraticCurveTo(boxX + boxW, boxY, boxX + boxW, boxY + radius);
  ctx.lineTo(boxX + boxW, boxY + boxH - radius);
  ctx.quadraticCurveTo(boxX + boxW, boxY + boxH, boxX + boxW - radius, boxY + boxH);
  ctx.lineTo(boxX + radius, boxY + boxH);
  ctx.quadraticCurveTo(boxX, boxY + boxH, boxX, boxY + boxH - radius);
  ctx.lineTo(boxX, boxY + radius);
  ctx.quadraticCurveTo(boxX, boxY, boxX + radius, boxY);
  ctx.closePath();
  ctx.fill();

  // Text lines (white): price change bold, then bars/time span, then volume
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const textX = boxX + boxW / 2;
  const textStartY = boxY + padV;
  ctx.font = boldFont;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(line1, textX, textStartY);
  ctx.font = normalFont;
  ctx.fillText(line2, textX, textStartY + lineHeight);
  ctx.fillText(line3, textX, textStartY + lineHeight * 2);
}

class RulerRendererImpl implements IPrimitivePaneRenderer {
  private _drawing: RulerDrawing;
  private _selected: boolean;
  private _series: ISeriesApi<SeriesType>;
  private _chart: IChartApiBase<Time>;
  private _decimals: number;

  constructor(
    drawing: RulerDrawing,
    selected: boolean,
    series: ISeriesApi<SeriesType>,
    chart: IChartApiBase<Time>,
    decimals: number,
  ) {
    this._drawing = drawing;
    this._selected = selected;
    this._series = series;
    this._chart = chart;
    this._decimals = decimals;
  }

  draw(target: CanvasRenderingTarget2D): void {
    target.useBitmapCoordinateSpace(({ context: ctx, verticalPixelRatio: vpr, horizontalPixelRatio: hpr }) => {
      const cssX1 = this._chart.timeScale().timeToCoordinate(this._drawing.p1.time as unknown as Time);
      const cssY1 = this._series.priceToCoordinate(this._drawing.p1.price);
      const cssX2 = this._chart.timeScale().timeToCoordinate(this._drawing.p2.time as unknown as Time);
      const cssY2 = this._series.priceToCoordinate(this._drawing.p2.price);

      if (cssX1 === null || cssY1 === null || cssX2 === null || cssY2 === null) return;

      const isNegative = this._drawing.metrics.priceChange < 0;
      drawRulerBox(ctx, cssX1 * hpr, cssY1 * vpr, cssX2 * hpr, cssY2 * vpr, {
        rectColor: isNegative ? RULER_NEGATIVE_RECT : this._drawing.color,
        labelColor: isNegative ? COLOR_BTN_SELL : this._drawing.color,
        isNegative,
        metrics: this._drawing.metrics,
        decimals: this._decimals,
        selected: this._selected,
        hpr, vpr,
      });
    });
  }
}

/** Live ruler preview during drag creation (CSS pixel coords). */
export function rulerPreview(
  x1: number, y1: number, x2: number, y2: number,
  metrics: RulerMetrics | null = null, decimals = 2,
): PreviewPaneView {
  return new PreviewPaneView((target) => {
    target.useBitmapCoordinateSpace(({ context: ctx, verticalPixelRatio: vpr, horizontalPixelRatio: hpr }) => {
      const isNegative = metrics ? metrics.priceChange < 0 : false;
      drawRulerBox(ctx, x1 * hpr, y1 * vpr, x2 * hpr, y2 * vpr, {
        rectColor: isNegative ? RULER_NEGATIVE_RECT : RULER_PREVIEW_COLOR,
        labelColor: isNegative ? RULER_PREVIEW_NEGATIVE_LABEL : RULER_PREVIEW_COLOR,
        isNegative,
        metrics,
        decimals,
        selected: false,
        hpr, vpr,
      });
    });
  });
}

export class RulerPaneView implements IPrimitivePaneView {
  private _drawing: RulerDrawing;
  private _selected: boolean;
  private _series: ISeriesApi<SeriesType>;
  private _chart: IChartApiBase<Time>;
  private _decimals: number;

  constructor(
    drawing: RulerDrawing,
    selected: boolean,
    series: ISeriesApi<SeriesType>,
    chart: IChartApiBase<Time>,
    decimals: number,
  ) {
    this._drawing = drawing;
    this._selected = selected;
    this._series = series;
    this._chart = chart;
    this._decimals = decimals;
  }

  zOrder(): 'normal' {
    return 'normal';
  }

  renderer(): IPrimitivePaneRenderer | null {
    return new RulerRendererImpl(this._drawing, this._selected, this._series, this._chart, this._decimals);
  }

  hitTest(mouseX: number, mouseY: number): boolean {
    const x1 = this._chart.timeScale().timeToCoordinate(this._drawing.p1.time as unknown as Time);
    const y1 = this._series.priceToCoordinate(this._drawing.p1.price);
    const x2 = this._chart.timeScale().timeToCoordinate(this._drawing.p2.time as unknown as Time);
    const y2 = this._series.priceToCoordinate(this._drawing.p2.price);

    if (x1 === null || y1 === null || x2 === null || y2 === null) return false;

    return hitTestRect(mouseX, mouseY, x1, y1, x2, y2);
  }

  hitTestHandle(mx: number, my: number): string | null {
    if (!this._selected) return null;

    const x1 = this._chart.timeScale().timeToCoordinate(this._drawing.p1.time as unknown as Time);
    const y1 = this._series.priceToCoordinate(this._drawing.p1.price);
    const x2 = this._chart.timeScale().timeToCoordinate(this._drawing.p2.time as unknown as Time);
    const y2 = this._series.priceToCoordinate(this._drawing.p2.price);
    if (x1 === null || y1 === null || x2 === null || y2 === null) return null;

    const tol = 6;
    const handles: [number, number, string][] = [
      [x1, y1, 'nw'],
      [x2, y1, 'ne'],
      [x1, y2, 'sw'],
      [x2, y2, 'se'],
    ];

    for (const [hx, hy, id] of handles) {
      if (Math.abs(mx - hx) <= tol && Math.abs(my - hy) <= tol) return id;
    }
    return null;
  }

  getBoundingBox(): { x1: number; y1: number; x2: number; y2: number } | null {
    const x1 = this._chart.timeScale().timeToCoordinate(this._drawing.p1.time as unknown as Time);
    const y1 = this._series.priceToCoordinate(this._drawing.p1.price);
    const x2 = this._chart.timeScale().timeToCoordinate(this._drawing.p2.time as unknown as Time);
    const y2 = this._series.priceToCoordinate(this._drawing.p2.price);
    if (x1 === null || y1 === null || x2 === null || y2 === null) return null;
    return { x1: Math.min(x1, x2), y1: Math.min(y1, y2), x2: Math.max(x1, x2), y2: Math.max(y1, y2) };
  }

  get drawingData(): { p1: { time: number; price: number }; p2: { time: number; price: number } } {
    return { p1: this._drawing.p1, p2: this._drawing.p2 };
  }

  get drawingId(): string {
    return this._drawing.id;
  }
}
