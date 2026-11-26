import { useRef, useEffect } from 'react';
import { RADIUS, SHADOW, Z } from '../../constants/layout';
import { MenuItem } from '../shared/MenuItem';
import { CalendarGoToIcon } from '../icons/CalendarGoToIcon';

interface Props {
  x: number;
  y: number; // top of the time scale row (viewport-relative)
  onGoTo: () => void;
  onClose: () => void;
}

export function ChartTimeScaleContextMenu({ x, y, onGoTo, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleMouseDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  // Menu always anchors its bottom to the top of the time scale row.
  // Clamp X so it stays in viewport.
  const menuWidth = 168;
  const left = Math.min(x, window.innerWidth - menuWidth - 4);
  const bottom = window.innerHeight - y;

  return (
    <div
      ref={ref}
      style={{
        position: 'fixed',
        left,
        bottom,
        zIndex: Z.DROPDOWN + 10,
        minWidth: menuWidth,
        background: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: RADIUS.LG,
        padding: '4px 0',
        boxShadow: SHADOW.MD,
      }}
    >
      <MenuItem
        onClick={() => { onGoTo(); onClose(); }}
        icon={<CalendarGoToIcon />}
      >
        Go to...
      </MenuItem>
    </div>
  );
}
