/**
 * Live and testnet are separate connections: each has its own id, saved login, contract
 * ids and browser socket, so both can be connected at the same time.
 */
export interface HlNetwork {
  /** Exchange id, which is also the connection id and the saved login's id. */
  id: string;
  label: string;
  isTestnet: boolean;
  apiUrl: string;
  wsPath: string;
}

export const HL_LIVE: HlNetwork = {
  id: 'hyperliquid',
  label: 'Hyperliquid',
  isTestnet: false,
  apiUrl: 'https://api.hyperliquid.xyz',
  wsPath: '/ws/hl',
};

export const HL_TESTNET: HlNetwork = {
  id: 'hyperliquid-testnet',
  label: 'Hyperliquid testnet',
  isTestnet: true,
  apiUrl: 'https://api.hyperliquid-testnet.xyz',
  wsPath: '/ws/hl-testnet',
};

export const HL_NETWORKS = [HL_LIVE, HL_TESTNET];

/** Logins made when one connection served both networks name testnet in their credentials. */
export function hyperliquidExchangeFor(exchange: string, credentials: Record<string, string>): string {
  return exchange === HL_LIVE.id && credentials['isTestnet'] === 'true' ? HL_TESTNET.id : exchange;
}
