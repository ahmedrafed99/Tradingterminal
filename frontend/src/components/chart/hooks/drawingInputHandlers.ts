import { useStore } from '../../../store/useStore';
import { DEFAULT_ARROWPATH_COLOR } from '../../../types/drawing';
import type { FRVPDrawing } from '../../../types/drawing';
import { matchesShortcut, getEffectiveShortcuts } from '../../../constants/shortcuts';
import type { DrawingContext } from './drawingInteraction';
import { CROSSHAIR_CURSOR, getMousePos, resetChartInteraction } from './drawingInteraction';
import { CLOSE_BG, CLOSE_BG_HOVER } from './labelUtils';
import { cancelPositionDrag } from './positionHandlers';

// ─── Close-cell hover tracking ───
let _hoveredCloseCell: HTMLElement | null = null;

// ─── Throttle for hover hit testing ───
let _hoverRafPending = false;

function clearCloseHover(): void {
  if (_hoveredCloseCell) {
    _hoveredCloseCell.style.background = CLOSE_BG;
    _hoveredCloseCell = null;
  }
}

// ─── Resize handle cursor ───
const HANDLE_CURSOR_MAP: Record<string, string> = {
  side: 'pointer',
  nw: 'nw-resize', ne: 'ne-resize', sw: 'sw-resize', se: 'se-resize',
  n: 'n-resize', s: 's-resize', w: 'w-resize', e: 'e-resize',
  target: 'ns-resize', entry: 'ns-resize', stop: 'ns-resize', width: 'ew-resize',
};

function getHandleCursor(handle: string): string {
  return HANDLE_CURSOR_MAP[handle] ?? 'grab';
}

// ═══════════════════════════════════════════════════════════════════
// Context menu (right-click cancel / finalize arrow path)
// ═══════════════════════════════════════════════════════════════════

