import { describe, it, expect, vi } from 'vitest';

// The chart reads its colours from the page as it loads; tests have no page
vi.hoisted(() => {
  vi.stubGlobal('document', { documentElement: {} });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
});

import { computeOrderDesired } from '../components/chart/hooks/useOrderLines';
import { OrderSide, OrderStatus, OrderType, PositionType } from '../types/enums';
import type { Contract } from '../services/marketDataService';

const SOL = { id: 'OKX.DEMO.SOL-USDT-SWAP', tickSize: 0.01, tickValue: 0.01, ticksPerPoint: 100 } as Contract;
const stop = {
  id: 'a:SOL:1:sl', contractId: SOL.id, accountId: 'A', side: OrderSide.Sell, size: 1,
  type: OrderType.Stop, status: OrderStatus.Working, stopPrice: 56.09,
};
const position = { id: 'p', accountId: 'A', contractId: SOL.id, type: PositionType.Long, size: 1, averagePrice: 58.96 };

describe('a stop reported before its position (market order with a bracket)', () => {
  const lines = (pos: typeof position | undefined) => computeOrderDesired(
    SOL, [stop] as never, pos as never, null, false, OrderSide.Buy, new Map(),
  ).map((l) => l.price);

  // Why the chart redraws when the position arrives (useOrderLines, positionSide)
  it('is only drawn once the position is known', () => {
    expect(lines(undefined)).toEqual([]);
    expect(lines(position)).toEqual([56.09]);
  });
});
