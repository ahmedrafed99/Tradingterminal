/**
 * Keeps the selected account on the chart's broker, and remembers what was last used on each.
 */
import { useEffect } from 'react';
import { IS_DEMO } from '../adapters/demo/index';
import { brokerForContract, brokerIdOf } from '../constants/brokers';
import { selectActiveContract } from '../store/chartSelectors';
import { useStore } from '../store/useStore';
import { accountForContract, followedContract } from '../utils/accountFollow';

export function followChart(): void {
  const s = useStore.getState();
  const contract = followedContract(selectActiveContract(s), s.orderContract);
  const next = accountForContract({
    accounts: s.accounts,
    connections: s.connections,
    currentId: s.activeAccountId,
    contract,
    lastByBroker: s.lastAccountByBroker,
    linked: s.linkAccountChart,
  });
  if (next === s.activeAccountId) return;

  const from = s.accounts.find((a) => a.id === s.activeAccountId);
  const to = s.accounts.find((a) => a.id === next);
  s.setActiveAccountId(next);

  // Point out a change of broker (including to or from "no account")
  if ((from && brokerIdOf(from)) !== (to && brokerIdOf(to))) s.flashAccountSelector();
}

export function useAccountFollowsChart(): void {
  const contract = useStore((s) => followedContract(selectActiveContract(s), s.orderContract));
  const brokerId = contract ? brokerForContract(String(contract.id)).id : null;
  // Which accounts exist, not their balances: those change all the time
  const accountKey = useStore((s) => s.accounts.map((a) => a.id).join('|'));
  const linkKey = useStore((s) => s.connections.map((c) => `${c.id}:${c.status}`).join('|'));

  const linked = useStore((s) => s.linkAccountChart);

  useEffect(() => {
    if (!IS_DEMO) followChart();
  }, [brokerId, accountKey, linkKey, linked]);

  const activeAccountId = useStore((s) => s.activeAccountId);
  useEffect(() => {
    const account = useStore.getState().accounts.find((a) => a.id === activeAccountId);
    if (account) useStore.getState().rememberAccount(brokerIdOf(account), account.id);
  }, [activeAccountId, accountKey]);

  useEffect(() => {
    if (contract) useStore.getState().rememberContract(brokerForContract(String(contract.id)).id, contract);
  }, [contract]);
}
