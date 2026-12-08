/**
 * Brokers a user can connect. Settings, symbol search and the chart legend read this list,
 * so adding a broker to the app starts here.
 */
/** The sets of opening hours the app knows (utils/marketHours). */
export type MarketHoursId = 'cme' | 'always';

export interface BrokerInfo {
  id: string;
  label: string;
  logo: string;
  /**
   * How the user signs in: a username and API key, approving access on the broker's own site,
   * an API wallet key, or an API key with its secrets (`credentialFields`).
   */
  login: 'api-key' | 'oauth' | 'wallet-key' | 'api-credentials';
  /** The boxes to fill in for an `api-credentials` login. */
  credentialFields?: { key: string; label: string }[];
  /** Where the user gets those credentials. */
  loginHelp?: string;
  /** Symbol put on the chart when this broker connects and nothing was picked yet. */
  defaultSymbol: string;
  /** Symbol search lists instruments before anything is typed. */
  listsOnEmptySearch: boolean;
  /** Instrument type this broker is listed under in symbol search (utils/symbolSearch). */
  category: { id: string; label: string };
  /**
   * When its markets are open (utils/marketHours). Instruments that carry their own weekly
   * sessions use those instead. With 'cme', trades also end at 6 PM ET and time held skips closed hours.
   */
  marketHours: MarketHoursId;
  /** Sizes are amounts, not contracts: a trade's points are its price move, not summed over its size. */
  pointsPerUnit?: boolean;
  /** Sends order book depth (the monitor shows that feed only then). */
  depth?: boolean;
  /** False when the broker can't trail a stop: the chart hides the Trail button. */
  trailingStops?: boolean;
  /** Decimal-sized orders can carry several take profits (otherwise one, for the whole size). */
  multipleTargets?: boolean;
  /** Waiting stops / targets come with their real prices; the app never fills in or corrects them. */
  reportsLegPrices?: boolean;
  /** Start of this broker's contract ids. The default broker (ProjectX) has none. */
  contractPrefix?: string;
  /** Several accounts can be connected at once, each with its own key. */
  multipleConnections?: boolean;
  /** Prices can be viewed without a login (server: adapters/publicData). */
  publicData?: boolean;
  /** Path of this broker's own live-data socket. */
  socketPath?: string;
  /** The broker's testnet, a connection of its own (by broker id). */
  testnetId?: string;
  /** Set on a testnet: the broker it belongs to, under which Settings and symbol search show it. */
  testnetOf?: string;
  /** What the broker calls its testnet. */
  testnetName?: string;
}

export const PROJECTX_ID = 'projectx';
export const CTRADER_ID = 'ctrader';
export const HYPERLIQUID_ID = 'hyperliquid';
export const HYPERLIQUID_TESTNET_ID = 'hyperliquid-testnet';
export const OKX_ID = 'okx';
export const OKX_DEMO_ID = 'okx-demo';

const HYPERLIQUID: BrokerInfo = {
  id: HYPERLIQUID_ID,
  label: 'Hyperliquid',
  logo: 'https://www.google.com/s2/favicons?domain=hyperliquid.xyz&sz=64',
  login: 'wallet-key',
  defaultSymbol: 'BTC',
  listsOnEmptySearch: true,
  category: { id: 'perpetuals', label: 'Perpetuals' },
  contractPrefix: 'HL.',
  socketPath: '/ws/hl',
  publicData: true,
  multipleConnections: true,
  testnetId: HYPERLIQUID_TESTNET_ID,
  trailingStops: false,
  multipleTargets: true,
  reportsLegPrices: true,
  pointsPerUnit: true,
  marketHours: 'always',
};

