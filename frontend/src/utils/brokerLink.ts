/**
 * The state of the broker connection behind an instrument or connection list.
 */
import { BROKERS, brokerForContract, brokerIdOf, getBroker, type BrokerInfo } from '../constants/brokers';
import type { ConnectionProfile } from '../store/slices/connectionSlice';
import { isViewOnlyContract } from './viewOnly';
import type { Contract } from '../services/marketDataService';

export type LinkStatus = ConnectionProfile['status'] | 'none';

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
