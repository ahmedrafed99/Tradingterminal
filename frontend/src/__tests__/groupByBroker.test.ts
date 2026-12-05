import { describe, expect, it } from 'vitest';
import { CTRADER_ID, HYPERLIQUID_ID, PROJECTX_ID, groupByBroker } from '../constants/brokers';

describe('groupByBroker', () => {
  it('groups by exchange in the app\'s broker order', () => {
    const groups = groupByBroker([
      { name: 'main', exchange: HYPERLIQUID_ID },
      { name: 'ct', exchange: CTRADER_ID },
      { name: 'old' },
    ]);
    expect(groups.map((g) => [g.broker.id, g.items.map((i) => i.name)])).toEqual([
      [PROJECTX_ID, ['old']],
      [CTRADER_ID, ['ct']],
      [HYPERLIQUID_ID, ['main']],
    ]);
  });
});
