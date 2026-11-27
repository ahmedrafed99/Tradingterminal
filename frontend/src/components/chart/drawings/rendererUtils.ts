import type { IPrimitivePaneView, IPrimitivePaneRenderer } from 'lightweight-charts';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { LineStyle } from '../../../types/drawing';
import { COLOR_LABEL_TEXT, COLOR_HANDLE_STROKE } from '../../../constants/colors';

/**
 * Generic top-layer pane view for transient creation previews.
 * Each drawing module exports a factory that wraps its draw function in one of these.
 */
export class PreviewPaneView implements IPrimitivePaneView {
  private readonly _renderer: IPrimitivePaneRenderer;
  constructor(draw: (target: CanvasRenderingTarget2D) => void) {
    this._renderer = { draw };
  }
  zOrder(): 'top' { return 'top'; }
  renderer(): IPrimitivePaneRenderer { return this._renderer; }
}

/** Draws white-filled circular handles (media coordinates by default). */
export function drawHandleDots(
  ctx: CanvasRenderingContext2D,
  points: Iterable<readonly [number, number]>,
  radius = 5,
  lineWidth = 1.5,
): void {
  ctx.fillStyle = COLOR_LABEL_TEXT;
  ctx.strokeStyle = COLOR_HANDLE_STROKE;
  ctx.lineWidth = lineWidth;
  for (const [hx, hy] of points) {
    ctx.beginPath();
    ctx.arc(hx, hy, radius, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
  }
}

/**
 * Applies the correct lineDash pattern to ctx based on lineStyle and strokeWidth.
 * Call before ctx.stroke(). After stroke, call ctx.setLineDash([]) to reset.
 * pixelRatio should be the relevant DPR for the stroke direction.
 */
export function applyLineDash(
  ctx: CanvasRenderingContext2D,
  lineStyle: LineStyle | undefined,
  strokeWidth: number,
  pixelRatio: number,
): void {
  if (!lineStyle || lineStyle === 'solid') {
    ctx.setLineDash([]);
    return;
  }
  const sw = strokeWidth;
  if (lineStyle === 'dashed') {
    ctx.setLineDash([sw * 6 * pixelRatio, sw * 5 * pixelRatio]);
    ctx.lineCap = 'butt';
  } else {
    // dotted
    ctx.setLineDash([sw * 1.2 * pixelRatio, sw * 2.5 * pixelRatio]);
    ctx.lineCap = 'round';
  }
}
