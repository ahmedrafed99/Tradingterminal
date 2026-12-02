import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../../store/useStore';
import { RADIUS, SHADOW, Z } from '../../constants/layout';
import type { Drawing, HLineTemplate, LineStyle, RectDrawing, FRVPDrawing, FibDrawing } from '../../types/drawing';
import { canEditDrawing, drawingAnalysisId, findShared } from '../../analyses/analysisScope';
import { LockIcon } from '../icons/LockIcon';
import { ColorPopover } from './ColorPopover';
import { LinePreview } from './toolbar/LinePreview';
import { TextPopover } from './toolbar/TextPopover';
import { StrokePopover } from './toolbar/StrokePopover';
import { TemplatePopover } from './toolbar/TemplatePopover';
import { RectSettingsPopover } from './toolbar/RectSettingsPopover';
import { FRVPToolbarPanel } from './toolbar/FRVPToolbarPanel';
import { FibToolbarPanel } from './toolbar/FibToolbarPanel';
import { PositionSettingsPopover } from './toolbar/PositionSettingsPopover';
import { useDraggable } from '../../hooks/useDraggable';
import { TrashIcon } from '../icons/TrashIcon';
import { Button } from '../shared/Button';
import { flipPosition } from './drawings/positionMath';

const BTN_BASE = 'relative flex items-center justify-center w-8 h-8 rounded-md border-none bg-transparent cursor-pointer text-(--color-text) transition-colors duration-150';
const BTN_HOVER = 'hover:bg-(--color-border)/50 hover:text-(--color-text)';
const BTN_ACTIVE = 'bg-(--color-hover-toolbar) text-white';

function PopoverToggleButton({
  open,
  onToggle,
  title,
  children,
  className,
  style,
}: {
  open: boolean;
  onToggle: () => void;
  title?: string;
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <button
      data-ignore-click-outside=""
      onClick={onToggle}
      className={`${BTN_BASE} ${open ? BTN_ACTIVE : BTN_HOVER}${className ? ' ' + className : ''}`}
      style={style}
      title={title}
    >
      {children}
    </button>
  );
}

function Divider() {
  return <div style={{ width: 1, height: 20, background: 'var(--color-text-dim)', flexShrink: 0 }} />;
}

function GripIcon() {
  return (
    <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor">
      <circle cx="3" cy="2.5" r="1.2" />
      <circle cx="7" cy="2.5" r="1.2" />
      <circle cx="3" cy="7" r="1.2" />
      <circle cx="7" cy="7" r="1.2" />
      <circle cx="3" cy="11.5" r="1.2" />
      <circle cx="7" cy="11.5" r="1.2" />
    </svg>
  );
}

interface DrawingEditToolbarProps {
  contractId: string | undefined;
  /** Analysis this chart shows; only its selected drawings get the toolbar here. */
  analysisId: string | null;
  containerRef?: React.RefObject<HTMLDivElement | null>;
}

export function DrawingEditToolbar(props: DrawingEditToolbarProps) {
  const selectedIds = useStore((s) => s.selectedDrawingIds);
  if (selectedIds.length === 0) return null;
  return <DrawingEditToolbarInner key={selectedIds.join(',')} {...props} />;
}

