import { describe, expect, it } from 'vitest';
import type { Trade } from '../services/tradeService';
import { OrderSide } from '../types/enums';
import { buildEntryMap, heldDurationMs } from '../utils/tradeMatching';
import { groupTrades } from '../utils/tradeStats';

let seq = 0;
function fill(over: Partial<Trade> & { creationTimestamp: string }): Trade {
  seq += 1;
  return {
    id: `t${seq}`, accountId: 'a', contractId: 'HL.ETH', price: 100, size: 1, side: OrderSide.Buy,
    fees: 0, commissions: 0, voided: false, orderId: `o${seq}`, profitAndLoss: null, ...over,
  } as Trade;
}

// 6 PM New York (the CME session change) falls between these two
const BEFORE = '2026-12-04T22:49:00Z';
const AFTER = '2026-12-04T23:49:00Z';

describe('entry matching', () => {
  it('links a crypto trade held past 6 PM New York', () => {
    const open = fill({ creationTimestamp: BEFORE });
    const close = fill({ creationTimestamp: AFTER, side: OrderSide.Sell, profitAndLoss: 5 });
    expect(buildEntryMap([open, close]).get(close.id)).toBe(open);
  });

  it('keeps futures sessions apart', () => {
    const open = fill({ creationTimestamp: BEFORE, contractId: 'CON.F.US.ENQ.Z26' });
    const close = fill({ creationTimestamp: AFTER, contractId: 'CON.F.US.ENQ.Z26', side: OrderSide.Sell, profitAndLoss: 5 });
    expect(buildEntryMap([open, close]).size).toBe(0);
  });

  it('adds up the fills of an entry closed in one go', () => {
    const a = fill({ creationTimestamp: BEFORE, orderId: 'in', size: 0.1, price: 100, fees: 0.1, side: OrderSide.Sell });
    const b = fill({ creationTimestamp: BEFORE, orderId: 'in', size: 0.3, price: 104, fees: 0.3, side: OrderSide.Sell });
    const close = fill({ creationTimestamp: AFTER, size: 0.4, fees: 0.5, profitAndLoss: 2 });
    const [trade, ...rest] = groupTrades([a, b, close]);
    expect(rest).toHaveLength(0);
    expect(trade.entryPrice).toBeCloseTo(103);
    expect(trade.entry?.size).toBeCloseTo(0.4);
    expect(trade.totalFees).toBeCloseTo(0.9);
  });

  it('shows one trade when exits cross the entry fills, counting each fee once', () => {
    const a = fill({ creationTimestamp: BEFORE, size: 0.2, price: 100, fees: 0.2 });
    const b = fill({ creationTimestamp: BEFORE, size: 0.3, price: 110, fees: 0.3 });
    const x = fill({ creationTimestamp: AFTER, size: 0.1, side: OrderSide.Sell, profitAndLoss: 1 });
    const y = fill({ creationTimestamp: AFTER, size: 0.4, side: OrderSide.Sell, profitAndLoss: 1 });
    const trades = groupTrades([a, b, x, y]);
    expect(trades).toHaveLength(1);
    expect(trades[0].entryPrice).toBeCloseTo(106);
    expect(trades[0].totalFees).toBeCloseTo(0.5);
  });

  it('leaves the entry empty when the history lacks part of it', () => {
    const open = fill({ creationTimestamp: BEFORE, size: 0.1 });
    const close = fill({ creationTimestamp: AFTER, size: 0.4, side: OrderSide.Sell, profitAndLoss: 1 });
    expect(buildEntryMap([open, close]).size).toBe(0);
  });

  it('counts clock time for crypto', () => {
    expect(heldDurationMs('HL.ETH', '2026-12-04T20:00:00Z', '2026-12-05T20:00:00Z')).toBe(86_400_000);
  });
});
