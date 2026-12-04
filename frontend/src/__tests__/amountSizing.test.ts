import { describe, expect, it } from 'vitest';
import { amountForSize, amountProblem, orderSizeLabel, withAmountSize } from '../utils/amountSizing';
import type { Contract } from '../services/marketDataService';

const BTC = {
  id: 'HL.BTC', tickSize: 1, tickValue: 1, quantityUnit: 'units', quantityStep: 0.00001, minQuantity: 0.00001,
} as Contract;
// A lot of 100,000 EUR quoted in USD, on a USD account
const EURUSD = {
  id: 'CT.1.1', tickSize: 0.00001, tickValue: 1, quantityUnit: 'lots', quantityStep: 0.01, minQuantity: 0.01,
} as Contract;

const state = (patch: object = {}) => ({
  orderContract: BTC, orderType: 'market' as 'market' | 'limit', limitPrice: null as number | null,
  lastPrice: 50_000 as number | null, orderSize: 0.001, sizeUnit: 'currency' as const, orderAmount: 100 as number | null,
  ...patch,
});

describe('sizing by money', () => {
  it('works out coins from the amount, rounded down to the step', () => {
    expect(withAmountSize(state(), { lastPrice: 52_700 })).toMatchObject({ orderSize: 0.00189 });
  });

  it('works out lots through the tick value', () => {
    expect(withAmountSize(state({ orderContract: EURUSD, lastPrice: 1.1 }), { orderAmount: 5_500 })).toMatchObject({ orderSize: 0.05 });
    expect(amountForSize(state({ orderContract: EURUSD, lastPrice: 1.1 }), 0.05)).toBe(5500);
  });

  it('uses the limit price for limit orders', () => {
    expect(withAmountSize(state(), { orderType: 'limit', limitPrice: 40_000 })).toMatchObject({ orderSize: 0.0025 });
  });

  it('refuses what it cannot size, leaving the size alone', () => {
    expect(amountProblem(state({ lastPrice: null }))).toBe('Waiting for a price');
    expect(amountProblem(state({ orderAmount: 0.1 }))).toContain('below the smallest size');
    expect(withAmountSize(state(), { lastPrice: null })).toEqual({ lastPrice: null });
  });

  it('labels the size as entered, with its unit', () => {
    const btc = { ...BTC, unitName: 'BTC' };
    expect(orderSizeLabel(state({ orderContract: btc, orderAmount: 18.41 }), 'USD')).toBe('18.41 USD');
    expect(orderSizeLabel(state({ orderContract: btc, sizeUnit: 'quantity', orderSize: 0.00034 }), 'USD')).toBe('0.00034 BTC');
    expect(orderSizeLabel(state({ orderContract: EURUSD, sizeUnit: 'quantity', orderSize: 0.05 }), 'USD')).toBe('0.05 lots');
    expect(orderSizeLabel(state({ orderContract: { tickSize: 0.25, tickValue: 5 } as Contract, orderSize: 2 }), 'USD')).toBe('2');
  });

  it('does nothing when sizing by quantity or for futures', () => {
    expect(withAmountSize(state({ sizeUnit: 'quantity' }), { lastPrice: 1 })).toEqual({ lastPrice: 1 });
    expect(amountProblem(state({ orderContract: { tickSize: 0.25, tickValue: 5 } as Contract }))).toBeNull();
  });
});
