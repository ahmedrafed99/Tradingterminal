import { CheckIcon } from '../icons/CheckIcon';
import { FONT_FAMILY, FONT_SIZE } from '../../constants/layout';
import { TRADE_MARKERS_LABEL, useTradeMarkersToggle } from './hooks/useTradeMarkersToggle';

export const QUICK_ROW_STYLE: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  width: '100%',
  padding: '6px 12px',
  border: 'none',
  color: 'var(--color-text)',
  fontSize: FONT_SIZE.OVERLAY,
  fontFamily: FONT_FAMILY,
  textAlign: 'left',
  whiteSpace: 'nowrap',
};

interface Props {
  label: string;
  checked: boolean;
  onClick: () => void;
  disabled?: boolean;
  /** Muted line under the label, e.g. why the row is disabled */
  note?: string;
}

/** Tickable row of the gear button's quick menu. */
export function QuickSettingsCheckRow({ label, checked, onClick, disabled, note }: Props) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={note}
      className={disabled ? 'cursor-not-allowed' : 'hover:bg-(--color-hover-soft) transition-colors cursor-pointer'}
      style={{ ...QUICK_ROW_STYLE, opacity: disabled ? 0.4 : 1 }}
    >
      {/* Checkmark — fades + scales in/out */}
      <span style={{ width: 16, height: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <span
          style={{
            display: 'flex',
            opacity: checked ? 1 : 0,
            transform: checked ? 'scale(1)' : 'scale(0.5)',
            transition: 'opacity var(--transition-fast), transform var(--transition-fast)',
          }}
        >
          <CheckIcon size={14} />
        </span>
      </span>
      <span style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
        <span>{label}</span>
        {note && <span style={{ fontSize: FONT_SIZE.OVERLAY - 2, color: 'var(--color-text-muted)' }}>{note}</span>}
      </span>
    </button>
  );
}

export function TradeMarkersCheckRow({ contractId }: { contractId: string }) {
  const { checked, disabled, toggle } = useTradeMarkersToggle(contractId);
  return <QuickSettingsCheckRow label={TRADE_MARKERS_LABEL} checked={checked} disabled={disabled} onClick={toggle} />;
}
