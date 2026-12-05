/**
 * Brokers a user can connect. Settings, symbol search and the chart legend read this list,
 * so adding a broker to the app starts here.
 */
export interface BrokerInfo {
  id: string;
  label: string;
  logo: string;
  /** How the user signs in: typing an API key, approving access on the broker's own site, or an API wallet key. */
  login: 'api-key' | 'oauth' | 'wallet-key';
  /** Symbol put on the chart when this broker connects and nothing was picked yet. */
  defaultSymbol: string;
  /** Symbol search lists instruments before anything is typed. */
  listsOnEmptySearch: boolean;
  /** Symbol search tab listing this broker's instruments. */
  category: { id: string; label: string };
  /** False when the broker can't trail a stop: the chart hides the Trail button. */
  trailingStops?: boolean;
  /** Decimal-sized orders can carry several take profits (otherwise one, for the whole size). */
  multipleTargets?: boolean;
  /** Waiting stops / targets come with their real prices; the app never fills in or corrects them. */
  reportsLegPrices?: boolean;
  /** Start of this broker's contract ids. The default broker (ProjectX) has none. */
  contractPrefix?: string;
}

export const PROJECTX_ID = 'projectx';
export const CTRADER_ID = 'ctrader';
export const HYPERLIQUID_ID = 'hyperliquid';

export const BROKERS: BrokerInfo[] = [
  {
    id: PROJECTX_ID,
    label: 'TopstepX',
    logo: 'https://s2fassets.s3.us-east-1.amazonaws.com/projectx-login.png',
    login: 'api-key',
    defaultSymbol: 'NQ',
    listsOnEmptySearch: false,
    category: { id: 'futures', label: 'Futures' },
  },
  {
    id: CTRADER_ID,
    label: 'cTrader',
    logo: 'https://www.google.com/s2/favicons?domain=ctrader.com&sz=64',
    login: 'oauth',
    defaultSymbol: 'EURUSD',
    listsOnEmptySearch: true,
    category: { id: 'cfd', label: 'CFD' },
    contractPrefix: 'CT.',
  },
  {
    id: HYPERLIQUID_ID,
    label: 'Hyperliquid',
    logo: 'https://www.google.com/s2/favicons?domain=hyperliquid.xyz&sz=64',
    login: 'wallet-key',
    defaultSymbol: 'BTC',
    listsOnEmptySearch: true,
    category: { id: 'hyperliquid', label: 'Hyperliquid' },
    contractPrefix: 'HL.',
    trailingStops: false,
    multipleTargets: true,
    reportsLegPrices: true,
  },
];

/** Items (accounts) in one group per exchange, in the order the app lists brokers; empty groups are left out. */
export function groupByBroker<T extends { exchange?: string }>(items: T[]): { broker: BrokerInfo; items: T[] }[] {
  return BROKERS.map((broker) => ({
    broker,
    items: items.filter((item) => brokerIdOf(item) === broker.id),
  })).filter((g) => g.items.length > 0);
}

export function getBroker(id: string | undefined): BrokerInfo | undefined {
  return BROKERS.find((b) => b.id === id);
}

/** The broker whose own id format a contract id uses; undefined for ProjectX and view-only ids. */
export function brokerOfContract(contractId: string | null | undefined): BrokerInfo | undefined {
  if (!contractId) return undefined;
  return BROKERS.find((b) => b.contractPrefix && contractId.startsWith(b.contractPrefix));
}

/** Connections saved before there was a choice of broker have none recorded: they are ProjectX. */
export function brokerIdOf(connection: { exchange?: string }): string {
  return connection.exchange ?? PROJECTX_ID;
}
