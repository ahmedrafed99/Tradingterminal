import { useRef, useEffect, useLayoutEffect, useState } from 'react';
import type { Timeframe } from '../../store/useStore';
import { TimeframePicker } from './TimeframePicker';
import { SHADOW, Z, RADIUS } from '../../constants/layout';
import { MenuItem } from '../shared/MenuItem';
import { AlarmClockIcon } from '../icons/AlarmClockIcon';
import { CandlesIcon } from '../icons/CandlesIcon';
import { TradeMarkersMenuItem } from './TradeMarkersMenuItem';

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
  /** Instrument to offer trade markers for; null when it can't have trades. */
  tradeContractId: string | null;
  onClose: () => void;
}

const SUBMENU_CLOSE_MS = 120;

const PANEL_STYLE: React.CSSProperties = {
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border)',
  borderRadius: RADIUS.LG,
  boxShadow: SHADOW.MD,
};

export function ChartContextMenu({ x, y, candleSeconds, onSelectTimeframe, alert, tradeContractId, onClose }: Props) {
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

  // Menu's top-left sits at the cursor; only when it would overflow does it get
  // pushed back so it sticks flush to the viewport edge. Measured, not guessed.
  const [pos, setPos] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPos({
      left: Math.max(0, Math.min(x, window.innerWidth - width)),
      top: Math.max(0, Math.min(y, window.innerHeight - height)),
    });
  }, [x, y, alert, candleSeconds]);

  // Submenu opens to the left when there's no room for it on the right.
  const [drillLeft, setDrillLeft] = useState(false);
  const drillRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!drillOpen || !ref.current || !drillRef.current) return;
    const menu = ref.current.getBoundingClientRect();
    const sub = drillRef.current.getBoundingClientRect();
    setDrillLeft(menu.right + sub.width > window.innerWidth);
  }, [drillOpen, pos]);

  return (
    <div
      ref={ref}
      style={{ ...PANEL_STYLE, position: 'fixed', left: pos.left, top: pos.top, zIndex: Z.DROPDOWN + 10, padding: '4px 0', minWidth: 200 }}
    >
      {alert && (
        <MenuItem icon={<AlarmClockIcon />} onClick={() => { alert.onOpen(); onClose(); }}>
          <span className="flex items-center justify-between gap-3">
            <span>Create alert</span>
            <span className="text-xs text-(--color-text-dim) tabular-nums">{alert.priceText}</span>
          </span>
        </MenuItem>
      )}

      {tradeContractId != null && <TradeMarkersMenuItem contractId={tradeContractId} onDone={onClose} />}

      {(alert || tradeContractId != null) && candleSeconds != null && <div className="border-t border-(--color-border) my-1" />}

      {candleSeconds != null && (
        <div className="relative" onMouseEnter={enterDrill} onMouseLeave={leaveDrill}>
          <MenuItem hasSubmenu icon={<CandlesIcon />}>Open bar in timeframe</MenuItem>

          {drillOpen && (
            <div
              ref={drillRef}
              onMouseEnter={enterDrill}
              onMouseLeave={leaveDrill}
              style={{
                ...PANEL_STYLE, position: 'absolute', top: 0,
                ...(drillLeft ? { right: '100%' } : { left: '100%' }),
                minWidth: 120, padding: '4px 0', zIndex: Z.DROPDOWN + 11,
              }}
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
