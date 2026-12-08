import { useStore } from '../store/useStore';
import { selectActiveContract } from '../store/chartSelectors';
import { brokerLink, isComingBack } from '../utils/brokerLink';
import { isViewOnlyContract } from '../utils/viewOnly';

/**
 * Trading UI exists for a tradable instrument on the selected chart, while a broker is connected
 * that instrument's broker is coming back, or the user is viewing it without a login
 * (in the last two the order panel locks and says why).
 */
export function useTradingAvailable(): boolean {
  const connected = useStore((s) => s.connected);
  const comingBack = useStore((s) => isComingBack(brokerLink(s.connections, selectActiveContract(s))?.status));
  const viewing = useStore((s) => s.user != null && !!brokerLink(s.connections, selectActiveContract(s))?.broker.publicData);
  const contract = useStore(selectActiveContract);
  return (connected || comingBack || viewing) && !isViewOnlyContract(contract);
}
