import { buildViewOnlyId } from '../utils/viewOnly';

/** Chart shown when nobody is connected and nothing was picked yet. */
export const DEFAULT_VIEW_ONLY_CONTRACT_ID = buildViewOnlyId('binance', 'perpetual', 'BTCUSDT');

/** Website of each view-only exchange — its favicon is used as the exchange logo. */
export const EXCHANGE_DOMAINS: Record<string, string> = {
  binance: 'binance.com',
  bybit: 'bybit.com',
  okx: 'okx.com',
  coinbase: 'coinbase.com',
  kraken: 'kraken.com',
  hyperliquid: 'hyperliquid.xyz',
};

export function exchangeLogoUrl(exchangeId: string | undefined): string | null {
  const domain = exchangeId ? EXCHANGE_DOMAINS[exchangeId] : undefined;
  return domain ? `https://www.google.com/s2/favicons?domain=${domain}&sz=64` : null;
}

/**
 * Exchanges list some coins with a multiplier or "k" prefix (1000PEPE, kPEPE, 1MBABYDOGE);
 * the logo belongs to the underlying coin.
 */
export function coinLogoSymbol(base: string): string {
  const stripped = base.replace(/^(1000000|10000|1000|1M)(?=[A-Za-z])/, '').replace(/^k(?=[A-Z])/, '');
  return stripped.toLowerCase();
}

export function coinLogoUrl(base: string | undefined): string | null {
  return base ? `https://assets.coincap.io/assets/icons/${coinLogoSymbol(base)}@2x.png` : null;
}
