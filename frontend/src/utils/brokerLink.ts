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

/** Symbols can be listed with a connection, or without one when the exchange publishes them. */
export function canBrowse(broker: BrokerInfo | undefined, connected: boolean): boolean {
  return connected || !!broker?.publicData;
}

/** A broker that is down hides the chart only when its prices need a login. */
export function blocksChart(link: BrokerLink | null): link is BrokerLink {
  return isDown(link) && !link.broker.publicData;
}

/** Whether the top bar reports this broker as down. With public prices and no account in use, nothing is. */
export function warnsInStatus(link: BrokerLink, hasAccount: boolean): boolean {
  return isDown(link) && (hasAccount || !link.broker.publicData);
}

/** Why the chart's + button can't be used, if it can't. */
export function quickOrderBlocker(viewOnly: boolean, link: BrokerLink | null): string | undefined {
  if (viewOnly) return 'Not available on view-only instruments';
  return isDown(link) ? `${link.connection ? 'Reconnect' : 'Connect'} ${link.broker.label} to use it` : undefined;
}

/** A saved login that is failing or signing in: what the user had on screen stays there. */
export function isComingBack(status: LinkStatus | undefined): boolean {
  return status === 'error' || status === 'connecting';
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

/** The connection an account came through, when that one is down. */
export function downAccountLink(
  connections: ConnectionProfile[],
  account: { exchange?: string; connectionId?: string } | undefined,
): BrokerLink | null {
  const broker = account && getBroker(brokerIdOf(account));
  if (!broker) return null;
  const own = connections.find((c) => c.id === account.connectionId);
  const link = own ? { broker, status: own.status, connection: own } : linkOf(connections, broker);
  return isDown(link) ? link : null;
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
