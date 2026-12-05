import { describe, it, expect } from 'vitest';
import { brokerOfContract, MAIN_BROKERS, networksOf, getBroker, HYPERLIQUID_ID } from '../constants/brokers';

describe('Hyperliquid networks', () => {
  it('routes each network\'s symbols to its own connection', () => {
    expect(brokerOfContract('HL.BTC')?.id).toBe('hyperliquid');
    expect(brokerOfContract('HL.TEST.BTC')?.id).toBe('hyperliquid-testnet');
  });

  it('is offered as one broker with a testnet', () => {
    expect(MAIN_BROKERS.map((b) => b.id)).not.toContain('hyperliquid-testnet');
    expect(networksOf(getBroker(HYPERLIQUID_ID)!).map((b) => b.id)).toEqual(['hyperliquid', 'hyperliquid-testnet']);
  });
});
