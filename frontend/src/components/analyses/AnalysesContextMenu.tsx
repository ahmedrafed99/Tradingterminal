import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useClickOutside } from '../../hooks/useClickOutside';
import { Dropdown } from '../shared/Dropdown';
import { MenuItem } from '../shared/MenuItem';

const MENU_WIDTH = 220;
const ITEM_HEIGHT = 36;
const MENU_PADDING = 6;
const EDGE_GAP = 8;

export interface ContextMenuItem {
  label: string;
  icon: React.ReactNode;
  run?: () => void;
  danger?: boolean;
  /** Divider above it. */
  separated?: boolean;
}

/** Right-click menu of the Analyses panel (list, folder or row). Items without a handler aren't shown. */
export function AnalysesContextMenu({ x, y, items: all, onClose }: {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, true, onClose);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const items = all.filter((i) => i.run);

  // Kept inside the window
  const height = items.length * ITEM_HEIGHT + MENU_PADDING * 2;
  const left = Math.max(EDGE_GAP, Math.min(x, window.innerWidth - MENU_WIDTH - EDGE_GAP));
  const top = Math.max(EDGE_GAP, Math.min(y, window.innerHeight - height - EDGE_GAP));

  return createPortal(
    <Dropdown
      ref={ref}
      minWidth={MENU_WIDTH}
      className="rounded-xl animate-dropdown-in"
      style={{ position: 'fixed', top, left, right: 'auto', marginTop: 0, padding: `${MENU_PADDING}px 0` }}
    >
      <div onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}>
        {items.map((i) => (
          <div key={i.label}>
            {i.separated && i !== items[0] && <div className="border-t border-(--color-border) my-1" />}
            <MenuItem icon={i.icon} danger={i.danger} onClick={() => { onClose(); i.run?.(); }}><span className="block truncate">{i.label}</span></MenuItem>
          </div>
        ))}
      </div>
    </Dropdown>,
    document.body,
  );
}