export function onContextMenu(e: MouseEvent, ctx: DrawingContext): void {
  e.preventDefault();
  const { state, series, container, primitive, contract } = ctx;
  const { activeTool, setActiveTool } = useStore.getState();

  // Arrow path in progress: finalize it
  if (state.arrowPathCreation) {
    e.stopImmediatePropagation();
    const { x, y: rawY } = getMousePos(e, container);
    // Ctrl = snap to horizontal (lock Y to last placed node)
    const y = e.ctrlKey
      ? state.arrowPathCreation.cssPoints[state.arrowPathCreation.cssPoints.length - 1].y
      : rawY;
    const price = series.coordinateToPrice(y);
    if (price !== null) {
      const barOffset = (x - state.arrowPathCreation.anchorPixelX) / state.arrowPathCreation.barSpacing;
      const last = state.arrowPathCreation.points[state.arrowPathCreation.points.length - 1];
      const dbo = Math.abs(barOffset - last.barOffset);
      const dp = Math.abs((price as number) - last.price);
      if (dbo > 0.01 || dp > 0.0001) {
        state.arrowPathCreation.points.push({ barOffset, price: price as number });
      }
    }

    const { addDrawing, setSelectedDrawingIds, drawingDefaults: ctxDef } = useStore.getState();
    const apDef = ctxDef['arrowpath'];
    let createdId: string | null = null;
    if (state.arrowPathCreation.points.length >= 2 && contract) {
      createdId = crypto.randomUUID();
      addDrawing({
        id: createdId,
        type: 'arrowpath',
        anchorTime: state.arrowPathCreation.anchorTime,
        points: [...state.arrowPathCreation.points],
        color: apDef?.color ?? DEFAULT_ARROWPATH_COLOR,
        strokeWidth: apDef?.strokeWidth ?? 2,
        lineStyle: apDef?.lineStyle ?? 'solid',
        text: null,
        ...ctx.scope!,
      });
    }
    state.arrowPathCreation = null;
    primitive.clearPreview('arrowpath');
    resetChartInteraction(ctx);
    setActiveTool('select');
    if (createdId) setSelectedDrawingIds([createdId]);
    return;
  }

  // Ruler displayed: dismiss on right-click
  if (state.rulerDisplayActive) {
    e.stopImmediatePropagation();
    state.rulerDisplayActive = false;
    primitive.clearPreview('ruler');
    return;
  }

  // Oval drag in progress: cancel
  if (state.ovalDrag) {
    e.stopImmediatePropagation();
    state.ovalDrag = null;
    primitive.clearPreview('oval');
    resetChartInteraction(ctx);
    setActiveTool('select');
    return;
  }

  // Rect in progress: cancel
  if (state.rectCreation) {
    e.stopImmediatePropagation();
    state.rectCreation = null;
    primitive.clearPreview('rect');
    resetChartInteraction(ctx);
    setActiveTool('select');
    return;
  }

  // Fib in progress: cancel
  if (state.fibCreation) {
    e.stopImmediatePropagation();
    state.fibCreation = null;
    primitive.clearPreview('fib');
    resetChartInteraction(ctx);
    setActiveTool('select');
    return;
  }

  // Free draw in progress: cancel
  if (state.freeDrawCreation) {
    e.stopImmediatePropagation();
    state.freeDrawCreation = null;
    primitive.clearPreview('freedraw');
    resetChartInteraction(ctx);
    setActiveTool('select');
    return;
  }

  // Ruler in progress: cancel
  if (state.rulerCreation) {
    e.stopImmediatePropagation();
    state.rulerCreation = null;
    primitive.clearPreview('ruler');
    resetChartInteraction(ctx);
    setActiveTool('select');
    return;
  }

  // FRVP in progress: cancel
  if (state.frvpCreation) {
    e.stopImmediatePropagation();
    const frvpMode = state.frvpCreation.mode;
    state.frvpCreation = null;
    if (frvpMode === 'range') {
      primitive.clearPreview('frvpRange');
    } else {
      primitive.clearPreview('frvp');
    }
    resetChartInteraction(ctx);
    setActiveTool('select');
    return;
  }

  // Drawing selected: deselect and suppress candle context menu
  const { selectedDrawingIds, setSelectedDrawingIds } = useStore.getState();
  if (selectedDrawingIds.length > 0) {
    e.stopImmediatePropagation();
    setSelectedDrawingIds([]);
    return;
  }

  // Any other drawing tool active: cancel to select and suppress chart menu
  if (activeTool !== 'select') {
    e.stopImmediatePropagation();
    setActiveTool('select');
  }
}

// ═══════════════════════════════════════════════════════════════════
// Double-click (finalize arrow path)
// ═══════════════════════════════════════════════════════════════════

export function onDblClick(e: MouseEvent, ctx: DrawingContext): void {
  const { state, chart, primitive, contract } = ctx;

  if (!state.arrowPathCreation) {
    const { activeTool, selectedDrawingIds, drawings, setPendingDrawingSettingsOpen } = useStore.getState();
    if (activeTool === 'select' && selectedDrawingIds.length === 1) {
      const sel = drawings.find((d) => d.id === selectedDrawingIds[0]);
      // Quick repeat clicks on the Long / Short button must not open settings
      const { x, y } = getMousePos(e, ctx.container);
      if (primitive.getHandleAt(x, y)?.handle === 'side') {
        e.stopPropagation();
        return;
      }
      if (sel?.type === 'frvp' || sel?.type === 'fib' || sel?.type === 'rect' || sel?.type === 'position') {
        e.stopPropagation();
        setPendingDrawingSettingsOpen(true);
      }
    }
    return;
  }
  e.stopPropagation();
  e.preventDefault();

  // Remove the point added by the second click of the double-click if it's within 10px
  // of the previous point (covers normal mouse shake between the two clicks).
  const pts = state.arrowPathCreation.points;
  const cssPts = state.arrowPathCreation.cssPoints;
  if (cssPts.length >= 2) {
    const lastCss = cssPts[cssPts.length - 1];
    const prevCss = cssPts[cssPts.length - 2];
    const dx = lastCss.x - prevCss.x;
    const dy = lastCss.y - prevCss.y;
    if (dx * dx + dy * dy < 100) { // within ~10px
      pts.pop();
      cssPts.pop();
    }
  }

  const { addDrawing, setActiveTool, setSelectedDrawingIds, drawingDefaults: dblDef } = useStore.getState();
  const dblApDef = dblDef['arrowpath'];
  let createdId: string | null = null;
  if (state.arrowPathCreation.points.length >= 2 && contract) {
    createdId = crypto.randomUUID();
    addDrawing({
      id: createdId,
      type: 'arrowpath',
      anchorTime: state.arrowPathCreation.anchorTime,
      points: [...state.arrowPathCreation.points],
      color: dblApDef?.color ?? DEFAULT_ARROWPATH_COLOR,
      strokeWidth: dblApDef?.strokeWidth ?? 2,
      lineStyle: dblApDef?.lineStyle ?? 'solid',
      text: null,
      ...ctx.scope!,
    });
  }
  state.arrowPathCreation = null;
  primitive.clearPreview('arrowpath');
  chart.applyOptions({ handleScroll: true, handleScale: true });
  setActiveTool('select');
  if (createdId) setSelectedDrawingIds([createdId]);
}

