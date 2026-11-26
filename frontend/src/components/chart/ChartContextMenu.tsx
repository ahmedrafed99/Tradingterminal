import { useRef, useEffect, useState } from 'react';
import type { Timeframe } from '../../store/useStore';
import { TimeframePicker } from './TimeframePicker';
import { SHADOW, Z, RADIUS } from '../../constants/layout';
import { MenuItem } from '../shared/MenuItem';
import { AlarmClockIcon } from '../icons/AlarmClockIcon';
import { CandlesIcon } from '../icons/CandlesIcon';

/** "Create alert" row — present only when the chart's instrument supports alerts. */
export interface ChartMenuAlert {
  /** Formatted price at the cursor. */
  priceText: string;
  /** Open the "Create alert" modal prefilled with this price. */
  onOpen: () => void;
}

interface Props {
  x: number;
  y: number;
  /** Null when the click wasn't on a candle — hides "Open bar in timeframe". */
  candleSeconds: number | null;
  onSelectTimeframe: (tf: Timeframe) => void;
  alert?: ChartMenuAlert;
  onClose: () => void;
}

const SUBMENU_CLOSE_MS = 120;

const PANEL_STYLE: React.CSSProperties = {
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border)',
  borderRadius: RADIUS.LG,
  boxShadow: SHADOW.MD,
};

export function ChartContextMenu({ x, y, candleSeconds, onSelectTimeframe, alert, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [drillOpen, setDrillOpen] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(closeTimer.current), []);

  useEffect(() => {
    function handleMouseDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [onClose]);

  // Hover-to-open submenu with a short close delay (so the pointer can cross the gap).
  const enterDrill = () => { clearTimeout(closeTimer.current); setDrillOpen(true); };
  const leaveDrill = () => {
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setDrillOpen(false), SUBMENU_CLOSE_MS);
  };

  // Adjust position so menu (and its submenu) don't overflow the viewport
  const adjustedX = Math.min(x, window.innerWidth - 340);
  const adjustedY = Math.min(y, window.innerHeight - (alert ? 100 : 60));

  return (
    <div
      ref={ref}
      style={{ ...PANEL_STYLE, position: 'fixed', left: adjustedX, top: adjustedY, zIndex: Z.DROPDOWN + 10, padding: '4px 0', minWidth: 200 }}
    >
      {alert && (
        <MenuItem icon={<AlarmClockIcon />} onClick={() => { alert.onOpen(); onClose(); }}>
          <span className="flex items-center justify-between gap-3">
            <span>Create alert</span>
            <span className="text-xs text-(--color-text-dim) tabular-nums">{alert.priceText}</span>
          </span>
        </MenuItem>
      )}

      {alert && candleSeconds != null && <div className="border-t border-(--color-border) my-1" />}

      {candleSeconds != null && (
        <div className="relative" onMouseEnter={enterDrill} onMouseLeave={leaveDrill}>
          <MenuItem hasSubmenu icon={<CandlesIcon />}>Open bar in timeframe</MenuItem>

          {drillOpen && (
            <div
              onMouseEnter={enterDrill}
              onMouseLeave={leaveDrill}
              style={{ ...PANEL_STYLE, position: 'absolute', top: 0, left: '100%', minWidth: 120, padding: '4px 0', zIndex: Z.DROPDOWN + 11 }}
            >
              <TimeframePicker
                maxSeconds={candleSeconds}
                onSelect={(tf) => { onSelectTimeframe(tf); onClose(); }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
