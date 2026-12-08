/**
 * A request for an account whose broker is not connected never reaches another broker's account.
 */
import { describe, it, expect } from 'vitest';
import { getAdapterForAccount, setAdapter } from '../adapters/registry';
import type { ExchangeAdapter } from '../adapters/types';

const oneAccount = (accountId: string) =>
  ({ name: 'hyperliquid', ownAccountId: () => accountId, auth: { isConnected: () => true } }) as unknown as ExchangeAdapter;

describe('account routing', () => {
  it('refuses another account instead of acting on its own', () => {
    const user = 9100;
    const hl = oneAccount('0xmine');
    setAdapter(user, 'hyperliquid', hl);
    expect(getAdapterForAccount(user, '0xmine')).toBe(hl);
    expect(() => getAdapterForAccount(user, 'okx:123')).toThrow('not connected');
  });
});
