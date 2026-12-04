import { useStore } from '../store/useStore';
import { selectActiveContract } from '../store/chartSelectors';
import { isViewOnlyContract } from '../utils/viewOnly';

/** Trading UI only exists for a connected broker AND a tradable instrument on the selected chart. */
export function useTradingAvailable(): boolean {
  const connected = useStore((s) => s.connected);
  const contract = useStore(selectActiveContract);
  return connected && !isViewOnlyContract(contract);
}
