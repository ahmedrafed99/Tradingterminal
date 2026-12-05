import type { ExchangeAdapter } from './types';
import { createProjectXAdapter } from './projectx';
import { createHyperliquidAdapter } from './hyperliquid';
import { HL_NETWORKS } from './hyperliquid/networks';
import { createCTraderAdapter } from './ctrader';

const factories: Record<string, () => ExchangeAdapter> = {
  projectx: createProjectXAdapter,
  ...Object.fromEntries(HL_NETWORKS.map((n) => [n.id, () => createHyperliquidAdapter(n)])),
  ctrader: createCTraderAdapter,
};

export function createAdapter(exchange: string): ExchangeAdapter {
  const factory = factories[exchange];
  if (!factory) {
    const known = Object.keys(factories).join(', ');
    throw new Error(`Unknown exchange "${exchange}". Known exchanges: ${known}`);
  }
  return factory();
}

export function listExchanges(): string[] {
  return Object.keys(factories);
}
