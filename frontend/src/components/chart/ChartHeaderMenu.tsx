import { useRef, useEffect } from 'react';
import { RADIUS, SHADOW, Z } from '../../constants/layout';
import { useStore } from '../../store/useStore';
import { Checkbox } from '../shared/Checkbox';
import { MenuItem } from '../shared/MenuItem';
import { openChartSettings } from './chartSettingsEvents';

/** Chart-header values that can be toggled from the right-click menu. */
const HEADER_TOGGLES = [
  { key: 'showSymbol', label: 'Symbol' },
  { key: 'showTimeframe', label: 'Timeframe' },
  { key: 'showOhlc', label: 'OHLC values' },
  { key: 'showChangePoints', label: 'Change (points)' },
  { key: 'showChangePct', label: 'Change (%)' },
] as const;

interface Props {
  x: number;
  y: number;
  onClose: () => void;
}

/** Right-click menu on the chart header row: show/hide each header item. */
export function ChartHeaderMenu({ x, y, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const chartSettings = useStore((s) => s.chartSettings);
  const setChartSettings = useStore((s) => s.setChartSettings);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const menuWidth = 180;
  const left = Math.min(x, window.innerWidth - menuWidth - 4);

  return (
    <div
      ref={ref}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        position: 'fixed',
        left,
        top: y,
        zIndex: Z.DROPDOWN + 10,
        minWidth: menuWidth,
        background: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: RADIUS.LG,
        padding: '4px 0',
        boxShadow: SHADOW.MD,
      }}
    >
      {HEADER_TOGGLES.map(({ key, label }) => (
        <Checkbox
          key={key}
          // `!== false`: settings persisted before these existed default to visible
          checked={chartSettings[key] !== false}
          onChange={(v) => setChartSettings({ [key]: v })}
          label={label}
          className="rounded-md hover:bg-(--color-hover-soft) mx-1 px-3 py-2"
        />
      ))}
      <div style={{ height: 1, background: 'var(--color-border)', margin: '4px 0' }} />
      <MenuItem onClick={() => { onClose(); openChartSettings('canvas'); }}>
        More settings…
      </MenuItem>
    </div>
  );
}
