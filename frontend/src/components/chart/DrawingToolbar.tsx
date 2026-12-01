import { useState } from 'react';
import { Z } from '../../constants/layout';
import { useStore } from '../../store/useStore';
import type { DrawingTool } from '../../types/drawing';
import { drawingAnalysisId, paneAnalysisId } from '../../analyses/analysisScope';
import { TrashIcon } from '../icons/TrashIcon';
import { ChevronLeft } from '../icons/ChevronLeft';
import { ChevronRight } from '../icons/ChevronRight';

function HLineIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" shapeRendering="geometricPrecision" fill="currentColor" fillRule="nonzero">
      <path d="M8.5 15h16.5v-1h-16.5z" />
      <path d="M6.5 16c.828 0 1.5-.672 1.5-1.5s-.672-1.5-1.5-1.5-1.5.672-1.5 1.5.672 1.5 1.5 1.5zm0 1c-1.381 0-2.5-1.119-2.5-2.5s1.119-2.5 2.5-2.5 2.5 1.119 2.5 2.5-1.119 2.5-2.5 2.5z" />
    </svg>
  );
}

function VLineIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" shapeRendering="geometricPrecision" fill="currentColor" fillRule="nonzero">
      <path d="M15 8.5v16.5h-1v-16.5z" />
      <path d="M14.5 8c.828 0 1.5-.672 1.5-1.5s-.672-1.5-1.5-1.5-1.5.672-1.5 1.5.672 1.5 1.5 1.5zm0 1c-1.381 0-2.5-1.119-2.5-2.5s1.119-2.5 2.5-2.5 2.5 1.119 2.5 2.5-1.119 2.5-2.5 2.5z" />
    </svg>
  );
}

function RectIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" shapeRendering="geometricPrecision" fill="currentColor" fillRule="nonzero">
      <path d="M7.5 6h13v-1h-13z" />
      <path d="M7.5 23h13v-1h-13z" />
      <path d="M5 7.5v13h1v-13z" />
      <path d="M22 7.5v13h1v-13z" />
      <path d="M5.5 7c.828 0 1.5-.672 1.5-1.5s-.672-1.5-1.5-1.5-1.5.672-1.5 1.5.672 1.5 1.5 1.5zm0 1c-1.381 0-2.5-1.119-2.5-2.5s1.119-2.5 2.5-2.5 2.5 1.119 2.5 2.5-1.119 2.5-2.5 2.5zM22.5 7c.828 0 1.5-.672 1.5-1.5s-.672-1.5-1.5-1.5-1.5.672-1.5 1.5.672 1.5 1.5 1.5zm0 1c-1.381 0-2.5-1.119-2.5-2.5s1.119-2.5 2.5-2.5 2.5 1.119 2.5 2.5-1.119 2.5-2.5 2.5zM22.5 24c.828 0 1.5-.672 1.5-1.5s-.672-1.5-1.5-1.5-1.5.672-1.5 1.5.672 1.5 1.5 1.5zm0 1c-1.381 0-2.5-1.119-2.5-2.5s1.119-2.5 2.5-2.5 2.5 1.119 2.5 2.5-1.119 2.5-2.5 2.5zM5.5 24c.828 0 1.5-.672 1.5-1.5s-.672-1.5-1.5-1.5-1.5.672-1.5 1.5.672 1.5 1.5 1.5zm0 1c-1.381 0-2.5-1.119-2.5-2.5s1.119-2.5 2.5-2.5 2.5 1.119 2.5 2.5-1.119 2.5-2.5 2.5z" />
    </svg>
  );
}

function OvalIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" shapeRendering="geometricPrecision" fill="currentColor" fillRule="nonzero">
      <path d="M12.435 6.136c-4.411.589-7.983 3.039-9.085 6.27l.946.323c.967-2.836 4.209-5.059 8.271-5.602l-.132-.991zM3.347 16.584c1.101 3.243 4.689 5.701 9.117 6.283l.13-.991c-4.079-.537-7.335-2.767-8.301-5.613l-.947.321zM16.554 22.865c4.381-.582 7.94-3 9.071-6.2l-.943-.333c-.994 2.811-4.224 5.006-8.26 5.542l.132.991zM25.646 12.394c-1.107-3.225-4.675-5.668-9.078-6.257l-.133.991c4.056.542 7.293 2.76 8.265 5.591l.946-.325z" />
      <path d="M14.5 8c.828 0 1.5-.672 1.5-1.5s-.672-1.5-1.5-1.5-1.5.672-1.5 1.5.672 1.5 1.5 1.5zm0 1c-1.381 0-2.5-1.119-2.5-2.5s1.119-2.5 2.5-2.5 2.5 1.119 2.5 2.5-1.119 2.5-2.5 2.5zM14.5 24c.828 0 1.5-.672 1.5-1.5s-.672-1.5-1.5-1.5-1.5.672-1.5 1.5.672 1.5 1.5 1.5zm0 1c-1.381 0-2.5-1.119-2.5-2.5s1.119-2.5 2.5-2.5 2.5 1.119 2.5 2.5-1.119 2.5-2.5 2.5zM3.5 16c.828 0 1.5-.672 1.5-1.5s-.672-1.5-1.5-1.5-1.5.672-1.5 1.5.672 1.5 1.5 1.5zm0 1c-1.381 0-2.5-1.119-2.5-2.5s1.119-2.5 2.5-2.5 2.5 1.119 2.5 2.5-1.119 2.5-2.5 2.5zM25.5 16c.828 0 1.5-.672 1.5-1.5s-.672-1.5-1.5-1.5-1.5.672-1.5 1.5.672 1.5 1.5 1.5zm0 1c-1.381 0-2.5-1.119-2.5-2.5s1.119-2.5 2.5-2.5 2.5 1.119 2.5 2.5-1.119 2.5-2.5 2.5z" />
    </svg>
  );
}

function ArrowPathIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" shapeRendering="geometricPrecision" fill="currentColor">
      <path d="M11 10.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zm4 7a1.5 1.5 0 1 1 3 0 1.5 1.5 0 0 1-3 0zm11-8.8V13h1V7h-6v1h4.3l-7.42 7.41a2.49 2.49 0 0 0-2.76 0l-3.53-3.53a2.5 2.5 0 1 0-4.17 0L1 18.29l.7.71 6.42-6.41a2.49 2.49 0 0 0 2.76 0l3.53 3.53a2.5 2.5 0 1 0 4.17 0z" />
    </svg>
  );
}

function BrushIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" shapeRendering="geometricPrecision" fill="currentColor" fillRule="nonzero">
      <path d="M1.789 23l.859-.854.221-.228c.18-.19.38-.409.597-.655.619-.704 1.238-1.478 1.815-2.298.982-1.396 1.738-2.776 2.177-4.081 1.234-3.667 5.957-4.716 8.923-1.263 3.251 3.785-.037 9.38-5.379 9.38h-9.211zm9.211-1c4.544 0 7.272-4.642 4.621-7.728-2.45-2.853-6.225-2.015-7.216.931-.474 1.408-1.273 2.869-2.307 4.337-.599.852-1.241 1.653-1.882 2.383l-.068.078h6.853z" />
      <path d="M18.182 6.002l-1.419 1.286c-1.031.935-1.075 2.501-.096 3.48l1.877 1.877c.976.976 2.553.954 3.513-.045l5.65-5.874-.721-.693-5.65 5.874c-.574.596-1.507.609-2.086.031l-1.877-1.877c-.574-.574-.548-1.48.061-2.032l1.419-1.286-.672-.741z" />
    </svg>
  );
}

function FibIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="26" height="26">
      <g fill="currentColor" fillRule="nonzero">
        <path d="M3 5h22v-1h-22z" />
        <path d="M3 17h22v-1h-22z" />
        <path d="M3 11h19.5v-1h-19.5z" />
        <path d="M5.5 23h19.5v-1h-19.5z" />
        <path d="M3.5 24c.828 0 1.5-.672 1.5-1.5s-.672-1.5-1.5-1.5-1.5.672-1.5 1.5.672 1.5 1.5 1.5zm0 1c-1.381 0-2.5-1.119-2.5-2.5s1.119-2.5 2.5-2.5 2.5 1.119 2.5 2.5-1.119 2.5-2.5 2.5zM24.5 12c.828 0 1.5-.672 1.5-1.5s-.672-1.5-1.5-1.5-1.5.672-1.5 1.5.672 1.5 1.5 1.5zm0 1c-1.381 0-2.5-1.119-2.5-2.5s1.119-2.5 2.5-2.5 2.5 1.119 2.5 2.5-1.119 2.5-2.5 2.5z" />
      </g>
    </svg>
  );
}

function FRVPIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="26" height="26" fill="none">
      <path fill="currentColor" fillRule="evenodd" clipRule="evenodd" d="M5 21.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM3.5 24a2.5 2.5 0 0 0 .5-4.95V3H3v16.05A2.5 2.5 0 0 0 3.5 24zM25 5.5a1.5 1.5 0 1 0-3 0 1.5 1.5 0 0 0 3 0zM23.5 3a2.5 2.5 0 0 1 .5 4.95V24h-1V7.95A2.5 2.5 0 0 1 23.5 3z" />
      <path fill="currentColor" fillRule="evenodd" clipRule="evenodd" d="M9 7H4v2h5V7zM3 6v4h7V6H3z" />
      <path fill="currentColor" fillRule="evenodd" clipRule="evenodd" d="M12 10H4v2h8v-2zM3 9v4h10V9H3z" />
      <path fill="currentColor" fillRule="evenodd" clipRule="evenodd" d="M7 13H4v2h3v-2zm-4-1v4h5v-4H3z" />
    </svg>
  );
}

function RulerIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" shapeRendering="geometricPrecision" fill="currentColor">
      <path d="M2 9.75a1.5 1.5 0 0 0-1.5 1.5v5.5a1.5 1.5 0 0 0 1.5 1.5h24a1.5 1.5 0 0 0 1.5-1.5v-5.5a1.5 1.5 0 0 0-1.5-1.5zm0 1h3v2.5h1v-2.5h3.25v3.9h1v-3.9h3.25v2.5h1v-2.5h3.25v3.9h1v-3.9H22v2.5h1v-2.5h3a.5.5 0 0 1 .5.5v5.5a.5.5 0 0 1-.5.5H2a.5.5 0 0 1-.5-.5v-5.5a.5.5 0 0 1 .5-.5z" transform="rotate(-45 14 14)" />
    </svg>
  );
}

function MagnetIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" fill="currentColor" fillRule="nonzero">
      <path d="M14 5a7 7 0 0 0-7 7v3h4v-3a3 3 0 1 1 6 0v3h4v-3a7 7 0 0 0-7-7zm7 11h-4v3h4v-3zm-10 0H7v3h4v-3zm-5-4a8 8 0 1 1 16 0v8h-6v-8a2 2 0 1 0-4 0v8H6v-8zm3.293 11.294l-1.222-2.037.858-.514 1.777 2.963-2 1 1.223 2.037-.858.514-1.778-2.963 2-1zm9.778-2.551l.858.514-1.223 2.037 2 1-1.777 2.963-.858-.514 1.223-2.037-2-1 1.777-2.963z" />
    </svg>
  );
}


type TooltipHint = { key: string; desc: string };

const TOOLS: { id: DrawingTool; icon: React.FC; label: string; hints?: TooltipHint[] }[] = [
  { id: 'hline',     icon: HLineIcon,   label: 'Horizontal Line' },
  { id: 'vline',     icon: VLineIcon,   label: 'Vertical Line' },
  { id: 'rect',      icon: RectIcon,    label: 'Rectangle' },
  { id: 'oval',      icon: OvalIcon,    label: 'Oval' },
  { id: 'arrowpath', icon: ArrowPathIcon, label: 'Arrow Path' },
  { id: 'ruler',     icon: RulerIcon,   label: 'Ruler',    hints: [{ key: 'Shift', desc: 'hold' }] },
  { id: 'freedraw',  icon: BrushIcon,   label: 'Free Draw' },
  { id: 'frvp',      icon: FRVPIcon,    label: 'Fixed Range Volume Profile' },
  { id: 'fib',       icon: FibIcon,     label: 'Fibonacci' },
];

