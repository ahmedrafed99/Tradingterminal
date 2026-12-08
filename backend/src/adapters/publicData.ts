/**
 * Prices without a login, for exchanges that publish them. One adapter per network,
 * never signed in and shared by everyone: market data and price streams only.
 */
import type { ExchangeAdapter } from './types';
import { createAdapter } from './factory';
import { HL_NETWORKS } from './hyperliquid/networks';
import { OKX_NETWORKS } from './okx/networks';

const PUBLIC_EXCHANGES = new Set<string>([...HL_NETWORKS, ...OKX_NETWORKS].map((n) => n.id));
const adapters = new Map<string, ExchangeAdapter>();

/** Null for a broker whose prices need a login. */
export function publicAdapter(exchange: string): ExchangeAdapter | null {
  if (!PUBLIC_EXCHANGES.has(exchange)) return null;
  let adapter = adapters.get(exchange);
  if (!adapter) adapters.set(exchange, adapter = createAdapter(exchange));
  return adapter;
}

export function publicAdapterForContract(contractId: string): ExchangeAdapter | null {
  for (const exchange of PUBLIC_EXCHANGES) {
    const adapter = publicAdapter(exchange)!;
    if (adapter.ownsContract?.(contractId)) return adapter;
  }
  return null;
}
