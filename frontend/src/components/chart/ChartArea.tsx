import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Z } from '../../constants/layout';
import { useStore } from '../../store/useStore';
import { selectPane } from '../../store/chartSelectors';
import {
  computeLayoutGeometry, getLayout, getSplitSizes, MAX_CHARTS, MIN_SPLIT_FRACTION,
  type FracRect, type LayoutDivider,
} from '../../constants/chartLayouts';
import { CandlestickChart } from './CandlestickChart';
import type { CandlestickChartHandle } from './CandlestickChart';
import { DrawingToolbar } from './DrawingToolbar';
import { useLayoutChartSync } from './hooks/useLayoutChartSync';

/** Width of the gap / draggable divider between charts (px). */
const GAP = 4;
const EPS = 1e-6;

/** Absolute position of a chart inside the layout, leaving half a gap on every inner edge. */
function paneStyle(r: FracRect): React.CSSProperties {
  const half = GAP / 2;
  const inset = (edgeAtBorder: boolean) => (edgeAtBorder ? 0 : half);
  return {
    position: 'absolute',
    left: `calc(${r.x * 100}% + ${inset(r.x < EPS)}px)`,
    top: `calc(${r.y * 100}% + ${inset(r.y < EPS)}px)`,
    right: `calc(${(1 - r.x - r.w) * 100}% + ${inset(r.x + r.w > 1 - EPS)}px)`,
    bottom: `calc(${(1 - r.y - r.h) * 100}% + ${inset(r.y + r.h > 1 - EPS)}px)`,
  };
}

