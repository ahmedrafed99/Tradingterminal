import { describe, expect, it } from 'vitest';
import { calcTaken } from '../utils/positionTaken';
import type { Trade } from '../services/tradeService';

const close = (price: number, size: number, profitAndLoss: number) =>
  ({ price, size, profitAndLoss }) as Trade;

describe('calcTaken', () => {
  it('averages the price move by size and adds up the money realized', () => {
    const taken = calcTaken([close(90, 1, 10), close(70, 3, 90)], 100, false);
    expect(taken).toEqual({ pts: 25, contracts: 4, pnl: 100 });
  });

  it('is empty with no partial closes', () => {
    expect(calcTaken([], 100, true)).toEqual({ pts: 0, contracts: 0, pnl: 0 });
  });
});
