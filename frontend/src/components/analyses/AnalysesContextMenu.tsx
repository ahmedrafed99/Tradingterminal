import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useClickOutside } from '../../hooks/useClickOutside';
import { Dropdown } from '../shared/Dropdown';
import { MenuItem } from '../shared/MenuItem';
import { PlusIcon } from '../icons/PlusIcon';
import { FolderPlusIcon } from '../icons/FolderPlusIcon';

const MENU_WIDTH = 180;
const ITEM_HEIGHT = 36;
const MENU_PADDING = 6;
const EDGE_GAP = 8;

/** Right-click menu of the Analyses panel. Items without a handler aren't shown. */
export function AnalysesContextMenu({ x, y, onNewAnalysis, onNewFolder, onClose }: {
  x: number;
  y: number;
  onNewAnalysis?: () => void;
  onNewFolder?: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, true, onClose);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const items = [
    { label: 'New analysis', icon: <PlusIcon />, run: onNewAnalysis },
    { label: 'New folder', icon: <FolderPlusIcon />, run: onNewFolder },
  ].filter((i) => i.run);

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
          <MenuItem key={i.label} icon={i.icon} onClick={() => { onClose(); i.run?.(); }}>{i.label}</MenuItem>
        ))}
      </div>
    </Dropdown>,
    document.body,
  );
}
