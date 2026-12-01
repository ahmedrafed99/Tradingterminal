import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RADIUS, SHADOW, Z } from '../../constants/layout';

/** Wait before the first tooltip shows, so sweeping the mouse across a toolbar doesn't flash them. */
const SHOW_DELAY_MS = 400;
/** Right after a tooltip hides, the next one shows at once (moving along a toolbar). */
const WARM_WINDOW_MS = 300;
const GAP = 8;          // space between the element and the tooltip
const ARROW = 5;        // arrow half-width
const EDGE_MARGIN = 8;  // keep the tooltip this far from the window edges
const MAX_WIDTH = 280;

/** "Stop selecting (Esc)" → label "Stop selecting", shortcut "Esc" (shown greyed). */
const SHORTCUT_RE = /^(.*?)\s*\(((?:Ctrl|Alt|Shift|Cmd|Esc|Enter|Del|Space)[^)]*)\)$/;

type Anchor = { text: string; rect: DOMRect };
type Pos = { left: number; top: number; above: boolean; arrowX: number };

/**
 * App-wide hover tooltip. Mounted once (main.tsx); nothing else needs to change:
 * any element with a `title` (or `data-tip`) gets this styled tooltip instead of
 * the browser's built-in one. On first hover the `title` attribute moves to
 * `data-tip` so the browser tooltip never shows.
 *
 * Light, high-contrast box below the element (above when there's no room),
 * with an arrow pointing at it. A trailing "(Ctrl+X)" shows as a grey shortcut.
 * Hides on click, key press, scroll and wheel. Mouse only (no touch).
 */
export function TooltipLayer() {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [pos, setPos] = useState<Pos | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let current: Element | null = null;
    let timer: number | undefined;
    let lastHide = 0;

    const hide = () => {
      window.clearTimeout(timer);
      if (current) lastHide = performance.now();
      current = null;
      setAnchor(null);
    };

    const tipText = (el: Element) => {
      const title = el.getAttribute('title');
      if (title !== null) {
        // React only re-sets `title` when its value changes, so moving it is safe
        el.setAttribute('data-tip', title);
        el.removeAttribute('title');
      }
      return el.getAttribute('data-tip') ?? '';
    };

    const onOver = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const el = (e.target as Element | null)?.closest?.('[title],[data-tip]') ?? null;
      if (el === current) return;
      hide();
      if (!el) return;
      const text = tipText(el).trim();
      if (!text) return;
      current = el;
      const show = () => { if (current === el && el.isConnected) setAnchor({ text, rect: el.getBoundingClientRect() }); };
      if (performance.now() - lastHide < WARM_WINDOW_MS) show();
      else timer = window.setTimeout(show, SHOW_DELAY_MS);
    };

    const onOut = (e: PointerEvent) => {
      if (current && !(e.relatedTarget instanceof Node && current.contains(e.relatedTarget))) hide();
    };

    const quietHide = () => { hide(); lastHide = 0; };

    document.addEventListener('pointerover', onOver);
    document.addEventListener('pointerout', onOut);
    document.addEventListener('pointerdown', quietHide, true);
    document.addEventListener('keydown', quietHide, true);
    document.addEventListener('wheel', quietHide, { capture: true, passive: true });
    window.addEventListener('scroll', quietHide, true);
    window.addEventListener('blur', quietHide);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerout', onOut);
      document.removeEventListener('pointerdown', quietHide, true);
      document.removeEventListener('keydown', quietHide, true);
      document.removeEventListener('wheel', quietHide, true);
      window.removeEventListener('scroll', quietHide, true);
      window.removeEventListener('blur', quietHide);
    };
  }, []);

  // Place after render, once the tooltip's own size is known
  useLayoutEffect(() => {
    const tip = tipRef.current;
    if (!anchor || !tip) { setPos(null); return; }
    const { rect } = anchor;
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const centerX = rect.left + rect.width / 2;
    const left = Math.min(Math.max(centerX - w / 2, EDGE_MARGIN), window.innerWidth - w - EDGE_MARGIN);
    const above = rect.bottom + GAP + h > window.innerHeight - EDGE_MARGIN && rect.top - GAP - h >= EDGE_MARGIN;
    const top = above ? rect.top - GAP - h : rect.bottom + GAP;
    const arrowX = Math.min(Math.max(centerX - left, ARROW + 4), w - ARROW - 4);
    setPos({ left, top, above, arrowX });
  }, [anchor]);

  if (!anchor) return null;

  const m = SHORTCUT_RE.exec(anchor.text);
  const label = m ? m[1] : anchor.text;
  const shortcut = m?.[2];

  return createPortal(
    <div
      ref={tipRef}
      role="tooltip"
      className="fixed pointer-events-none text-xs font-medium"
      style={{
        left: pos?.left ?? 0,
        top: pos?.top ?? 0,
        visibility: pos ? 'visible' : 'hidden',
        zIndex: Z.TOOLTIP,
        maxWidth: MAX_WIDTH,
        padding: '4px 8px',
        borderRadius: RADIUS.LG,
        background: 'var(--color-tooltip-bg)',
        color: 'var(--color-tooltip-text)',
        boxShadow: SHADOW.MD,
        whiteSpace: 'pre-line',
        lineHeight: 1.4,
        animation: 'tooltip-in 120ms ease-out',
      }}
    >
      {label}
      {shortcut && <span style={{ color: 'var(--color-tooltip-hint)', marginLeft: 8 }}>{shortcut}</span>}
      {pos && (
        <span
          className="absolute"
          style={{
            left: pos.arrowX - ARROW,
            [pos.above ? 'top' : 'bottom']: '100%',
            borderLeft: `${ARROW}px solid transparent`,
            borderRight: `${ARROW}px solid transparent`,
            [pos.above ? 'borderTop' : 'borderBottom']: `${ARROW}px solid var(--color-tooltip-bg)`,
          }}
        />
      )}
    </div>,
    document.body,
  );
}
