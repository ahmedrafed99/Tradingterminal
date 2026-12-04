import { describe, expect, it } from 'vitest';
import { cleanQuickSizes, quickSizesKey } from '../utils/quickSizes';
import type { Contract } from '../services/marketDataService';

const BTC = { id: 'HL.BTC', quantityUnit: 'units', quantityStep: 0.001, minQuantity: 0.001 } as Contract;
const FUTURE = { id: 'MNQ' } as Contract;

describe('quick sizes', () => {
  it('keeps separate lists for money, contracts and each decimal symbol', () => {
    expect([quickSizesKey(BTC, true), quickSizesKey(FUTURE, false), quickSizesKey(BTC, false)])
      .toEqual(['currency', 'contracts', 'HL.BTC']);
  });

  it('drops unusable values, then sorts without duplicates', () => {
    expect(cleanQuickSizes(['5', '', 'x', '-1', '2', '2.4'], FUTURE, false)).toEqual([2, 5]);
  });

  it('fits decimal sizes to the symbol and accepts a comma', () => {
    expect(cleanQuickSizes(['0,0024', '0.0001'], BTC, false)).toEqual([0.001, 0.002]);
  });
});
