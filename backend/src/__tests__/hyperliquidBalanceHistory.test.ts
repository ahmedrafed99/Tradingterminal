import { describe, it, expect } from 'vitest';
import { mapTransfers } from '../adapters/hyperliquid/accounts';

const ME = '0xAbC0000000000000000000000000000000000001';
const OTHER = '0xdef0000000000000000000000000000000000002';

describe('Hyperliquid balance history', () => {
  it('counts deposits in and withdrawals out, oldest first', () => {
    const out = mapTransfers([
      { time: 2000, delta: { type: 'withdraw', usdc: '5.0' } },
      { time: 1000, delta: { type: 'deposit', usdc: '25.0' } },
    ], ME);
    expect(out.map((t) => t.amount)).toEqual([25, -5]);
  });

  it('ignores moves between own spot and perps, and non-money entries', () => {
    const out = mapTransfers([
      { time: 1, delta: { type: 'accountClassTransfer', usdc: '10' } },
      { time: 2, delta: { type: 'vaultCreate' } },
      { time: 3, delta: { type: 'send', token: 'USDC', amount: '4', user: ME, destination: ME } },
    ], ME);
    expect(out).toEqual([]);
  });

  it('counts USDC sent to or from another wallet', () => {
    const out = mapTransfers([
      { time: 1, delta: { type: 'send', token: 'USDC', amount: '4', user: OTHER, destination: ME.toLowerCase() } },
      { time: 2, delta: { type: 'send', token: 'USDC', amount: '3', user: ME, destination: OTHER } },
    ], ME);
    expect(out.map((t) => t.amount)).toEqual([4, -3]);
  });
});
