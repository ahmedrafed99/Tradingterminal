import { ChevronRight } from '../icons/ChevronRight';
import { OPTION_SELECTED_BG, OPTION_HOVER } from '../../constants/styles';

/** Icon size + stroke weight inside menu rows (overrides the icon's own stroke-width). */
const MENU_ICON_CLASS = '[&_svg]:size-4 [&_svg]:stroke-[1.75]';

interface MenuItemProps {
  onClick?: () => void;
  icon?: React.ReactNode;
  children: React.ReactNode;
  disabled?: boolean;
  /** Current choice in a menu of options: grey row (colour the label with SELECTED_TEXT) */
  selected?: boolean;
  danger?: boolean;
  /** Show right-chevron indicator for submenus */
  hasSubmenu?: boolean;
  /** Muted text on the right, e.g. a keyboard shortcut */
  hint?: React.ReactNode;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

/**
 * Standard menu row: inset rounded, 8px 12px padding, icon + label layout.
 * Must be placed inside a Popover (or any container with py-1 vertical padding).
 */
export function MenuItem({ onClick, icon, children, disabled, selected = false, danger, hasSubmenu, hint, onMouseEnter, onMouseLeave }: MenuItemProps) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className={`flex items-center gap-2.5 text-left font-medium transition-colors rounded-md
        ${selected && !onClick ? 'cursor-default' : 'cursor-pointer'}
        ${danger
          ? 'text-(--color-error) hover:bg-red-500/10'
          : `text-(--color-text) ${selected ? OPTION_SELECTED_BG : OPTION_HOVER}`}
        ${disabled ? 'opacity-40 pointer-events-none' : ''}
      `}
      style={{ padding: '8px 12px', width: 'calc(100% - 8px)', margin: '0 4px', display: 'flex', fontSize: 'var(--font-size-overlay)' }}
    >
      {icon && (
        // Normalises any icon to the label's look: same color, 16px, uniform line weight.
        <span className={`shrink-0 ${MENU_ICON_CLASS}`} style={{ width: 16, height: 16, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {icon}
        </span>
      )}
      <span className="flex-1">{children}</span>
      {hint != null && <span className="shrink-0 ml-4 text-xs font-normal text-(--color-text-muted)">{hint}</span>}
      {hasSubmenu && <ChevronRight size={12} className="shrink-0 ml-2" />}
    </button>
  );
}