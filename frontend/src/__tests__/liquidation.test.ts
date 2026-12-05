import { describe, it, expect } from 'vitest';
import { liquidationPriceOf, isLiquidationOnlyUpdate } from '../utils/liquidation';
import type { RealtimePosition } from '../adapters/types';
import { PositionType } from '../types/enums';

const pos = (over: Partial<RealtimePosition> = {}): RealtimePosition => ({
  id: 'p', accountId: 'A', contractId: 'HL.TEST.BTC', type: PositionType.Long, size: 1, averagePrice: 100, liquidationPrice: 80, ...over,
});

describe('liquidation price', () => {
  it('is read from the active account\'s open position on the contract', () => {
    expect(liquidationPriceOf([pos()], 'A', 'HL.TEST.BTC')).toBe(80);
    expect(liquidationPriceOf([pos()], 'B', 'HL.TEST.BTC')).toBeNull();
    expect(liquidationPriceOf([pos()], 'A', 'HL.BTC')).toBeNull();
    expect(liquidationPriceOf([pos({ size: 0 })], 'A', 'HL.TEST.BTC')).toBeNull();
    expect(liquidationPriceOf([pos({ liquidationPrice: null })], 'A', 'HL.TEST.BTC')).toBeNull();
  });

  it('tells a moved liquidation price apart from a changed position', () => {
    expect(isLiquidationOnlyUpdate(pos(), pos({ liquidationPrice: 81 }))).toBe(true);
    expect(isLiquidationOnlyUpdate(pos(), pos({ liquidationPrice: 81, size: 2 }))).toBe(false);
    expect(isLiquidationOnlyUpdate(pos(), pos())).toBe(false);
    expect(isLiquidationOnlyUpdate(undefined, pos())).toBe(false);
  });
});
