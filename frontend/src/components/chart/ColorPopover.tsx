import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../../store/useStore';
import { RADIUS, SHADOW, Z } from '../../constants/layout';
import { SpinnerInput } from '../SpinnerInput';
import { Button } from '../shared/Button';
import { LINE_STYLE_DEFS } from './toolbar/lineStyleDefs';
import { LinePreview } from './toolbar/LinePreview';
import { STROKE_WIDTH_OPTIONS, type LineStyle, type StrokeWidth } from '../../types/drawing';

// 10-column palette matching standard design-tool layout
export const COLOR_PALETTE = [
  // Row 1 — grayscale
  ['#f2f2f2', '#e6e6e6', '#cccccc', '#b3b3b3', '#808080', '#666666', '#4d4d4d', '#333333', '#1a1a1a', '#000000'],
  // Row 2 — bright
  ['#ff4d4f', '#ffa500', '#ffd84d', '#a6e22e', '#1abc9c', '#00bbd4', '#4c6ef5', '#7b61ff', '#9c27b0', '#e91e63'],
  // Row 3 — light pastels
  ['#f8c8c8', '#f5deb3', '#f0e6b6', '#e8f5c8', '#cdefe3', '#c8f1f5', '#d6e4ff', '#e0d4ff', '#e8c6f0', '#f5c6d6'],
  // Row 4 — soft tones
  ['#f28b82', '#f6c26b', '#f8e71c', '#b7e778', '#48c9b0', '#4dd0e1', '#82b1ff', '#b39dff', '#ce93d8', '#f06292'],
  // Row 5 — medium tones
  ['#e57373', '#ffb74d', '#fff176', '#aed581', '#26a69a', '#26c6da', '#64b5f6', '#9575cd', '#ba68c8', '#ec407a'],
  // Row 6 — strong tones
  ['#d32f2f', '#f57c00', '#fbc02d', '#7cb342', '#00897b', '#00acc1', '#3949ab', '#5e35b1', '#8e24aa', '#c2185b'],
  // Row 7 — dark tones
  ['#b71c1c', '#e65100', '#f9a825', '#2e7d32', '#004d40', '#006064', '#1a237e', '#311b92', '#4a148c', '#880e4f'],
  // Row 8 — deepest tones
  ['#7f0000', '#bf360c', '#c68400', '#1b5e20', '#003330', '#004d50', '#0d1642', '#1a0e5b', '#2c0b3f', '#560027'],
];

// ---------------------------------------------------------------------------
// Color ↔ rgba helpers
// ---------------------------------------------------------------------------

/** Parse hex (#rrggbb) to {r, g, b} */
function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const hexColor = hex.replace('#', '');
  return {
    r: parseInt(hexColor.slice(0, 2), 16),
    g: parseInt(hexColor.slice(2, 4), 16),
    b: parseInt(hexColor.slice(4, 6), 16),
  };
}

/** Parse an rgba(...) or hex string → { hex, opacity 0-100 } */
export function parseColorWithOpacity(color: string): { hex: string; opacity: number } {
  const rgbaMatch = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)/);
  if (rgbaMatch) {
    const red = parseInt(rgbaMatch[1]);
    const green = parseInt(rgbaMatch[2]);
    const blue = parseInt(rgbaMatch[3]);
    const alpha = rgbaMatch[4] !== undefined ? parseFloat(rgbaMatch[4]) : 1;
    const hex = '#' + [red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('');
    return { hex, opacity: Math.round(alpha * 100) };
  }
  // Already hex
  if (color.startsWith('#')) {
    return { hex: color, opacity: 100 };
  }
  return { hex: '#ff9800', opacity: 100 };
}

/** Combine hex + opacity (0-100) → rgba() string */
export function toRgba(hex: string, opacity: number): string {
  const { r: red, g: green, b: blue } = hexToRgb(hex);
  const alphaValue = Math.round(opacity) / 100;
  return `rgba(${red}, ${green}, ${blue}, ${alphaValue})`;
}