// ═══════════════════════════════════════════════════════════════════
// Keyboard handler (Escape / Delete / Ctrl+Z)
// ═══════════════════════════════════════════════════════════════════

export function onKeyDown(e: KeyboardEvent, ctx: DrawingContext): void {
  const { state, chart, primitive } = ctx;
  const shortcuts = getEffectiveShortcuts(useStore.getState().customShortcuts);

  if (matchesShortcut(e, shortcuts['drawing.cancel'])) {
    if (state.ctrlDragSelect) {
      state.ctrlDragSelect = null;
      primitive.clearPreview('selection');
      resetChartInteraction(ctx);
      return;
    }
    if (state.positionDrag) {
      cancelPositionDrag(ctx);
      return;
    }
    if (state.rectCreation) {
      state.rectCreation = null;
      primitive.clearPreview('rect');
      resetChartInteraction(ctx);
      useStore.getState().setActiveTool('select');
      return;
    }
    if (state.fibCreation) {
      state.fibCreation = null;
      primitive.clearPreview('fib');
      resetChartInteraction(ctx);
      useStore.getState().setActiveTool('select');
      return;
    }
    if (state.rulerCreation) {
      state.rulerCreation = null;
      primitive.clearPreview('ruler');
      resetChartInteraction(ctx);
      useStore.getState().setActiveTool('select');
      return;
    }
    if (state.rulerDisplayActive) {
      state.rulerDisplayActive = false;
      primitive.clearPreview('ruler');
      return;
    }
    if (state.freeDrawCreation) {
      state.freeDrawCreation = null;
      primitive.clearPreview('freedraw');
      resetChartInteraction(ctx);
      useStore.getState().setActiveTool('select');
      return;
    }
    if (state.arrowPathCreation) {
      state.arrowPathCreation = null;
      primitive.clearPreview('arrowpath');
      resetChartInteraction(ctx);
      useStore.getState().setActiveTool('select');
      return;
    }
    if (state.frvpCreation) {
      const frvpMode = state.frvpCreation.mode;
      state.frvpCreation = null;
      if (frvpMode === 'range') {
        primitive.clearPreview('frvpRange');
      } else {
        primitive.clearPreview('frvp');
      }
      resetChartInteraction(ctx);
      useStore.getState().setActiveTool('select');
      return;
    }
    if (state.arrowPathNodeDrag) {
      useStore.getState().updateDrawing(state.arrowPathNodeDrag.drawingId, {
        points: [...state.arrowPathNodeDrag.origPoints],
      }, true);
      state.arrowPathNodeDrag = null;
      resetChartInteraction(ctx);
      return;
    }
    if (state.drawingDrag) {
      if (state.drawingDrag.type === 'hline') {
        useStore.getState().updateDrawing(state.drawingDrag.drawingId, {
          price: state.drawingDrag.origPrice, startTime: state.drawingDrag.origStartTime,
        }, true);
      } else if ((state.drawingDrag.type === 'arrowpath' || state.drawingDrag.type === 'freedraw') && state.drawingDrag.origBarOffsets) {
        useStore.getState().updateDrawing(state.drawingDrag.drawingId, {
          anchorTime: state.drawingDrag.origAnchorTime,
          points: state.drawingDrag.origBarOffsets.map((p) => ({ ...p })),
        }, true);
      } else if (state.drawingDrag.type === 'frvp') {
        const isRange = state.drawingDrag.origP2.time !== state.drawingDrag.origP1.time;
        const prev: Partial<FRVPDrawing> = {
          anchorTime: state.drawingDrag.origP1.time,
          pMin: state.drawingDrag.origP1.price,
          pMax: state.drawingDrag.origP2.price,
        };
        if (isRange) prev.t2 = state.drawingDrag.origP2.time;
        useStore.getState().updateDrawing(state.drawingDrag.drawingId, prev, true);
      } else {
        useStore.getState().updateDrawing(state.drawingDrag.drawingId, {
          p1: state.drawingDrag.origP1, p2: state.drawingDrag.origP2,
        }, true);
      }
      state.drawingDrag = null;
      state.drawingDragOccurred = false;
      resetChartInteraction(ctx);
      return;
    }
    if (state.ovalResize) {
      const resizedDrawing = useStore.getState().drawings.find((d) => d.id === state.ovalResize!.drawingId);
      const frvpResized = resizedDrawing?.type === 'frvp' ? resizedDrawing as FRVPDrawing : null;
      if (frvpResized) {
        const undoPrev: Partial<FRVPDrawing> = frvpResized.mode === 'range'
          ? { anchorTime: state.ovalResize.origP1.time, t2: state.ovalResize.origP2.time, pMin: state.ovalResize.origP1.price, pMax: state.ovalResize.origP2.price }
          : { pMin: state.ovalResize.origP1.price, pMax: state.ovalResize.origP2.price };
        useStore.getState().updateDrawing(state.ovalResize.drawingId, undoPrev, true);
      } else {
        useStore.getState().updateDrawing(state.ovalResize.drawingId, {
          p1: state.ovalResize.origP1, p2: state.ovalResize.origP2,
        }, true);
      }
      state.ovalResize = null;
      resetChartInteraction(ctx);
      return;
    }
    const store = useStore.getState();
    if (store.activeTool !== 'select') {
      store.setActiveTool('select');
      if (state.ovalDrag) {
        primitive.clearPreview('oval');
        state.ovalDrag = null;
        chart.applyOptions({ handleScroll: true, handleScale: true });
      }
    } else if (store.selectedDrawingIds.length > 0) {
      store.setSelectedDrawingIds([]);
    }
  }

  if (matchesShortcut(e, shortcuts['drawing.delete'])) {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const store = useStore.getState();
    if (store.selectedDrawingIds.length > 0) {
      if (store.selectedDrawingIds.length === 1) {
        store.removeDrawing(store.selectedDrawingIds[0]);
      } else {
        store.removeDrawings(store.selectedDrawingIds);
      }
      store.setSelectedDrawingIds([]);
    }
  }

  if (matchesShortcut(e, shortcuts['drawing.undo'])) {
    if (e.defaultPrevented) return;
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    e.preventDefault();
    useStore.getState().undoDrawing();
  }

  if (matchesShortcut(e, shortcuts['drawing.toggleMagnet'])) {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement)?.isContentEditable) return;
    useStore.getState().toggleMagnet();
  }
}

