import type { PublicProvider } from './types';
import { createBinanceProvider } from './providers/binance';
import { createBybitProvider } from './providers/bybit';
import { createOkxProvider } from './providers/okx';
import { createCoinbaseProvider } from './providers/coinbase';
import { createKrakenProvider } from './providers/kraken';
import { createHyperliquidProvider } from './providers/hyperliquid';

// Adding an exchange = write a provider, add one line here.
const factories: Array<() => PublicProvider> = [
  createBinanceProvider,
  createBybitProvider,
  createOkxProvider,
  createCoinbaseProvider,
  createKrakenProvider,
  createHyperliquidProvider,
];

const providers = new Map<string, PublicProvider>(factories.map((f) => { const p = f(); return [p.id, p]; }));

export function getPublicProvider(id: string): PublicProvider | undefined {
  return providers.get(id);
}

export function listPublicProviders(): PublicProvider[] {
  return [...providers.values()];
}
