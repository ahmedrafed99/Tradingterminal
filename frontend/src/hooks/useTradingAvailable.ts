import { useStore } from '../store/useStore';
import { selectActiveContract } from '../store/chartSelectors';
import { selectShellPart } from '../store/slices/shellSlice';
import { brokerLink, isComingBack } from '../utils/brokerLink';
import { isViewOnlyContract } from '../utils/viewOnly';

/**
 * A broker is connected, the selected instrument's broker is coming back, or the user is viewing
 * it without a login (in the last two the order panel locks and says why).
 */
export function useBrokerTrading(): boolean {
  const connected = useStore((s) => s.connected);
  const comingBack = useStore((s) => isComingBack(brokerLink(s.connections, selectActiveContract(s))?.status));
  const viewing = useStore((s) => s.user != null && !!brokerLink(s.connections, selectActiveContract(s))?.broker.publicData);
  return connected || comingBack || viewing;
}

/**
 * Trading UI exists for a tradable instrument on the selected chart while there is broker trading,
 * or while a page load is restoring a session that had it (see shellSlice).
 */
export function useTradingAvailable(): boolean {
  const live = useBrokerTrading();
  const available = useStore((s) => selectShellPart(s, 'trading', live));
  const contract = useStore(selectActiveContract);
  return available && !isViewOnlyContract(contract);
}