const KEY_BADGE_STYLE: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  padding: '2px 6px',
  background: 'rgba(41,98,255,0.10)',
  border: '1px solid var(--color-focus-ring)',
  borderRadius: 3,
  color: 'var(--color-accent-text)',
  fontSize: 11,
  fontWeight: 700,
  lineHeight: 1.4,
  letterSpacing: '0.03em',
};

function ToolTooltip({ label, hints, children }: { label: string; hints?: TooltipHint[]; children: React.ReactNode }) {
  return (
    <div className="dt-group relative flex">
      {children}
      <div
        className="dt-tooltip pointer-events-none absolute left-full top-1/2"
        style={{
          marginLeft: 9,
          transform: 'translateY(-50%)',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          gap: 7,
          padding: '5px 9px',
          background: 'var(--color-popover)',
          border: '1px solid var(--color-border)',
          borderLeft: '2px solid var(--color-accent)',
          borderRadius: 4,
          boxShadow: '0 6px 20px rgba(0,0,0,0.7), 0 1px 4px rgba(0,0,0,0.5)',
          whiteSpace: 'nowrap',
        }}
      >
        <span style={{ color: 'var(--color-text)', fontSize: 11, fontWeight: 500, letterSpacing: '0.02em' }}>
          {label}
        </span>
        {hints && hints.length > 0 && (
          <>
            <span style={{ width: 1, height: 11, background: 'var(--color-border)', flexShrink: 0 }} />
            {hints.map(({ key, desc }, i) => (
              <span key={key} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                {i > 0 && <span style={{ color: 'var(--color-text-dim)', fontSize: 11, margin: '0 1px' }}>·</span>}
                <span style={KEY_BADGE_STYLE}>{key}</span>
                <span style={{ color: 'var(--color-text-muted)', fontSize: 11, letterSpacing: '0.01em' }}>{desc}</span>
              </span>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

const PANEL_WIDTH = 44;
const PANEL_ANIM_MS = 200;
const TOOL_BTN_SIZE = { width: 36, height: 34 } as const;
const TOOL_BTN_ACTIVE = 'bg-(--color-border) text-white';
const TOOL_BTN_IDLE = 'text-(--color-text) hover:text-white hover:bg-(--color-border)/50';

const TOOLTIP_CSS = (
  <style>{`
    .dt-tooltip { opacity: 0; transition: opacity 0s linear 0s; }
    .dt-group:hover .dt-tooltip { opacity: 1; transition: opacity 0.18s ease 0.45s; }
  `}</style>
);

/**
 * Left-side drawing panel. Pinned by default: it takes its own column next to
 * the charts (they shrink to make room). Collapsing hides the column and leaves
 * a small tab at the bottom-left of the chart area to bring it back.
 */
export function DrawingToolbar() {
  const collapsed = useStore((s) => s.drawingToolbarCollapsed);
  const setCollapsed = useStore((s) => s.setDrawingToolbarCollapsed);
  const activeTool = useStore((s) => s.activeTool);
  const setTool = useStore((s) => s.setActiveTool);
  // "Clear all" acts on the selected chart's analysis only
  const selectedAnalysisId = useStore((s) => paneAnalysisId(s.chartPanes[s.selectedChart], s));
  const drawings = useStore((s) => s.drawings).filter((d) => drawingAnalysisId(d) === selectedAnalysisId);
  const clearAll = useStore((s) => s.clearAllDrawings);
  const clearAllDrawings = () => clearAll((d) => drawingAnalysisId(d) === selectedAnalysisId);
  const magnetEnabled = useStore((s) => s.magnetEnabled);
  const magnetHeld = useStore((s) => s.magnetHeld);
  const toggleMagnet = useStore((s) => s.toggleMagnet);

  // While the width animates the column clips its content; once fully open it
  // stops clipping so the tool tooltips can overflow to the right.
  const [animating, setAnimating] = useState(false);
  const toggle = (next: boolean) => {
    setAnimating(true);
    setCollapsed(next);
  };

  return (
    <>
    {TOOLTIP_CSS}
    {/* Reopen tab: fades in once the panel has slid away */}
    <div
      className="absolute left-0"
      style={{
        zIndex: Z.TOOLBAR,
        bottom: 8,
        opacity: collapsed ? 1 : 0,
        pointerEvents: collapsed ? 'auto' : 'none',
        transition: `opacity 150ms ease ${collapsed ? PANEL_ANIM_MS : 0}ms`,
      }}
    >
      <ToolTooltip label="Show drawing toolbar">
        <button
          onClick={() => toggle(false)}
          tabIndex={collapsed ? 0 : -1}
          className="flex items-center justify-center cursor-pointer bg-(--color-surface) border border-l-0 border-(--color-border) rounded-r-md text-(--color-text) hover:text-white hover:bg-(--color-border)"
          style={{ width: 16, height: 28 }}
          aria-label="Show drawing toolbar"
        >
          <ChevronRight size={10} />
        </button>
      </ToolTooltip>
    </div>
    <div
      className="relative shrink-0"
      style={{
        zIndex: Z.TOOLBAR,
        width: collapsed ? 0 : PANEL_WIDTH,
        overflow: collapsed || animating ? 'hidden' : 'visible',
        transition: `width ${PANEL_ANIM_MS}ms ease`,
      }}
      onTransitionEnd={(e) => { if (e.target === e.currentTarget) setAnimating(false); }}
      aria-hidden={collapsed}
    >
    <div
      className="h-full flex flex-col items-center bg-(--color-surface) border-r border-(--color-border)"
      style={{ width: PANEL_WIDTH, paddingTop: 4 }}
    >
      {TOOLS.map(({ id, icon: Icon, label, hints }) => (
        <ToolTooltip key={id} label={label} hints={hints}>
          <button
            onClick={() => setTool(id)}
            className={`flex items-center justify-center rounded ${activeTool === id ? TOOL_BTN_ACTIVE : TOOL_BTN_IDLE}`}
            style={TOOL_BTN_SIZE}
          >
            <Icon />
          </button>
        </ToolTooltip>
      ))}
      <div className="border-t border-(--color-border) self-stretch" style={{ margin: '2px 6px' }} />
      <ToolTooltip label="Magnet Snap" hints={[{ key: 'Alt', desc: 'toggle' }, { key: 'M', desc: 'hold' }]}>
        <button
          onClick={toggleMagnet}
          className={`flex items-center justify-center rounded transition-colors ${magnetEnabled || magnetHeld ? TOOL_BTN_ACTIVE : TOOL_BTN_IDLE}`}
          style={TOOL_BTN_SIZE}
        >
          <MagnetIcon />
        </button>
      </ToolTooltip>
      <div className="border-t border-(--color-border) self-stretch" style={{ margin: '2px 6px' }} />
      <ToolTooltip label="Clear All Drawings">
        <button
          onClick={clearAllDrawings}
          disabled={drawings.length === 0}
          className="flex items-center justify-center rounded transition-colors text-(--color-text) hover:text-(--color-error) hover:bg-(--color-border)/50 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-(--color-text)"
          style={TOOL_BTN_SIZE}
        >
          <TrashIcon size={26} />
        </button>
      </ToolTooltip>

      {/* Collapse control, pinned to the bottom of the panel */}
      <div className="mt-auto" style={{ paddingBottom: 6 }}>
        <ToolTooltip label="Hide drawing toolbar">
          <button
            onClick={() => toggle(true)}
            className={`flex items-center justify-center rounded ${TOOL_BTN_IDLE}`}
            style={{ width: 36, height: 28 }}
            aria-label="Hide drawing toolbar"
          >
            <ChevronLeft size={12} />
          </button>
        </ToolTooltip>
      </div>
    </div>
    </div>
    </>
  );
}
