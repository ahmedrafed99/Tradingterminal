import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { RADIUS, SHADOW, Z } from '../../constants/layout';
import { ChevronDown } from '../icons/ChevronDown';
import { SELECTED_COLOR } from '../../constants/styles';

export interface SelectOption {
  value: string;
  label: string;
}

interface CustomSelectProps {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
  title?: string;
  /** Dropdown opens upward instead of downward */
  dropUp?: boolean;
  /** CSS variable for the button background (default: --color-input) */
  bg?: string;
  /** CSS variable for the dropdown list background (default: --color-panel) */
  dropdownBg?: string;
  /** Button padding (default: '6px 10px') */
  padding?: string;
  /** Font size in px (default: 12) */
  fontSize?: number;
  /** Force dropdown to at least this width (overrides matching the button width) */
  dropdownMinWidth?: number;
  /** Per-item trailing action (e.g. delete button). Return null to skip. */
  renderItemAction?: (option: SelectOption, isActive: boolean) => React.ReactNode | null;
  /** Full row override. When non-null, replaces the entire row content (label + action). */
  renderItem?: (option: SelectOption, ctx: { active: boolean; close: () => void }) => React.ReactNode | null;
  /** Element rendered below the option list, separated by a divider. */
  footer?: React.ReactNode;
  /** Selected row look: 'orange' (app default) or 'inverted' (white bg, dark text — timeframe selector only). */
  selectedStyle?: 'orange' | 'inverted';
  /** Outline around the trigger (default true). False = plain text + caret, for toolbars. */
  bordered?: boolean;
  /** Down-arrow after the value (default true). False when the context already makes it clearly a menu. */
  showCaret?: boolean;
}