// ---------------------------------------------------------------------------
// Opacity slider
// ---------------------------------------------------------------------------
export function OpacitySlider({
  hex,
  opacity,
  onChange,
}: {
  hex: string;
  opacity: number;
  onChange: (opacity: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);

  // Checkerboard + color gradient for the track
  const { r, g, b } = hexToRgb(hex);
  const gradientStyle = {
    background: `linear-gradient(to right, rgba(${r},${g},${b},0), rgba(${r},${g},${b},1))`,
  };

  return (
    <div style={{ marginTop: 8 }}>
      <div className="flex items-center" style={{ gap: 8 }}>
        <span style={{ color: 'var(--color-text-muted)', fontSize: 13, flexShrink: 0, width: 44 }}>
          Opacity
        </span>
        {/* Track */}
        <div
          ref={trackRef}
          style={{
            flex: 1,
            height: 16,
            borderRadius: RADIUS.XL,
            position: 'relative',
            cursor: 'pointer',
            // checkerboard behind the gradient
            background: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
          }}
          onMouseDown={(e) => {
            e.preventDefault();
            const track = trackRef.current;
            if (!track) return;
            const update = (ev: MouseEvent) => {
              const rect = track.getBoundingClientRect();
              const pct = Math.max(0, Math.min(100, ((ev.clientX - rect.left) / rect.width) * 100));
              onChange(Math.round(pct));
            };
            update(e.nativeEvent);
            const onMove = (ev: MouseEvent) => { ev.preventDefault(); update(ev); };
            const onUp = () => {
              window.removeEventListener('mousemove', onMove);
              window.removeEventListener('mouseup', onUp);
            };
            window.addEventListener('mousemove', onMove);
            window.addEventListener('mouseup', onUp);
          }}
        >
          {/* Color gradient overlay */}
          <div
            style={{
              ...gradientStyle,
              position: 'absolute',
              inset: 0,
              borderRadius: RADIUS.XL,
              pointerEvents: 'none',
            }}
          />
          {/* Thumb */}
          <div
            style={{
              position: 'absolute',
              top: -1,
              left: `${opacity}%`,
              transform: 'translateX(-50%)',
              width: 18,
              height: 18,
              borderRadius: RADIUS.CIRCLE,
              background: 'var(--color-text-bright)',
              border: '2px solid var(--color-border)',
              boxShadow: SHADOW.SM,
              pointerEvents: 'none',
            }}
          />
        </div>
        {/* Percentage label */}
        <SpinnerInput
          value={opacity}
          onChange={onChange}
          min={0}
          max={100}
          step={1}
          inputWidth={40}
          height={24}
        />
      </div>
    </div>
  );
}

export function ColorSwatch({ color, current, onClick }: { color: string; current: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      style={{
        width: 24,
        height: 24,
        background: color,
        borderRadius: RADIUS.MD,
        border: color === current ? '2px solid #fff' : '1px solid var(--color-border)',
        cursor: 'pointer',
        boxShadow: color === current ? SHADOW.ring('var(--color-surface)') : 'none',
      }}
    />
  );
}

const LINE_PREVIEW_W = 28;

/** Optional line controls under the colours: thickness and style (same options as drawings). */
export interface LineChoice {
  strokeWidth: StrokeWidth;
  lineStyle: LineStyle;
  onChange: (patch: { strokeWidth?: StrokeWidth; lineStyle?: LineStyle }) => void;
}

function LineControls({ color, line }: { color: string; line: LineChoice }) {
  const choice = (active: boolean) =>
    `flex-1 border-none! ${active ? 'bg-(--color-hover-row)!' : 'hover:bg-(--color-hover-soft)!'}`;
  return (
    <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
      {[
        { label: 'Thickness', items: STROKE_WIDTH_OPTIONS.map((w) => ({ key: String(w), active: line.strokeWidth === w, title: `${w}px`, onClick: () => line.onChange({ strokeWidth: w }), preview: <LinePreview color={color} width={w} style="solid" length={LINE_PREVIEW_W} /> })) },
        { label: 'Line style', items: LINE_STYLE_DEFS.map((d) => ({ key: d.style, active: line.lineStyle === d.style, title: d.label, onClick: () => line.onChange({ lineStyle: d.style }), preview: <LinePreview color={color} width={2} style={d.style} length={LINE_PREVIEW_W} /> })) },
      ].map((row) => (
        <div key={row.label} className="flex items-center" style={{ gap: 8 }}>
          <span style={{ color: 'var(--color-text-muted)', fontSize: 13, flexShrink: 0, width: 72 }}>{row.label}</span>
          <div className="flex flex-1" style={{ gap: 3 }}>
            {row.items.map((it) => (
              <Button key={it.key} variant="ghost" title={it.title} className={choice(it.active)} style={{ padding: '6px 0', borderRadius: RADIUS.MD }} onClick={it.onClick}>
                {it.preview}
              </Button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ColorSwatchButton({
  color,
  onChange,
  disabled,
  line,
}: {
  color: string;
  onChange: (c: string) => void;
  disabled?: boolean;
  /** Also pick line thickness / dash; the button then previews the line next to the colour. */
  line?: LineChoice;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number } | null>(null);

  // Close picker on any mousedown outside the picker panel or the swatch button.
  // Intentionally ignores data-ignore-click-outside so clicks anywhere inside
  // the parent Popover (which has that attribute) still close the color picker.
  useEffect(() => {
    if (!open) return;
    function handler(e: MouseEvent) {
      if (pickerRef.current?.contains(e.target as Node)) return;
      if (ref.current?.contains(e.target as Node)) return; // swatch button — toggle handles it
      setOpen(false);
    }
    document.addEventListener('mousedown', handler, true);
    return () => document.removeEventListener('mousedown', handler, true);
  }, [open]);

  const computePos = () => {
    if (!ref.current) return;
    const popoverW = 290;
    const popoverH = 330;
    const triggerRect = ref.current.getBoundingClientRect();
    const left = Math.min(triggerRect.left, window.innerWidth - popoverW - 8);
    const opensAbove = triggerRect.bottom + 4 + popoverH > window.innerHeight;
    const next = opensAbove
      ? { bottom: window.innerHeight - triggerRect.top + 4, left }
      : { top: triggerRect.bottom + 4, left };
    setPos((prev) => {
      if (prev) {
        const topEq = Math.abs((prev.top ?? 0) - (next.top ?? 0)) < 0.5;
        const botEq = Math.abs((prev.bottom ?? 0) - (next.bottom ?? 0)) < 0.5;
        const leftEq = Math.abs(prev.left - next.left) < 0.5;
        if (topEq && botEq && leftEq) return prev;
      }
      return next;
    });
  };

  // Recompute position on scroll/resize while open
  useEffect(() => {
    if (!open) return;
    const refresh = () => computePos();
    window.addEventListener('resize', refresh);
    window.addEventListener('scroll', refresh, true);
    return () => {
      window.removeEventListener('resize', refresh);
      window.removeEventListener('scroll', refresh, true);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center' }}>
      <button
        ref={ref}
        data-ignore-click-outside=""
        onClick={() => {
          if (disabled) return;
          if (!open) computePos(); // compute synchronously before state flip
          setOpen((v) => !v);
        }}
        className="focus:outline-none focus:ring-0"
        style={{
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          padding: 4, borderRadius: RADIUS.XL,
          border: '1px solid var(--color-border)',
          background: 'transparent',
          cursor: disabled ? 'default' : 'pointer',
          opacity: disabled ? 0.4 : 1,
          transition: 'opacity var(--transition-fast), border-color var(--transition-fast)',
        }}
        onMouseEnter={(e) => { if (!disabled) e.currentTarget.style.borderColor = 'var(--color-text-dim)'; }}
        onMouseLeave={(e) => { if (!disabled) e.currentTarget.style.borderColor = 'var(--color-border)'; }}
      >
        <span style={{ display: 'block', width: 24, height: 24, borderRadius: RADIUS.LG, background: color }} />
        {line && (
          <span style={{ margin: '0 6px 0 8px' }}>
            <LinePreview color={color} width={line.strokeWidth} style={line.lineStyle} length={LINE_PREVIEW_W} />
          </span>
        )}
      </button>
      {open && !disabled && pos && createPortal(
        <div
          ref={pickerRef}
          data-ignore-click-outside=""
          style={{ position: 'fixed', top: pos.top, bottom: pos.bottom, left: pos.left, zIndex: Z.TOAST }}
        >
          <ColorPopover current={color} onChange={onChange} onClose={() => setOpen(false)} line={line} />
        </div>,
        document.body
      )}
    </div>
  );
}

export function ColorPopover({
  current,
  onChange,
  onClose: _onClose, // part of the popover contract; outside-click is handled by the caller
  line,
}: {
  current: string;
  onChange: (color: string) => void;
  onClose: () => void;
  line?: LineChoice;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const customInputRef = useRef<HTMLInputElement>(null);
  const customColors = useStore((s) => s.customColors);
  const addCustomColor = useStore((s) => s.addCustomColor);
  const removeCustomColor = useStore((s) => s.removeCustomColor);
  const parsed = parseColorWithOpacity(current);
  const [localOpacity, setLocalOpacity] = useState(parsed.opacity);

  // Sync opacity when current color changes externally
  useEffect(() => {
    setLocalOpacity(parseColorWithOpacity(current).opacity);
  }, [current]);

  const handleColorChange = (hex: string) => {
    onChange(toRgba(hex, localOpacity));
  };

  const handleOpacityChange = (op: number) => {
    setLocalOpacity(op);
    onChange(toRgba(parsed.hex, op));
  };

  // Save custom color only on final selection (native 'change'), not during drag
  useEffect(() => {
    const input = customInputRef.current;
    if (!input) return;
    const handler = () => addCustomColor(input.value);
    input.addEventListener('change', handler);
    return () => input.removeEventListener('change', handler);
  }, [addCustomColor]);

  return (
    <div
      ref={ref}
      className="bg-(--color-surface) border border-(--color-border) rounded-lg shadow-lg"
      style={{ zIndex: Z.DROPDOWN, padding: 10, width: 290 }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Color palette grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(10, 1fr)', gap: 3, marginBottom: customColors.length > 0 ? 4 : 8 }}>
        {COLOR_PALETTE.flat().map((c, i) => (
          <ColorSwatch key={`${c}-${i}`} color={c} current={parsed.hex} onClick={() => handleColorChange(c)} />
        ))}
      </div>

      {/* Custom colors row */}
      {customColors.length > 0 && (
        <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap', marginBottom: 8 }}>
          {customColors.map((c, i) => (
            <div key={`custom-${c}-${i}`} className="relative group">
              <ColorSwatch color={c} current={parsed.hex} onClick={() => handleColorChange(c)} />
              <button
                onClick={(e) => { e.stopPropagation(); removeCustomColor(i); }}
                className="absolute opacity-0 group-hover:opacity-100"
                style={{
                  top: -4, right: -4, width: 12, height: 12,
                  borderRadius: RADIUS.CIRCLE, background: '#000', border: '1px solid var(--color-border)',
                  color: 'var(--color-text-muted)', fontSize: 8, lineHeight: '10px',
                  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  transition: 'opacity var(--transition-fast)',
                }}
              >
                &times;
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Custom color "+" button */}
      <button
        onClick={() => customInputRef.current?.click()}
        style={{
          width: 24,
          height: 24,
          borderRadius: RADIUS.MD,
          border: '1px dashed var(--color-border)',
          background: 'transparent',
          color: 'var(--color-text-muted)',
          fontSize: 14,
          lineHeight: '22px',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        +
      </button>
      <input
        ref={customInputRef}
        type="color"
        value={parsed.hex}
        onChange={(e) => handleColorChange(e.target.value)}
        style={{ position: 'absolute', opacity: 0, pointerEvents: 'none' }}
      />

      {/* Opacity slider */}
      <OpacitySlider
        hex={parsed.hex}
        opacity={localOpacity}
        onChange={handleOpacityChange}
      />

      {line && <LineControls color={current} line={line} />}
    </div>
  );
}
