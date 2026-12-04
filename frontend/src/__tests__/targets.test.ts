import { describe, it, expect } from 'vitest';
import { maxTargets, splitTargets, targetShares } from '../utils/targets';
import { buildNativeBracketParams, type BracketConfig } from '../types/bracket';
import { OrderSide } from '../types/enums';
import type { Contract } from '../services/marketDataService';

const coin = { id: 'HL.BTC', tickSize: 1, tickValue: 1, quantityUnit: 'units', quantityStep: 0.00001 } as unknown as Contract;
const cfd = { ...coin, id: 'CT.1', quantityUnit: 'lots', quantityStep: 0.01 } as unknown as Contract;
const tp = (percent?: number, points = 100) => ({ id: String(points), points, size: 1, percent });

describe('take profits split by percent', () => {
  it('shares what is left between targets with no percent', () => {
    expect(targetShares([tp(), tp()])).toEqual([50, 50]);
    expect(targetShares([tp(60), tp(), tp()])).toEqual([60, 20, 20]);
  });

  it('never loses or adds size to rounding', () => {
    const sizes = splitTargets([tp(), tp(), tp()], 0.00047, coin).map((t) => t.size);
    expect(sizes).toEqual([0.00015, 0.00016, 0.00016]);
  });

  it('leaves the rest of the order to the stop when under 100%', () => {
    expect(splitTargets([tp(25), tp(25)], 0.001, coin).map((t) => t.size)).toEqual([0.00025, 0.00025]);
  });

  it('gives a single target the whole size', () => {
    expect(splitTargets([tp(30)], 0.001, coin).map((t) => t.size)).toEqual([0.001]);
  });

  it('keeps one target where the broker only takes one', () => {
    expect(maxTargets(cfd)).toBe(1);
    expect(splitTargets([tp(50), tp(50)], 0.1, cfd).map((t) => t.size)).toEqual([0.1]);
  });

  it('sends every target with its size on the order', () => {
    const config: BracketConfig = {
      stopLoss: { points: 50, type: 'Stop' },
      takeProfits: splitTargets([tp(undefined, 100), tp(undefined, 200)], 0.001, coin),
      conditions: [],
    };
    const params = buildNativeBracketParams(config, OrderSide.Buy, coin);
    expect(params?.takeProfitBrackets?.map((l) => [l.ticks > 0, l.size])).toEqual([[true, 0.0005], [true, 0.0005]]);
  });
});
