/** Mouse handling of the long / short position drawing: placing, moving and resizing. */
import { useStore } from '../../../store/useStore';
import type { PositionDrawing, PositionSide } from '../../../types/drawing';
import { DEFAULT_POSITION_COLOR } from '../../../types/drawing';
import { roundToTick } from '../../../utils/instrument';
import { maybeSnap } from '../drawings/magnetSnap';
import { anchorAtLogical, leftLogical } from '../drawings/positionAnchor';
import { flipPosition, movePositionLevel, type PositionLevelHandle } from '../drawings/positionMath';
import { getMousePos, resetChartInteraction, type DrawingContext } from './drawingInteraction';

/** Size of a freshly placed box, in screen pixels. */
const NEW_STOP_PX = 50;
const NEW_WIDTH_PX = 220;
const NEW_REWARD_RATIO = 2;
const MIN_WIDTH_BARS = 3;

/** 'side' is a click on the Long / Short word, not a drag. */
export type PositionDragHandle = PositionLevelHandle | 'width' | 'move' | 'side';

export type PositionGeometry = Pick<PositionDrawing, 'anchorTime' | 'barOffset' | 'widthBars' | 'entryPrice' | 'targetPrice' | 'stopPrice'>;

const geometryOf = (d: PositionDrawing): PositionGeometry => ({
  anchorTime: d.anchorTime, barOffset: d.barOffset, widthBars: d.widthBars,
  entryPrice: d.entryPrice, targetPrice: d.targetPrice, stopPrice: d.stopPrice,
});

export const positionSideOfTool = (tool: string): PositionSide | null => (tool === 'long' || tool === 'short' ? tool : null);

/** One click with the Long / Short tool places a ready-made box with its entry at the click. */
export function placePosition(ctx: DrawingContext, side: PositionSide, point: { x: number; y: number }): void {
  const { chart, series, contract, scope } = ctx;
  if (!contract || !scope) return;
  const price = series.coordinateToPrice(point.y);
  const below = series.coordinateToPrice(point.y + NEW_STOP_PX);
  const logical = chart.timeScale().coordinateToLogical(point.x);
  if (price === null || below === null || logical === null) return;
  const anchor = anchorAtLogical(chart, series, logical);
  if (!anchor) return;

  const tick = contract.tickSize;
  const entryPrice = roundToTick(price, tick);
  const distance = Math.max(tick, roundToTick(Math.abs(price - below), tick));
  const dir = side === 'long' ? 1 : -1;
  const barSpacing = (chart.timeScale().options() as { barSpacing: number }).barSpacing;
  const { addDrawing, setActiveTool, setSelectedDrawingIds } = useStore.getState();
  const id = crypto.randomUUID();
  addDrawing({
    id,
    type: 'position',
    side,
    ...anchor,
    widthBars: Math.max(MIN_WIDTH_BARS, Math.round(NEW_WIDTH_PX / barSpacing)),
    entryPrice,
    targetPrice: roundToTick(entryPrice + dir * distance * NEW_REWARD_RATIO, tick),
    stopPrice: roundToTick(entryPrice - dir * distance, tick),
    color: DEFAULT_POSITION_COLOR,
    strokeWidth: 1,
    lineStyle: 'solid',
    text: null,
    ...scope,
  });
  setActiveTool('select');
  setSelectedDrawingIds([id]);
}

/** Mousedown on a position: resize by a handle, or move the whole box. */
export function onPositionMouseDown(e: MouseEvent, ctx: DrawingContext): void {
  const { state, chart, series, container, primitive } = ctx;
  if (e.button !== 0 || e.ctrlKey || state.ctrlDragSelect || state.ovalResize || state.arrowPathNodeDrag) return;
  const st = useStore.getState();
  if (st.activeTool !== 'select') return;

  const { x, y } = getMousePos(e, container);
  const selectedId = st.selectedDrawingIds.length === 1 ? st.selectedDrawingIds[0] : null;
  const handleHit = selectedId ? primitive.getHandleAt(x, y) : null;
  const bodyHit = handleHit ? null : primitive.hitTest(x, y);
  const id = handleHit?.drawingId ?? bodyHit?.externalId;
  const drawing = st.drawings.find((d) => d.id === id);
  if (!drawing || drawing.type !== 'position') return;

  const logical = chart.timeScale().coordinateToLogical(x);
  const price = series.coordinateToPrice(y);
  if (logical === null || price === null) return;

  state.positionDrag = {
    drawingId: drawing.id,
    handle: (handleHit?.handle as PositionDragHandle | undefined) ?? 'move',
    startX: x, startY: y, startLogical: logical, startPrice: price,
    orig: geometryOf(drawing),
    moved: false,
  };
  st.setSelectedDrawingIds([drawing.id]);
  state.drawingJustSelected = true;
  container.style.cursor = state.positionDrag.handle === 'side' ? 'pointer' : 'grabbing';
  chart.applyOptions({ handleScroll: false, handleScale: false });
  e.preventDefault();
  // Keep the generic drag handlers off this press
  e.stopImmediatePropagation();
}

