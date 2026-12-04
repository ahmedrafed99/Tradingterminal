import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { HIGHLIGHT_SIDE_PANEL_EVENT } from './sidePanelHighlight';
import { useStore } from '../../store/useStore';
import { WATCHLIST_MAX_WIDTH, WATCHLIST_MIN_WIDTH } from '../../store/slices/layoutSlice';
import { RAIL_WIDTH } from './RightRail';

/**
 * Right-edge side panel container (sits left of the RightRail). Width is shared by all
 * side panels and draggable from the left edge.
 */
export function SidePanelShell({ children, hidden = false }: {
  children: ReactNode;
  /** Closed but kept mounted, for panels whose content must keep running. */
  hidden?: boolean;
}) {
  const width = useStore((s) => s.watchlistWidth);
  const setWidth = useStore((s) => s.setWatchlistWidth);
  // Non-zero while the highlight plays; a new number remounts the glow so it restarts
  const [glow, setGlow] = useState(0);

  useEffect(() => {
    const onHighlight = () => setGlow(Date.now());
    window.addEventListener(HIGHLIGHT_SIDE_PANEL_EVENT, onHighlight);
    return () => window.removeEventListener(HIGHLIGHT_SIDE_PANEL_EVENT, onHighlight);
  }, []);

  const startResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const onMove = (ev: MouseEvent) => setWidth(window.innerWidth - RAIL_WIDTH - ev.clientX);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.userSelect = '';
    };
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [setWidth]);

  return (
    <aside
      className={`relative flex-shrink-0 flex-col min-h-0 bg-(--color-panel) border-l border-(--color-border) ${hidden ? 'hidden' : 'flex'}`}
      style={{ width: Math.max(WATCHLIST_MIN_WIDTH, Math.min(WATCHLIST_MAX_WIDTH, width)) }}
    >
      <div
        onMouseDown={startResize}
        className="absolute left-0 top-0 bottom-0 z-10 cursor-col-resize hover:bg-(--color-text-dim)/40 transition-colors"
        style={{ width: 4, marginLeft: -2 }}
      />
      {children}
      {glow > 0 && (
        <div key={glow} onAnimationEnd={() => setGlow(0)} className="absolute inset-0 z-20 pointer-events-none animate-panel-glow" />
      )}
    </aside>
  );
}
