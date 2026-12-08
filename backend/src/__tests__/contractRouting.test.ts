/**
 * An instrument whose broker is not connected is refused, never sent to another broker.
 */
import { describe, it, expect } from 'vitest';
import { setAdapter, getAdapterForContract } from '../adapters/registry';
import type { ExchangeAdapter } from '../adapters/types';

const hyperliquid = {
  name: 'hyperliquid',
  ownsContract: (id: string) => id.startsWith('HL.'),
  auth: { isConnected: () => true },
} as unknown as ExchangeAdapter;

describe('contract routing', () => {
  it('does not ask Hyperliquid for an OKX instrument', () => {
    setAdapter(21, 'hyperliquid', hyperliquid);
    expect(() => getAdapterForContract(21, 'OKX.DEMO.ETH')).toThrow('not connected');
    expect(getAdapterForContract(21, 'HL.ETH')).toBe(hyperliquid);
  });
});
