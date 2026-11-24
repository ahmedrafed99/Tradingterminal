import type { Contract } from '../services/marketDataService';

/**
 * View-only instruments come from public exchange data (no login, no broker).
 * Their contract ids are namespaced `pub:<exchange>:<market>:<symbol>`, so
 * routing never has to guess which gateway owns an instrument.
 */
export const VIEW_ONLY_ID_PREFIX = 'pub:';

export type ViewOnlyMarket = 'spot' | 'perpetual';

export interface ViewOnlyRef {
  exchange: string;
  market: ViewOnlyMarket;
  /** Native symbol on that exchange, e.g. BTCUSDT, BTC-USDT-SWAP, BTC/USD. */
  symbol: string;
}

export function buildViewOnlyId(exchange: string, market: ViewOnlyMarket, symbol: string): string {
  return `${VIEW_ONLY_ID_PREFIX}${exchange}:${market}:${symbol}`;
}

export function isViewOnlyId(id: string | null | undefined): boolean {
  return !!id && id.startsWith(VIEW_ONLY_ID_PREFIX);
}

export function isViewOnlyContract(contract: Contract | null | undefined): boolean {
  return !!contract && isViewOnlyId(contract.id);
}

export function parseViewOnlyId(id: string): ViewOnlyRef | null {
  const parts = id.split(':');
  if (parts.length < 4 || parts[0] !== 'pub') return null;
  const market = parts[2];
  if (market !== 'spot' && market !== 'perpetual') return null;
  return { exchange: parts[1], market, symbol: parts.slice(3).join(':') };
}
