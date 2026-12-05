import { describe, expect, it } from 'vitest';
import { CTRADER_ID, HYPERLIQUID_ID, HYPERLIQUID_TESTNET_ID, PROJECTX_ID, groupByBroker } from '../constants/brokers';

describe('groupByBroker', () => {
  it('groups by exchange, with testnet items after the live ones', () => {
    const groups = groupByBroker([
      { name: 'test', exchange: HYPERLIQUID_TESTNET_ID },
      { name: 'ct', exchange: CTRADER_ID },
      { name: 'main', exchange: HYPERLIQUID_ID },
      { name: 'old' },
    ]);
    expect(groups.map((g) => [g.broker.id, g.items.map((i) => i.name)])).toEqual([
      [PROJECTX_ID, ['old']],
      [CTRADER_ID, ['ct']],
      [HYPERLIQUID_ID, ['main', 'test']],
    ]);
  });
});