const OKX: BrokerInfo = {
  id: OKX_ID,
  label: 'OKX',
  logo: 'https://www.google.com/s2/favicons?domain=okx.com&sz=64',
  login: 'api-credentials',
  credentialFields: [
    { key: 'apiKey', label: 'API key' },
    { key: 'secretKey', label: 'Secret key' },
    { key: 'passphrase', label: 'Passphrase' },
  ],
  loginHelp: 'Create an API key on OKX with Read and Trade permissions only, never Withdraw. A demo key is created inside Demo trading.',
  defaultSymbol: 'BTC',
  listsOnEmptySearch: true,
  category: { id: 'perpetuals', label: 'Perpetuals' },
  contractPrefix: 'OKX.',
  socketPath: '/ws/okx',
  publicData: true,
  multipleConnections: true,
  testnetId: OKX_DEMO_ID,
  testnetName: 'Demo',
  trailingStops: false,
  multipleTargets: true,
  reportsLegPrices: true,
  pointsPerUnit: true,
  marketHours: 'always',
};

export const BROKERS: BrokerInfo[] = [
  {
    id: PROJECTX_ID,
    label: 'TopstepX',
    logo: 'https://s2fassets.s3.us-east-1.amazonaws.com/projectx-login.png',
    login: 'api-key',
    defaultSymbol: 'NQ',
    listsOnEmptySearch: false,
    category: { id: 'futures', label: 'Futures' },
    marketHours: 'cme',
    depth: true,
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
    marketHours: 'always', // each instrument brings its own sessions; this covers one that has none
  },
  HYPERLIQUID,
  {
    ...HYPERLIQUID,
    id: HYPERLIQUID_TESTNET_ID,
    label: 'Hyperliquid testnet',
    contractPrefix: 'HL.TEST.',
    socketPath: '/ws/hl-testnet',
    testnetId: undefined,
    testnetOf: HYPERLIQUID_ID,
  },
  OKX,
  {
    ...OKX,
    id: OKX_DEMO_ID,
    label: 'OKX demo',
    contractPrefix: 'OKX.DEMO.',
    socketPath: '/ws/okx-demo',
    testnetId: undefined,
    testnetOf: OKX_ID,
  },
];

/** Brokers offered by name; their testnets are reached through them. */
export const MAIN_BROKERS = BROKERS.filter((b) => !b.testnetOf);

/** A broker followed by its testnet, if it has one. */
export function networksOf(broker: BrokerInfo): BrokerInfo[] {
  return [broker, ...BROKERS.filter((b) => b.testnetOf === broker.id)];
}

/**
 * Items (connections, accounts) in one group per exchange, in the order the app lists brokers;
 * a testnet's items follow the live ones in its exchange's group. Empty groups are left out.
 */
export function groupByBroker<T extends { exchange?: string }>(items: T[]): { broker: BrokerInfo; items: T[] }[] {
  return MAIN_BROKERS.map((broker) => ({
    broker,
    items: networksOf(broker).flatMap((n) => items.filter((item) => brokerIdOf(item) === n.id)),
  })).filter((g) => g.items.length > 0);
}

export function getBroker(id: string | undefined): BrokerInfo | undefined {
  return BROKERS.find((b) => b.id === id);
}

/** The broker whose own id format a contract id uses; undefined for ProjectX and view-only ids. */
export function brokerOfContract(contractId: string | null | undefined): BrokerInfo | undefined {
  if (!contractId) return undefined;
  // The longest match wins: a testnet's prefix starts with its broker's
  return BROKERS.filter((b) => b.contractPrefix && contractId.startsWith(b.contractPrefix))
    .sort((a, b) => b.contractPrefix!.length - a.contractPrefix!.length)[0];
}

/** Connections saved before there was a choice of broker have none recorded: they are ProjectX. */
export function brokerIdOf(connection: { exchange?: string }): string {
  return connection.exchange ?? PROJECTX_ID;
}

/** The broker serving a tradable contract: ids without a prefix are ProjectX. */
export function brokerForContract(contractId: string): BrokerInfo {
  return brokerOfContract(contractId) ?? getBroker(PROJECTX_ID)!;
}

/** The hours of the broker a contract belongs to. */
export function marketHoursOfContract(contractId: string): MarketHoursId {
  return brokerForContract(contractId).marketHours;
}
