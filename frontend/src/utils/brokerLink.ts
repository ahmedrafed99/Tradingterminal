/**
 * The state of the broker connection behind an instrument or connection list.
 */
import { BROKERS, brokerForContract, brokerIdOf, getBroker, type BrokerInfo } from '../constants/brokers';
import type { ConnectionProfile } from '../store/slices/connectionSlice';
import { isViewOnlyContract } from './viewOnly';
import type { Contract } from '../services/marketDataService';

/** `checking`: the saved logins are not read yet, so nothing can be said. */
export type LinkStatus = ConnectionProfile['status'] | 'none' | 'checking';

export interface BrokerLink {
  broker: BrokerInfo;
  status: LinkStatus;
  /** The login to reconnect; missing when the broker was never added. */
  connection?: ConnectionProfile;
}

/** With several logins of one broker, the best of them counts. */
const PRIORITY: ConnectionProfile['status'][] = ['connected', 'connecting', 'error', 'disconnected'];

export function linkOf(connections: ConnectionProfile[], broker: BrokerInfo): BrokerLink {
  const own = connections.filter((c) => brokerIdOf(c) === broker.id);
  const connection = PRIORITY.flatMap((status) => own.filter((c) => c.status === status))[0];
  return { broker, status: connection?.status ?? 'none', connection };
}

/** Whether to tell the user this broker can't be used. */
export function isDown(link: BrokerLink | null): link is BrokerLink {
  return !!link && link.status !== 'connected' && link.status !== 'checking';
}

/** Until the logins are read, a broker not yet connected is unknown rather than missing. */
export function whileLoading(link: BrokerLink, loaded: boolean): BrokerLink {
  return loaded || link.status === 'connected' ? link : { ...link, status: 'checking' };
}

/** Null for instruments that need no broker (view-only, or nothing selected). */
export function brokerLink(connections: ConnectionProfile[], contract: Contract | null | undefined): BrokerLink | null {
  if (!contract || isViewOnlyContract(contract)) return null;
  return linkOf(connections, brokerForContract(String(contract.id)));
}

export function connectedBrokers(connections: ConnectionProfile[]): BrokerInfo[] {
  return BROKERS.filter((b) => linkOf(connections, b).status === 'connected');
}

/**
 * The broker the user is on: the selected account's, or the chart's when no account is selected.
 * Other brokers' failures are not the top bar's business.
 */
export function selectedLink(
  connections: ConnectionProfile[],
  account: { exchange?: string } | undefined,
  contract: Contract | null | undefined,
): BrokerLink | null {
  const broker = account && getBroker(brokerIdOf(account));
  return broker ? linkOf(connections, broker) : brokerLink(connections, contract);
}
