/**
 * The selected account and the chart always belong to the same broker. These are the rules.
 */
import { brokerForContract, brokerIdOf } from '../constants/brokers';
import type { Account } from '../services/accountService';
import type { Contract } from '../services/marketDataService';
import type { ConnectionProfile } from '../store/slices/connectionSlice';
import { linkOf } from './brokerLink';
import { isViewOnlyContract } from './viewOnly';

/** The contract that decides the account: a view-only chart leaves the last tradable one in charge. */
export function followedContract(chart: Contract | null, order: Contract | null): Contract | null {
  return chart && !isViewOnlyContract(chart) ? chart : order;
}

/**
 * The account that should be selected for a contract: the current one if it is the same broker,
 * else that broker's last used (or first) account, else none.
 * Unlinked, the chart has no say: the user's account stays.
 */
export function accountForContract({ accounts, connections, currentId, contract, lastByBroker, linked = true }: {
  linked?: boolean;
  accounts: Account[];
  connections: ConnectionProfile[];
  currentId: string | null;
  contract: Contract | null;
  lastByBroker: Record<string, string>;
}): string | null {
  // Nothing loaded yet: keep the remembered choice
  if (accounts.length === 0) return currentId;

  const current = accounts.find((a) => a.id === currentId);
  if (!linked) {
    if (current) return current.id;
    // It may still be on its way back
    const pending = connections.some((c) => c.status === 'connecting' || c.status === 'error');
    return pending && currentId ? currentId : accounts[0].id;
  }
  if (!contract) return current ? current.id : accounts[0].id;

  const broker = brokerForContract(String(contract.id));
  if (current && brokerIdOf(current) === broker.id) return current.id;

  const own = accounts.filter((a) => brokerIdOf(a) === broker.id);
  if (own.length > 0) return (own.find((a) => a.id === lastByBroker[broker.id]) ?? own[0]).id;

  // The remembered account's broker may still be on its way back
  const { status } = linkOf(connections, broker);
  if (!current && (status === 'connecting' || status === 'error')) return currentId;
  return null;
}

/** What an instrument is, whatever each broker calls it: the coin, or the symbol itself. */
const assetOf = (c: Contract) => (c.base ?? c.name).toUpperCase();

/** The same instrument in another broker's list. */
export function sameInstrument(list: Contract[], wanted: Contract): Contract | undefined {
  const name = wanted.name.toUpperCase();
  return list.find((c) => c.activeContract && c.name.toUpperCase() === name)
    ?? list.find((c) => c.activeContract && assetOf(c) === assetOf(wanted));
}
