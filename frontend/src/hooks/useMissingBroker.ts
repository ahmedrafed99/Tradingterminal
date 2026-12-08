/**
 * The broker whose login is missing for what the account areas would show: set when no account
 * is selected and the chart's broker is not connected. Looking at prices never needs this.
 */
import { useStore } from '../store/useStore';
import { selectActiveContract } from '../store/chartSelectors';
import { followedContract } from '../utils/accountFollow';
import { isDown, type BrokerLink } from '../utils/brokerLink';
import { useBrokerLink } from './useBrokerLink';

export function useMissingBroker(): BrokerLink | null {
  const hasAccount = useStore((s) => s.accounts.some((a) => a.id === s.activeAccountId));
  const link = useBrokerLink(useStore((s) => followedContract(selectActiveContract(s), s.orderContract)));
  return !hasAccount && isDown(link) ? link : null;
}