export function onPositionMouseMove(e: MouseEvent, ctx: DrawingContext): void {
  const { state, chart, series, container, contract, refs } = ctx;
  const drag = state.positionDrag;
  if (!drag || !contract) return;
  const { x, y } = getMousePos(e, container);
  if (!drag.moved && Math.abs(x - drag.startX) < 3 && Math.abs(y - drag.startY) < 3) return;
  drag.moved = true;
  // Dragging off the button just abandons the click
  if (drag.handle === 'side') return;
  state.drawingDragOccurred = true;
  container.style.cursor = 'grabbing';

  const drawing = useStore.getState().drawings.find((d) => d.id === drag.drawingId);
  const logical = chart.timeScale().coordinateToLogical(x);
  const rawPrice = series.coordinateToPrice(y);
  if (!drawing || drawing.type !== 'position' || logical === null || rawPrice === null) return;
  const price = maybeSnap(e, rawPrice, x, chart, refs.bars.current);
  const { orig } = drag;
  const tick = contract.tickSize;
  const origLeft = leftLogical(chart, orig);
  if (origLeft === null) return;

  let patch: Partial<PositionGeometry>;
  if (drag.handle === 'move') {
    const shift = roundToTick(price - drag.startPrice, tick);
    patch = {
      ...anchorAtLogical(chart, series, origLeft + Math.round(logical - drag.startLogical)),
      entryPrice: roundToTick(orig.entryPrice + shift, tick),
      targetPrice: roundToTick(orig.targetPrice + shift, tick),
      stopPrice: roundToTick(orig.stopPrice + shift, tick),
    };
  } else if (drag.handle === 'width') {
    patch = { widthBars: Math.max(MIN_WIDTH_BARS, Math.round(logical) - origLeft) };
  } else {
    patch = movePositionLevel({ side: drawing.side, ...orig }, drag.handle, price, tick);
  }
  useStore.getState().updateDrawing(drag.drawingId, patch, true);
  e.stopPropagation();
  e.preventDefault();
}

export function onPositionMouseUp(ctx: DrawingContext): void {
  const { state, refs, contract, primitive } = ctx;
  const drag = state.positionDrag;
  if (!drag) return;
  if (drag.handle === 'side') {
    // Flip after this click is over, so the chart still sees the box that was clicked
    if (!drag.moved && contract) setTimeout(() => {
      flipSide(drag.drawingId, contract.tickSize);
      // The button jumps to the other side of the entry, away from the mouse
      primitive.setHoveredSideButton(null);
      ctx.container.style.cursor = 'pointer';
    });
  } else if (drag.moved) {
    useStore.getState().pushDrawingUndo({ type: 'update', drawingId: drag.drawingId, previous: drag.orig });
  }
  state.positionDrag = null;
  state.drawingDragOccurred = false;
  state.drawingJustSelected = false;
  refs.crosshairLabel.current?.suppress(false);
  resetChartInteraction(ctx);
}

function flipSide(id: string, tickSize: number): void {
  const { drawings, updateDrawing } = useStore.getState();
  const drawing = drawings.find((d) => d.id === id);
  if (drawing?.type === 'position') updateDrawing(id, flipPosition(drawing, tickSize));
}

/** Escape during a drag: put the drawing back. */
export function cancelPositionDrag(ctx: DrawingContext): void {
  const drag = ctx.state.positionDrag;
  if (!drag) return;
  useStore.getState().updateDrawing(drag.drawingId, drag.orig, true);
  ctx.state.positionDrag = null;
  ctx.state.drawingDragOccurred = false;
  resetChartInteraction(ctx);
}