// ═══════════════════════════════════════════════════════════════════
// Cursor / hover management
// ═══════════════════════════════════════════════════════════════════

function setCursor(container: HTMLElement, cursor: string): void {
  // Compare with the element itself: drag handlers also set the cursor directly
  if (container.style.cursor !== cursor) container.style.cursor = cursor;
}

export function onHandleHover(e: MouseEvent, ctx: DrawingContext): void {
  const { state, container, refs } = ctx;

  // Re-assert grabbing during ANY drag operation (cheap checks, no throttle needed)
  if (state.ctrlDragSelect) {
    setCursor(container, 'crosshair');
    return;
  }
  if (state.positionDrag?.handle === 'side') {
    setCursor(container, 'pointer');
    return;
  }
  if (state.positionDrag || state.ovalResize || state.ovalDrag || state.drawingDrag || state.arrowPathNodeDrag || state.rectCreation || state.freeDrawCreation || state.chartPanning
      || refs.draggingKey.current || refs.posDrag.current) {
    setCursor(container, 'grabbing');
    return;
  }

  // Throttle the expensive part (hit testing, getBoundingClientRect) to once per frame
  if (_hoverRafPending) return;
  _hoverRafPending = true;

  // Only capture cheap client coords here — defer getBoundingClientRect to inside RAF
  const mx = e.clientX;
  const my = e.clientY;

  requestAnimationFrame(() => {
    _hoverRafPending = false;
    const { primitive } = ctx;
    const st = useStore.getState();
    const isSelect = st.activeTool === 'select';
    if (!isSelect) primitive.setHoveredSideButton(null);

    // Drawing hit-testing only needed in select mode
    if (isSelect) {
      const containerRect = container.getBoundingClientRect();
      const localX = mx - containerRect.left;
      const localY = my - containerRect.top;

      // Resize handles (only with single selection)
      if (st.selectedDrawingIds.length === 1) {
        const hit = primitive.getHandleAt(localX, localY);
        primitive.setHoveredSideButton(hit?.handle === 'side' ? hit.drawingId : null);
        if (hit) {
          setCursor(container, getHandleCursor(hit.handle));
          return;
        }
      }

      // Drawing body → pointer
      const bodyHit = primitive.hitTest(localX, localY);
      if (bodyHit && typeof bodyHit.externalId === 'string') {
        setCursor(container, 'pointer');
        return;
      }
    }

    // Overlay label hit targets (use getBoundingClientRect — overlay has pointer-events:none
    // so elementFromPoint cannot see its children)
    const targets = refs.hitTargets.current;
    let overLabel = false;
    let hoveredEl: HTMLElement | null = null;
    if (targets.length > 0) {
      // Check highest-priority (lowest number) targets first
      for (let i = 0; i < targets.length; i++) {
        const target = targets[i];
        const el = target.el;
        if (el.offsetParent === null) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (mx >= rect.left && mx <= rect.right && my >= rect.top && my <= rect.bottom) {
          setCursor(container, target.priority >= 2 ? 'grab' : 'pointer');
          overLabel = true;
          hoveredEl = el;
          break;
        }
      }
    }

    // Close-cell (✕) hover effect
    const isClose = hoveredEl && hoveredEl.textContent === '\u2715';
    if (isClose && hoveredEl !== _hoveredCloseCell) {
      clearCloseHover();
      _hoveredCloseCell = hoveredEl;
      hoveredEl!.style.transition = 'background 0.15s';
      hoveredEl!.style.background = CLOSE_BG_HOVER;
    } else if (!isClose) {
      clearCloseHover();
    }

    // Signal quick-order primitive to hide while hovering a label
    // (primitive's crosshairMove handler checks this flag)
    refs.labelHovered.current = overLabel;

    if (overLabel) return;

    // Market depth bar hover → pointer (checked here so it doesn't conflict with drawing cursor)
    const domPrimitive = refs.domPrimitive.current;
    if (domPrimitive && domPrimitive.isEnabled()) {
      const containerRect2 = container.getBoundingClientRect();
      const localX2 = mx - containerRect2.left;
      if (domPrimitive.isHoveringBar(localX2, container.clientWidth)) {
        setCursor(container, 'pointer');
        return;
      }
    }

    // Default: crosshair
    setCursor(container, CROSSHAIR_CURSOR);
  });
}
