import { MenuItem } from '../shared/MenuItem';
import { CheckIcon } from '../icons/CheckIcon';
import { TRADE_MARKERS_LABEL, useTradeMarkersToggle } from './hooks/useTradeMarkersToggle';

/** "Trade markers" tick row of the chart's right-click menu. */
export function TradeMarkersMenuItem({ contractId, onDone }: { contractId: string; onDone: () => void }) {
  const { checked, disabled, toggle } = useTradeMarkersToggle(contractId);
  return (
    <MenuItem
      icon={checked ? <CheckIcon /> : <span />}
      disabled={disabled}
      onClick={() => { toggle(); onDone(); }}
    >
      {TRADE_MARKERS_LABEL}
    </MenuItem>
  );
}