export function ChartArea() {
  const layoutId = useStore((s) => s.layoutId);
  const sizes = useStore((s) => s.layoutSizes[s.layoutId]);
  const syncCrosshair = useStore((s) => s.layoutSync.crosshair);
  const syncTime = useStore((s) => s.layoutSync.time);
  const layout = getLayout(layoutId);
  const count = layout.count;
  // Which panes have a chart mounted (a chart exists only once the pane has an instrument)
  const mountedKey = useStore((s) =>
    Array.from({ length: count }, (_, i) => selectPane(s, i).contract?.id ?? '-').join('|'));

  const { panes, dividers } = useMemo(() => computeLayoutGeometry(layout, sizes), [layout, sizes]);

  const gridRef = useRef<HTMLDivElement>(null);
  const handlesRef = useRef<(CandlestickChartHandle | null)[]>([]);
  const panelsRef = useRef<(HTMLDivElement | null)[]>([]);
  const [dragging, setDragging] = useState(false);
  const startDrag = useCallback(() => setDragging(true), []);
  const endDrag = useCallback(() => setDragging(false), []);

  // Stable per-index ref callbacks so memoized panes don't re-render on every layout render
  const [refCallbacks] = useState(() => Array.from({ length: MAX_CHARTS }, (_, i) => ({
    handle: (h: CandlestickChartHandle | null) => { handlesRef.current[i] = h; },
    panel: (el: HTMLDivElement | null) => { panelsRef.current[i] = el; },
  })));

  // Keep the selection on a chart that is on screen
  useEffect(() => {
    const s = useStore.getState();
    if (s.selectedChart >= count) s.setSelectedChart(0);
  }, [count]);

  // Bumped whenever any pane creates or removes its chart instance. The sync
  // holds on to chart instances, so it must re-subscribe then — the mounted
  // instruments alone don't change when a pane's chart is recreated (e.g. React
  // dev mode mounting new panes twice after the sync already subscribed).
  const [chartEpoch, setChartEpoch] = useState(0);
  const bumpChartEpoch = useCallback(() => setChartEpoch((n) => n + 1), []);

  useLayoutChartSync(handlesRef, panelsRef, count, { crosshair: syncCrosshair, time: syncTime }, `${layoutId}#${mountedKey}#${chartEpoch}`);

  return (
    <div className="flex-1 flex flex-row min-h-0 overflow-hidden relative">
      <DrawingToolbar />
      <div ref={gridRef} className="flex-1 relative min-h-0 min-w-0 overflow-hidden">
        {panes.map((rect, i) => (
          <ChartPaneView
            key={i}
            index={i}
            rect={rect}
            multi={count > 1}
            blockPointer={dragging}
            handleRef={refCallbacks[i].handle}
            panelRef={refCallbacks[i].panel}
            onChartInstanceChange={bumpChartEpoch}
          />
        ))}
        {dividers.map((d) => (
          <DividerHandle
            key={`${layoutId}:${d.path}:${d.index}`}
            divider={d}
            layoutId={layoutId}
            gridRef={gridRef}
            onDragStart={startDrag}
            onDragEnd={endDrag}
          />
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// One chart cell
// ---------------------------------------------------------------------------
const ChartPaneView = memo(function ChartPaneView({
  index, rect, multi, blockPointer, handleRef, panelRef, onChartInstanceChange,
}: {
  index: number;
  rect: FracRect;
  multi: boolean;
  blockPointer: boolean;
  handleRef: (h: CandlestickChartHandle | null) => void;
  panelRef: (el: HTMLDivElement | null) => void;
  onChartInstanceChange: () => void;
}) {
  const contract = useStore((s) => selectPane(s, index).contract);
  const timeframe = useStore((s) => selectPane(s, index).timeframe);
  const selected = useStore((s) => s.selectedChart === index);

  return (
    <div
      ref={panelRef}
      style={{ ...paneStyle(rect), pointerEvents: blockPointer ? 'none' : undefined }}
      className="flex flex-col min-h-0 min-w-0 overflow-hidden"
    >
      {multi && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            zIndex: Z.DROPDOWN,
            border: '1px solid',
            borderColor: selected ? 'rgba(41, 98, 255, 0.5)' : 'transparent',
            transition: 'border-color var(--transition-slow) ease',
          }}
        />
      )}
      {contract ? (
        <CandlestickChart
          ref={handleRef}
          chartId={index}
          contract={contract}
          timeframe={timeframe}
          onChartInstanceChange={onChartInstanceChange}
        />
      ) : (
        <div
          className="flex-1 flex items-center justify-center"
          onMouseDown={() => useStore.getState().setSelectedChart(index)}
        >
          <p className="text-(--color-text-dim) text-sm">Select an instrument to get started</p>
        </div>
      )}
    </div>
  );
});

// ---------------------------------------------------------------------------
// Draggable divider between two neighbours of a split
// ---------------------------------------------------------------------------
function DividerHandle({
  divider, layoutId, gridRef, onDragStart, onDragEnd,
}: {
  divider: LayoutDivider;
  layoutId: string;
  gridRef: React.RefObject<HTMLDivElement | null>;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ rect: DOMRect; sizes: number[] } | null>(null);
  const vertical = divider.dir === 'row'; // children side by side → vertical bar
  const { parent, at } = divider;

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect) return;
    const s = useStore.getState();
    dragRef.current = { rect, sizes: getSplitSizes(getLayout(layoutId), s.layoutSizes[layoutId], divider.path) };
    setDragging(true);
    onDragStart();
  }, [gridRef, layoutId, divider.path, onDragStart]);

  useEffect(() => {
    if (!dragging) return;
    let rafId = 0;

    function onMouseMove(e: MouseEvent) {
      const drag = dragRef.current;
      if (!drag) return;
      cancelAnimationFrame(rafId);
      const { clientX, clientY } = e;
      rafId = requestAnimationFrame(() => {
        const { rect, sizes } = drag;
        // Mouse position inside the parent split, as a fraction of it
        const local = vertical
          ? ((clientX - rect.left) / rect.width - parent.x) / parent.w
          : ((clientY - rect.top) / rect.height - parent.y) / parent.h;
        const i = divider.index;
        const before = sizes.slice(0, i).reduce((a, b) => a + b, 0);
        const pair = sizes[i] + sizes[i + 1];
        const first = Math.min(pair - MIN_SPLIT_FRACTION, Math.max(MIN_SPLIT_FRACTION, local - before));
        const next = [...sizes];
        next[i] = first;
        next[i + 1] = pair - first;
        useStore.getState().setLayoutSplitSizes(layoutId, divider.path, next);
      });
    }
    function onMouseUp() {
      cancelAnimationFrame(rafId);
      dragRef.current = null;
      setDragging(false);
      onDragEnd();
    }
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [dragging, vertical, parent, divider.index, divider.path, layoutId, onDragEnd]);

  const style: React.CSSProperties = vertical
    ? { left: `calc(${at * 100}% - ${GAP / 2}px)`, width: GAP, top: `${parent.y * 100}%`, height: `${parent.h * 100}%` }
    : { top: `calc(${at * 100}% - ${GAP / 2}px)`, height: GAP, left: `${parent.x * 100}%`, width: `${parent.w * 100}%` };

  return (
    <div
      className={`absolute transition-colors ${vertical ? 'cursor-col-resize' : 'cursor-row-resize'} ${
        dragging ? 'bg-(--color-accent)' : 'bg-(--color-panel) hover:bg-(--color-text-dim)'
      }`}
      style={{ ...style, zIndex: Z.DROPDOWN }}
      onMouseDown={onMouseDown}
    />
  );
}