function DrawingEditToolbarInner({
  contractId,
  analysisId,
  containerRef,
}: DrawingEditToolbarProps) {
  const selectedIds = useStore((s) => s.selectedDrawingIds);
  const drawings = useStore((s) => s.drawings);
  const updateDrawing = useStore((s) => s.updateDrawing);
  const removeDrawing = useStore((s) => s.removeDrawing);
  const removeDrawings = useStore((s) => s.removeDrawings);
  const setSelectedDrawingIds = useStore((s) => s.setSelectedDrawingIds);
  const contract = useStore((s) => s.chartPanes.find((p) => p.contract?.id === contractId)?.contract ?? null);
  const autoTickSize = contract?.tickSize ?? 0.25;

  const [showColor, setShowColor] = useState(false);
  const [showFillColor, setShowFillColor] = useState(false);
  const [showText, setShowText] = useState(false);
  const [showStroke, setShowStroke] = useState(false);
  const [showTemplate, setShowTemplate] = useState(false);
  const [showRectSettings, setShowRectSettings] = useState(false);
  const [showFrvpSettings, setShowFrvpSettings] = useState(false);
  const [showFibSettings, setShowFibSettings] = useState(false);
  const [showPositionSettings, setShowPositionSettings] = useState(false);

  const pendingDrawingSettingsOpen = useStore((s) => s.pendingDrawingSettingsOpen);
  const setPendingDrawingSettingsOpen = useStore((s) => s.setPendingDrawingSettingsOpen);

  const savedPos = useStore((s) => s.popoverPositions['toolbar-drawing-edit']);
  const setPopoverPosition = useStore((s) => s.setPopoverPosition);

  const [initialPos] = useState(() => {
    if (containerRef?.current) {
      const containerBounds = containerRef.current.getBoundingClientRect();
      if (savedPos) {
        return {
          x: Math.min(Math.max(savedPos.x, containerBounds.left), containerBounds.right - 200),
          y: Math.min(Math.max(savedPos.y, containerBounds.top), containerBounds.bottom - 40),
        };
      }
      return { x: containerBounds.left + 16, y: containerBounds.top + 16 };
    }
    if (savedPos) {
      return {
        x: Math.min(Math.max(8, savedPos.x), window.innerWidth - 200),
        y: Math.min(Math.max(8, savedPos.y), window.innerHeight - 40),
      };
    }
    return undefined;
  });

  const onDragEnd = useCallback((pos: { x: number; y: number }) => {
    setPopoverPosition('toolbar-drawing-edit', pos);
  }, [setPopoverPosition]);

  const { ref: toolbarRef, onDragMouseDown, dragStyle, isDragging } = useDraggable<HTMLDivElement>({
    initialPos,
    onDragEnd,
    bounds: containerRef as React.RefObject<HTMLElement> | undefined,
  });

  const isMulti = selectedIds.length > 1;
  const selectedId = selectedIds.length === 1 ? selectedIds[0] : null;
  const drawing = selectedId ? drawings.find((item) => item.id === selectedId && drawingAnalysisId(item) === analysisId) : null;
  const multiDrawings = isMulti ? drawings.filter((item) => selectedIds.includes(item.id) && drawingAnalysisId(item) === analysisId) : [];

  useEffect(() => {
    if (!pendingDrawingSettingsOpen) return;
    setPendingDrawingSettingsOpen(false);
    if (drawing?.type === 'frvp') {
      setShowFrvpSettings(true);
    } else if (drawing?.type === 'fib') {
      setShowFibSettings(true);
    } else if (drawing?.type === 'rect') {
      setShowRectSettings(true);
    } else if (drawing?.type === 'position') {
      setShowPositionSettings(true);
    }
  }, [pendingDrawingSettingsOpen, drawing?.type, setPendingDrawingSettingsOpen]);

  const closeAll = useCallback(() => {
    setShowColor(false);
    setShowFillColor(false);
    setShowText(false);
    setShowStroke(false);
    setShowTemplate(false);
    setShowRectSettings(false);
    setShowFrvpSettings(false);
    setShowFibSettings(false);
    setShowPositionSettings(false);
  }, []);

  // Shared analyses: a drawing this person may not change gets a "locked" note instead of edit tools
  const sharedAnalyses = useStore((s) => s.sharedAnalyses);
  const myUserId = useStore((s) => s.user?.id ?? null);
  const lockedNote = drawing && !canEditDrawing(drawing, { sharedAnalyses }, myUserId)
    ? (() => {
      const a = findShared(drawingAnalysisId(drawing), { sharedAnalyses });
      if (a?.myRole === 'viewer') return 'View only';
      const author = a?.members.find((m) => m.userId === drawing.authorId)?.email;
      return `Locked · drawn by ${author ?? 'someone else'}`;
    })()
    : null;

  if (!drawing && !isMulti) return null;
  if (isMulti && multiDrawings.length === 0) return null;

  const toolbarBaseStyle: React.CSSProperties = {
    position: 'fixed',
    zIndex: Z.TOOLBAR_EDIT,
    padding: '4px 6px',
    gap: 4,
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: RADIUS.XL,
    boxShadow: SHADOW.LG,
    ...dragStyle,
  };

  const onMouseDownToolbar = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!(e.target as HTMLElement).closest('button, input, select, textarea, [data-drag-handle]')) {
      setSelectedDrawingIds([]);
    }
  };

  const gripHandle = (
    <div
      data-drag-handle=""
      onMouseDown={onDragMouseDown}
      style={{
        cursor: isDragging ? 'grabbing' : 'grab',
        display: 'flex',
        alignItems: 'center',
        padding: '0 2px',
        color: 'var(--color-text-dim)',
        userSelect: 'none',
        flexShrink: 0,
      }}
    >
      <GripIcon />
    </div>
  );

  // Multi-selection toolbar
  if (isMulti) {
    return createPortal(
      <div
        ref={toolbarRef}
        className="flex items-center pointer-events-auto animate-toolbar-in"
        style={toolbarBaseStyle}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={onMouseDownToolbar}
      >
        {gripHandle}
        <Divider />
        <span className="text-xs text-(--color-text-muted)" style={{ padding: '0 8px' }}>
          {multiDrawings.length} selected
        </span>
        <Divider />
        <button
          onClick={() => { removeDrawings(selectedIds); setSelectedDrawingIds([]); }}
          className={`${BTN_BASE} hover:bg-(--color-border)/50 hover:text-(--color-error)`}
          title="Delete selected"
        >
          <TrashIcon size={22} />
        </button>
      </div>,
      document.body
    );
  }

  if (!drawing) return null;

  if (lockedNote) {
    return createPortal(
      <div
        ref={toolbarRef}
        className="flex items-center pointer-events-auto animate-toolbar-in"
        style={toolbarBaseStyle}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={onMouseDownToolbar}
      >
        {gripHandle}
        <Divider />
        <span className="flex items-center text-xs text-(--color-text-muted)" style={{ padding: '0 8px', gap: 6 }}>
          <LockIcon size={13} />
          {lockedNote}
        </span>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div
      ref={toolbarRef}
      className="flex items-center pointer-events-auto animate-toolbar-in"
      style={toolbarBaseStyle}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={onMouseDownToolbar}
    >
      {gripHandle}
      <Divider />
      {drawing.type === 'frvp' ? (
        <FRVPToolbarPanel
          frvp={drawing as FRVPDrawing}
          drawingId={drawing.id}
          updateDrawing={updateDrawing}
          autoTickSize={autoTickSize}
          open={showFrvpSettings}
          onOpenChange={setShowFrvpSettings}
        />
      ) : drawing.type === 'position' ? (
        // Colours are fixed (profit / risk), so the tools are side switch and settings
        <>
          <Button
            onClick={() => { closeAll(); updateDrawing(drawing.id, flipPosition(drawing, autoTickSize)); }}
            title={drawing.side === 'long' ? 'Switch to short' : 'Switch to long'}
            className="h-8"
            style={{
              border: 'none',
              padding: '0 8px',
              minWidth: 52,
              fontSize: 13,
              color: drawing.side === 'long' ? 'var(--color-buy)' : 'var(--color-sell)',
            }}
          >
            {drawing.side === 'long' ? 'Long' : 'Short'}
          </Button>
          <Divider />
          <div className="relative">
            <PopoverToggleButton
              open={showPositionSettings}
              onToggle={() => setShowPositionSettings(!showPositionSettings)}
              title="Position settings"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <polygon points="8,1 13.66,4.25 13.66,11.75 8,15 2.34,11.75 2.34,4.25" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" fill="none" />
                <circle cx="8" cy="8" r="2.5" stroke="currentColor" strokeWidth="1.3" fill="none" />
              </svg>
            </PopoverToggleButton>
            {showPositionSettings && (
              <PositionSettingsPopover
                position={drawing}
                drawingId={drawing.id}
                updateDrawing={updateDrawing}
                tickSize={autoTickSize}
                onClose={() => setShowPositionSettings(false)}
              />
            )}
          </div>
        </>
      ) : (
        <>
          {/* Color picker — pencil for most, bucket for fib (controls fill/lines via master color) */}
          <div className="relative">
            <PopoverToggleButton
              open={showColor}
              onToggle={() => { const nextOpen = !showColor; closeAll(); setShowColor(nextOpen); }}
              title="Color"
            >
              {drawing.type === 'fib' ? (
                <svg width="20" height="20" viewBox="0 0 20 20" shapeRendering="geometricPrecision" fill="none">
                  <path stroke="currentColor" d="M13.5 6.5l-3-3-7 7 7.59 7.59a2 2 0 0 0 2.82 0l4.18-4.18a2 2 0 0 0 0-2.82L13.5 6.5zm0 0v-4a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v6" />
                  <path fill="currentColor" d="M0 16.5C0 15 2.5 12 2.5 12S5 15 5 16.5 4 19 2.5 19 0 18 0 16.5z" />
                  <circle fill="currentColor" cx="9.5" cy="9.5" r="1.5" />
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 16 16" shapeRendering="geometricPrecision" fill="currentColor">
                  <path d="M10.62.72a2.47 2.47 0 0 1 3.5 0l1.16 1.16c.96.97.96 2.54 0 3.5l-.58.58-8.9 8.9-1 1-.14.14H0v-4.65l.14-.15 1-1 8.9-8.9.58-.58Zm2.8.7a1.48 1.48 0 0 0-2.1 0l-.23.23 3.26 3.26.23-.23c.58-.58.58-1.52 0-2.1l-1.16-1.16Zm.23 4.2-3.26-3.27-8.2 8.2 3.25 3.27 8.2-8.2Zm-8.9 8.9-3.27-3.26-.5.5V15h3.27l.5-.5Z" />
                </svg>
              )}
              <div style={{
                position: 'absolute', bottom: 4, right: 4,
                width: 8, height: 8, borderRadius: RADIUS.CIRCLE,
                background: drawing.color, border: '1px solid var(--color-border)',
              }} />
            </PopoverToggleButton>
            {showColor && (
              <div style={{ position: 'absolute', top: '100%', left: 0, marginTop: 4, zIndex: Z.DROPDOWN }}>
                <ColorPopover
                  current={drawing.color}
                  onChange={(color) => updateDrawing(drawing.id, { color })}
                  onClose={() => setShowColor(false)}
                />
              </div>
            )}
          </div>

          {/* Fill color (rect & oval) */}
          {(drawing.type === 'rect' || drawing.type === 'oval') && (
            <>
              <Divider />
              <div className="relative">
                <PopoverToggleButton
                  open={showFillColor}
                  onToggle={() => { const nextOpen = !showFillColor; closeAll(); setShowFillColor(nextOpen); }}
                  title="Fill color"
                >
                  <svg width="20" height="20" viewBox="0 0 20 20" shapeRendering="geometricPrecision" fill="none">
                    <path stroke="currentColor" d="M13.5 6.5l-3-3-7 7 7.59 7.59a2 2 0 0 0 2.82 0l4.18-4.18a2 2 0 0 0 0-2.82L13.5 6.5zm0 0v-4a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v6" />
                    <path fill="currentColor" d="M0 16.5C0 15 2.5 12 2.5 12S5 15 5 16.5 4 19 2.5 19 0 18 0 16.5z" />
                    <circle fill="currentColor" cx="9.5" cy="9.5" r="1.5" />
                  </svg>
                  <div style={{
                    position: 'absolute', bottom: 4, right: 4,
                    width: 8, height: 8, borderRadius: RADIUS.CIRCLE,
                    background: (drawing as any).fillColor || 'transparent',
                    border: '1px solid var(--color-border)',
                  }} />
                </PopoverToggleButton>
                {showFillColor && (
                  <div style={{ position: 'absolute', top: '100%', left: 0, marginTop: 4, zIndex: Z.DROPDOWN }}>
                    <ColorPopover
                      current={(drawing as any).fillColor || 'rgba(255,152,0,0.15)'}
                      onChange={(color) => updateDrawing(drawing.id, { fillColor: color } as Partial<Drawing>)}
                      onClose={() => setShowFillColor(false)}
                    />
                  </div>
                )}
              </div>
            </>
          )}

          {/* Text (not shown for freedraw or fib) */}
          {drawing.type !== 'freedraw' && drawing.type !== 'fib' && (
            <>
              <Divider />
              <div className="relative">
                <PopoverToggleButton
                  open={showText}
                  onToggle={() => { const nextOpen = !showText; closeAll(); setShowText(nextOpen); }}
                  title="Text"
                >
                  <svg width="14" height="16" viewBox="0 0 13 15" shapeRendering="geometricPrecision" fill="none">
                    <path stroke="currentColor" d="M4 14.5h2.5m2.5 0H6.5m0 0V.5m0 0h-5a1 1 0 0 0-1 1V4m6-3.5h5a1 1 0 0 1 1 1V4" />
                  </svg>
                  <div style={{
                    position: 'absolute', bottom: 4, right: 4,
                    width: 8, height: 8, borderRadius: RADIUS.CIRCLE,
                    background: drawing.text?.color ?? '#ffffff', border: '1px solid var(--color-border)',
                  }} />
                </PopoverToggleButton>
                {showText && (
                  <TextPopover
                    drawing={drawing}
                    onUpdate={(patch) => updateDrawing(drawing.id, patch)}
                    onClose={() => setShowText(false)}
                  />
                )}
              </div>
            </>
          )}

          <Divider />

          {/* Stroke width / style */}
          <div className="relative">
            <PopoverToggleButton
              open={showStroke}
              onToggle={() => { const nextOpen = !showStroke; closeAll(); setShowStroke(nextOpen); }}
              className="!w-auto"
              style={{ padding: '0 8px', gap: 6 }}
              title="Line style"
            >
              <LinePreview width={drawing.strokeWidth} style={(drawing as { lineStyle?: LineStyle }).lineStyle ?? 'solid'} />
              <span style={{ fontSize: 13, fontWeight: 500 }}>{drawing.strokeWidth}px</span>
            </PopoverToggleButton>
            {showStroke && (
              <StrokePopover
                currentWidth={drawing.strokeWidth}
                currentStyle={(drawing as { lineStyle?: LineStyle }).lineStyle ?? 'solid'}
                onChange={(patch) => updateDrawing(drawing.id, patch)}
                onClose={() => setShowStroke(false)}
              />
            )}
          </div>

          {/* Extend left toggle (hline only) */}
          {drawing.type === 'hline' && (
            <>
              <Divider />
              <button
                onClick={() => updateDrawing(drawing.id, { extendLeft: drawing.extendLeft === false ? true : false })}
                className={`${BTN_BASE} ${drawing.extendLeft === false ? BTN_ACTIVE : BTN_HOVER}`}
                title={drawing.extendLeft === false ? 'Extend to full width' : 'Start from click point'}
              >
                {drawing.extendLeft === false ? (
                  <svg width="22" height="22" viewBox="0 0 28 28" shapeRendering="geometricPrecision" fill="currentColor" fillRule="nonzero">
                    <path d="M4 15h8.5v-1h-8.5zM16.5 15h8.5v-1h-8.5z" />
                    <path d="M14.5 16c.828 0 1.5-.672 1.5-1.5s-.672-1.5-1.5-1.5-1.5.672-1.5 1.5.672 1.5 1.5 1.5zm0 1c-1.381 0-2.5-1.119-2.5-2.5s1.119-2.5 2.5-2.5 2.5 1.119 2.5 2.5-1.119 2.5-2.5 2.5z" />
                  </svg>
                ) : (
                  <svg width="22" height="22" viewBox="0 0 28 28" shapeRendering="geometricPrecision" fill="currentColor" fillRule="nonzero">
                    <path d="M8.5 15h16.5v-1h-16.5z" />
                    <path d="M6.5 16c.828 0 1.5-.672 1.5-1.5s-.672-1.5-1.5-1.5-1.5.672-1.5 1.5.672 1.5 1.5 1.5zm0 1c-1.381 0-2.5-1.119-2.5-2.5s1.119-2.5 2.5-2.5 2.5 1.119 2.5 2.5-1.119 2.5-2.5 2.5z" />
                  </svg>
                )}
              </button>
            </>
          )}

          {/* Template dropdown (hline only) */}
          {drawing.type === 'hline' && (
            <>
              <Divider />
              <div className="relative">
                <PopoverToggleButton
                  open={showTemplate}
                  onToggle={() => { const nextOpen = !showTemplate; closeAll(); setShowTemplate(nextOpen); }}
                  className="!w-auto"
                  style={{ padding: '0 8px', gap: 4, fontSize: 11, fontWeight: 500 }}
                  title="Template"
                >
                  <span>Template</span>
                  <svg width="8" height="8" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5"
                    style={{ transform: showTemplate ? 'rotate(180deg)' : 'none', transition: 'transform var(--transition-fast)' }}
                  >
                    <path d="M2.5 4L5 6.5L7.5 4" />
                  </svg>
                </PopoverToggleButton>
                {showTemplate && (
                  <TemplatePopover
                    drawing={drawing}
                    onApply={(t: HLineTemplate) => updateDrawing(drawing.id, { color: t.color, strokeWidth: t.strokeWidth, lineStyle: t.lineStyle ?? 'solid', text: t.text })}
                    onClose={() => setShowTemplate(false)}
                  />
                )}
              </div>
            </>
          )}

          {/* Rect settings */}
          {drawing.type === 'rect' && (
            <>
              <Divider />
              <div className="relative">
                <PopoverToggleButton
                  open={showRectSettings}
                  onToggle={() => { const nextOpen = !showRectSettings; closeAll(); if (nextOpen) setShowRectSettings(true); }}
                  title="Rectangle settings"
                >
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                    <polygon points="8,1 13.66,4.25 13.66,11.75 8,15 2.34,11.75 2.34,4.25" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" fill="none" />
                    <circle cx="8" cy="8" r="2.5" stroke="currentColor" strokeWidth="1.3" fill="none" />
                  </svg>
                </PopoverToggleButton>
                {showRectSettings && (
                  <RectSettingsPopover
                    drawing={drawing as RectDrawing}
                    onUpdate={(patch) => updateDrawing(drawing.id, patch as Partial<Drawing>)}
                    onClose={() => setShowRectSettings(false)}
                  />
                )}
              </div>
            </>
          )}

          {/* Fib settings */}
          {drawing.type === 'fib' && (
            <>
              <Divider />
              <FibToolbarPanel
                fib={drawing as FibDrawing}
                drawingId={drawing.id}
                updateDrawing={updateDrawing}
                open={showFibSettings}
                onOpenChange={(v) => { if (v) { closeAll(); setShowFibSettings(true); } else { setShowFibSettings(false); } }}
              />
            </>
          )}
        </>
      )}

      <Divider />

      {/* Delete */}
      <button
        onClick={() => { removeDrawing(drawing.id); setSelectedDrawingIds([]); }}
        className={`${BTN_BASE} hover:bg-(--color-border)/50 hover:text-(--color-error)`}
        title="Delete"
      >
        <TrashIcon size={22} />
      </button>
    </div>,
    document.body
  );
}

