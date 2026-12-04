import { describe, it, expect } from 'vitest';
import { chosenUnit, formatDistance } from '../utils/bracketUnits';
import type { Contract } from '../services/marketDataService';

const coin = { tickSize: 1, tickValue: 1, quantityUnit: 'units' } as unknown as Contract;
const future = { tickSize: 0.25, tickValue: 5 } as unknown as Contract;
const ctx = { contract: coin, price: 51697, currencySign: '$' };

describe('bracket summary units', () => {
  it('reads a distance in money, points and percent', () => {
    expect(formatDistance(10870, 'money', 0.001, ctx)).toBe('$10.87');
    expect(formatDistance(10870, 'pts', 0.001, ctx)).toBe('10870pt');
    expect(formatDistance(10870, 'pct', 0.001, ctx)).toBe('21.03%');
    expect(formatDistance(10, 'money', 2, { ...ctx, contract: future })).toBe('$400.00');
  });

  it('gives nothing without a price or a money value', () => {
    expect(formatDistance(10, 'pct', 1, { ...ctx, price: null })).toBeNull();
    expect(formatDistance(10, 'money', 1, { ...ctx, contract: null })).toBeNull();
  });

  it('defaults to money for coins and points for futures, until picked', () => {
    expect(chosenUnit({}, coin)).toBe('money');
    expect(chosenUnit({}, future)).toBe('pts');
    expect(chosenUnit({ units: 'pct' }, coin)).toBe('pct');
    expect(chosenUnit({ units: 'pct' }, future)).toBe('pts');
  });
});
