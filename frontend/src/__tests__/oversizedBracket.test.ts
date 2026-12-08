import { describe, it, expect, vi } from 'vitest';

// The chart reads its colours from the page as it loads; tests have no page
vi.hoisted(() => {
  vi.stubGlobal('document', { documentElement: {} });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
});

import { bracketBelowZero } from '../utils/bracketLimits';
import { PriceLevelPrimitive } from '../components/chart/primitives/PriceLevelPrimitive';
import { OrderSide } from '../types/enums';
import type { Contract } from '../services/marketDataService';
import type { BracketConfig } from '../types/bracket';

const SOL = { tickSize: 0.01, tickValue: 0.01, ticksPerPoint: 100 } as Contract;
const bracket = (stop: number, target: number) =>
  ({ stopLoss: { points: stop }, takeProfits: [{ points: target }], conditions: [] }) as unknown as BracketConfig;

describe('a bracket bigger than the price', () => {
  it('names what would land below zero', () => {
    expect(bracketBelowZero(bracket(1000, 1000), OrderSide.Buy, 58, SOL)).toBe('stop loss');
    expect(bracketBelowZero(bracket(1000, 1000), OrderSide.Sell, 58, SOL)).toBe('take profit');
    expect(bracketBelowZero(bracket(2, 1000), OrderSide.Buy, 58, SOL)).toBeNull();
  });

  it('puts no label on the price scale for a line that is out of view', () => {
    const labels = (y: number) => {
      const line = new PriceLevelPrimitive({
        price: 58, lineColor: '#ff0000', lineStyle: 'dashed', lineWidth: 1,
        priceLabel: { visible: true, tickSize: 0.01, textColor: '#ffffff' }, cellOrder: [], cells: {},
      });
      line.attached({
        series: { priceToCoordinate: () => y },
        chart: { paneSize: () => ({ height: 300, width: 600 }) },
        requestUpdate: () => {},
      } as unknown as Parameters<PriceLevelPrimitive['attached']>[0]);
      return line.priceAxisViews().length;
    };
    expect(labels(150)).toBe(1);
    expect(labels(5000)).toBe(0);
    expect(labels(-20)).toBe(0);
  });
});