export function CustomSelect({
  value,
  options,
  onChange,
  disabled = false,
  className,
  style,
  title,
  dropUp = false,
  bg = 'var(--color-input)',
  dropdownBg = 'var(--color-surface)',
  padding: btnPadding = '6px 10px',
  fontSize: btnFontSize = 12,
  dropdownMinWidth,
  renderItemAction,
  renderItem,
  footer,
  selectedStyle = 'orange',
  bordered = true,
  showCaret = true,
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [dropPos, setDropPos] = useState<{ top: number; left: number; width: number; up: boolean } | null>(null);
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(ref, open, close);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open]);

  // Compute fixed position when opening; auto-flip upward when near bottom edge
  useEffect(() => {
    if (!open || !btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const estimatedHeight = Math.min(options.length, 8) * 32 + 8;
    const up = dropUp || (window.innerHeight - rect.bottom < estimatedHeight + 4);
    if (up) {
      setDropPos({ top: rect.top - 4, left: rect.left, width: rect.width, up: true });
    } else {
      setDropPos({ top: rect.bottom + 4, left: rect.left, width: rect.width, up: false });
    }
  }, [open, dropUp, options.length]);

  // A transformed ancestor (e.g. a centred/dragged popover) becomes the containing
  // block for position:fixed, shifting the list. Measure the real offset once the
  // list is laid out (hidden) and compensate, before it is painted visible.
  const listRef = useRef<HTMLDivElement>(null);
  const [corr, setCorr] = useState<{ dx: number; dy: number; height: number } | null>(null);
  useLayoutEffect(() => { setCorr(null); }, [dropPos, open]);
  useLayoutEffect(() => {
    if (!open || !dropPos || corr || !listRef.current) return;
    const r = listRef.current.getBoundingClientRect();
    setCorr({ dx: r.left - dropPos.left, dy: r.top - dropPos.top, height: r.height });
  }, [open, dropPos, corr]);

  const selected = options.find((o) => o.value === value);

  return (
    <div ref={ref} style={{ position: 'relative', ...style }} className={className}>
      <button
        ref={btnRef}
        onClick={() => { if (!disabled) setOpen((o) => !o); }}
        disabled={disabled}
        style={{
          width: '100%',
          background: bg,
          color: 'var(--color-text)',
          border: bordered ? '1px solid var(--color-border)' : '1px solid transparent',
          borderRadius: RADIUS.XL,
          padding: btnPadding,
          fontSize: btnFontSize,
          cursor: disabled ? 'not-allowed' : 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          transition: 'border-color var(--transition-fast)',
          opacity: disabled ? 0.5 : 1,
          textAlign: 'left',
        }}
        title={title}
        // Borderless triggers (toolbars) show the standard soft hover fill instead of a border highlight
        className={bordered ? undefined : 'hover:bg-(--color-hover-soft)!'}
        onMouseEnter={(e) => { if (!disabled && bordered) e.currentTarget.style.borderColor = 'var(--color-text-dim)'; }}
        onMouseLeave={(e) => { if (!disabled && bordered) e.currentTarget.style.borderColor = 'var(--color-border)'; }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
          {selected?.label ?? value}
        </span>
        {showCaret && <ChevronDown size={8} className={`opacity-50 shrink-0 transition-transform${open ? ' rotate-180' : ''}`} />}
      </button>
      {open && dropPos && (
        <div
          ref={listRef}
          className="border border-(--color-border) shadow-lg animate-dropdown-in scrollbar-thin"
          style={{
            zIndex: Z.DROPDOWN,
            position: 'fixed',
            top: (dropPos.up ? dropPos.top - (corr?.height ?? 0) : dropPos.top) - (corr?.dy ?? 0),
            left: dropPos.left - (corr?.dx ?? 0),
            visibility: corr ? undefined : 'hidden',
            width: Math.max(dropPos.width, dropdownMinWidth ?? 0),
            background: dropdownBg,
            boxShadow: SHADOW.LG,
            borderRadius: RADIUS.XL,
            overflow: 'hidden',
            maxHeight: options.length > 8 ? 200 : undefined,
            overflowY: options.length > 8 ? 'auto' : undefined,
            padding: '2px 0',
          }}
        >
          {options.map((o) => {
            const active = o.value === value;
            const override = renderItem?.(o, { active, close });
            const rowStyle: React.CSSProperties = {
              background: active ? (selectedStyle === 'inverted' ? 'var(--color-text)' : 'var(--color-hover-row)') : 'transparent',
              color: active ? (selectedStyle === 'inverted' ? dropdownBg : SELECTED_COLOR) : 'var(--color-text)',
              fontWeight: active ? 600 : 400,
            };
            if (override != null) {
              return (
                <div key={o.value} style={rowStyle}>{override}</div>
              );
            }
            const action = renderItemAction?.(o, active);
            if (!action) {
              return (
                <button
                  key={o.value}
                  onClick={() => { onChange(o.value); setOpen(false); }}
                  className={`w-full text-left transition-colors ${active ? '' : 'hover:bg-(--color-hover-soft)'}`}
                  style={{ padding: '6px 10px', border: 'none', cursor: 'pointer', fontSize: btnFontSize, ...rowStyle }}
                >
                  {o.label}
                </button>
              );
            }
            return (
              <div
                key={o.value}
                className={`flex items-center transition-colors ${active ? '' : 'hover:bg-(--color-hover-soft)'}`}
                style={{ fontSize: btnFontSize, ...rowStyle }}
              >
                <button
                  onClick={() => { onChange(o.value); setOpen(false); }}
                  style={{ flex: 1, textAlign: 'left', padding: '6px 10px', border: 'none', cursor: 'pointer', background: 'transparent', color: 'inherit', fontWeight: 'inherit' }}
                >
                  {o.label}
                </button>
                {action}
              </div>
            );
          })}
          {footer && (
            <>
              <div style={{ borderTop: '1px solid var(--color-border)', margin: '4px 0' }} />
              {footer}
            </>
          )}
        </div>
      )}
    </div>
  );
}
