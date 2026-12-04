import { useEffect, useRef, useState } from 'react';

interface SpinnerInputProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  inputWidth?: number;
  height?: number;
  fullWidth?: boolean;
  textAlign?: 'left' | 'center' | 'right';
  suffix?: string;
  /** Shown before the value, e.g. a currency sign. */
  prefix?: string;
  /** Report typed values only on blur / Enter, for values that mustn't change mid-typing. */
  commitOnBlur?: boolean;
  /** No border of its own: for use inside a field that draws one. */
  bare?: boolean;
}

const PX_PER_STEP = 2;
const DRAG_THRESHOLD = 3;

/**
 * Compact numeric input with hover-reveal up/down chevron arrows.
 * Arrows support click (±1 step) and click-drag (scrub up/down).
 * Transparent background, custom border, no native browser spinners.
 */
export function SpinnerInput({
  value,
  onChange,
  min = 0,
  max = Infinity,
  step = 1,
  decimals,
  inputWidth = 44,
  height = 26,
  fullWidth = false,
  textAlign = 'center',
  suffix,
  prefix,
  commitOnBlur = false,
  bare = false,
}: SpinnerInputProps) {
  const fmt = (v: number) => decimals !== undefined ? v.toFixed(decimals) : String(v);

  const [hovered, setHovered] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [inputStr, setInputStr] = useState(fmt(value));
  const valueRef = useRef(value);
  const didDragRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    valueRef.current = value;
    setInputStr(fmt(value));
  }, [value]);

  const clamp = (v: number) => Math.max(min, Math.min(max, v));

  // Round to avoid float precision artifacts (e.g. 0.618 + 0.001 = 0.6190000000000001)
  const roundStep = (v: number) => {
    if (decimals !== undefined) return parseFloat(v.toFixed(decimals));
    const d = (step.toString().split('.')[1] ?? '').length;
    return d > 0 ? parseFloat(v.toFixed(d)) : v;
  };

  const startDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const startY = e.clientY;
    const startValue = valueRef.current;
    didDragRef.current = false;

    const onMove = (me: MouseEvent) => {
      const dy = startY - me.clientY;
      if (Math.abs(dy) > DRAG_THRESHOLD) {
        if (!didDragRef.current) {
          didDragRef.current = true;
          setDragging(true);
          document.body.style.cursor = 'ns-resize';
          document.body.style.userSelect = 'none';
        }
        const steps = Math.round(dy / PX_PER_STEP);
        onChange(clamp(roundStep(startValue + steps * step)));
      }
    };

    const onUp = () => {
      setDragging(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  };

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'flex',
        alignItems: 'stretch',
        border: bare ? 'none' : '1px solid var(--color-border)',
        borderRadius: 6,
        overflow: 'hidden',
        background: 'transparent',
        height,
        flexShrink: 0,
        ...(fullWidth && { width: '100%' }),
      }}
    >
      {prefix && (
        <span
          style={{ display: 'flex', alignItems: 'center', paddingLeft: 10, color: 'var(--color-text)', fontSize: 13, pointerEvents: 'none' }}
        >
          {prefix}
        </span>
      )}
      <input
        ref={inputRef}
        type="text"
        inputMode="numeric"
        value={inputStr}
        onChange={(e) => {
          const raw = e.target.value;
          setInputStr(raw);
          const numericValue = parseFloat(raw);
          if (!commitOnBlur && !isNaN(numericValue)) onChange(clamp(numericValue));
        }}
        onKeyDown={(e) => { if (commitOnBlur && e.key === 'Enter') e.currentTarget.blur(); }}
        onBlur={() => {
          // Untouched field: nothing to report
          if (commitOnBlur && inputStr === fmt(value)) return;
          const numericValue = parseFloat(inputStr);
          const clamped = isNaN(numericValue) ? min : clamp(numericValue);
          onChange(clamped);
          setInputStr(fmt(clamped));
        }}
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          ...(suffix
            ? { flex: 'none', width: `${Math.max(2, inputStr.length) + 0.5}ch`, boxSizing: 'content-box' }
            : fullWidth
              ? { flex: 1 }
              : { width: inputWidth }),
          border: 'none',
          background: 'transparent',
          color: 'var(--color-text)',
          fontSize: 13,
          textAlign,
          padding: textAlign === 'left' ? `0 4px 0 ${prefix ? 2 : 10}px` : textAlign === 'right' ? '0 10px 0 4px' : '0 4px',
          outline: 'none',
        }}
      />
      {suffix && (
        <>
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              paddingLeft: 2,
              paddingRight: 6,
              color: 'var(--color-text)',
              fontSize: 13,
              pointerEvents: 'none',
              whiteSpace: 'nowrap',
            }}
          >
            {suffix}
          </span>
          {/* The rest of the field still puts the cursor in the value */}
          <div className="cursor-text" style={{ flex: 1 }} onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); inputRef.current?.focus(); }} />
        </>
      )}
      <div
        onMouseDown={startDrag}
        style={{
          display: 'flex',
          flexDirection: 'column',
          width: 16,
          opacity: hovered || dragging ? 1 : 0,
          transition: 'opacity 0.15s ease',
          pointerEvents: hovered || dragging ? 'auto' : 'none',
          cursor: dragging ? 'ns-resize' : 'pointer',
        }}
      >
        <button
          onClick={() => { if (!didDragRef.current) onChange(clamp(roundStep(value + step))); }}
          style={{
            flex: 1,
            border: 'none',
            background: 'transparent',
            cursor: 'inherit',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 0,
            color: 'var(--color-text-muted)',
          }}
          className="hover:bg-(--color-hover-toolbar) hover:text-(--color-text) transition-colors"
        >
          <svg width="7" height="5" viewBox="0 0 7 5" fill="currentColor">
            <path d="M3.5 0L7 5H0z" />
          </svg>
        </button>
        <button
          onClick={() => { if (!didDragRef.current) onChange(clamp(roundStep(value - step))); }}
          style={{
            flex: 1,
            border: 'none',
            background: 'transparent',
            cursor: 'inherit',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 0,
            color: 'var(--color-text-muted)',
          }}
          className="hover:bg-(--color-hover-toolbar) hover:text-(--color-text) transition-colors"
        >
          <svg width="7" height="5" viewBox="0 0 7 5" fill="currentColor">
            <path d="M3.5 5L0 0H7z" />
          </svg>
        </button>
      </div>
    </div>
  );
}
