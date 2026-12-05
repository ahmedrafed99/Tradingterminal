import { describe, expect, it } from 'vitest';
import type { Trade } from '../services/tradeService';
import { OrderSide } from '../types/enums';
import { chartTradeMarkers } from '../utils/tradeMarkers';

function trade(id: string, contractId: string, pnl: number | null, time: string): Trade {
  return {
    id,
    accountId: 'a',
    contractId,
    creationTimestamp: time,
    price: 100,
    profitAndLoss: pnl,
    fees: 0,
    side: pnl == null ? OrderSide.Buy : OrderSide.Sell,
    size: 1,
    voided: false,
    orderId: id,
  } as Trade;
}

const trades = [
  trade('in-A', 'A', null, '2026-12-01T15:00:00Z'),
  trade('out-A', 'A', 50, '2026-12-01T15:05:00Z'),
  trade('in-B', 'B', null, '2026-12-01T15:10:00Z'),
  trade('out-B', 'B', -20, '2026-12-01T15:15:00Z'),
  trade('orphan-A', 'C', 10, '2026-12-01T15:20:00Z'),
];

describe('chartTradeMarkers', () => {
  it('offers only closing trades of the chart instrument that have an entry', () => {
    expect(chartTradeMarkers(trades, trades, [], 'A').drawableIds).toEqual(['out-A']);
    expect(chartTradeMarkers(trades, trades, [], 'C').drawableIds).toEqual([]);
  });

  it('reports only this instrument\'s marks as shown, once each', () => {
    const known = [...trades, ...trades];
    expect(chartTradeMarkers(trades, known, ['out-A', 'out-B'], 'A').shownIds).toEqual(['out-A']);
  });

  it('keeps marks from outside the selected period removable', () => {
    expect(chartTradeMarkers([], trades, ['out-B'], 'B').shownIds).toEqual(['out-B']);
  });
});
