import { describe, expect, it } from 'vitest';
import { movePositionLevel, positionLabels, positionOutcome, type PositionCandle } from '../components/chart/drawings/positionMath';
import type { Contract } from '../services/marketDataService';
import type { PositionDrawing } from '../types/drawing';

const NQ = { id: 'nq', name: 'NQ', description: '', tickSize: 0.25, tickValue: 5, activeContract: true } as Contract;
const LONG: PositionDrawing = {
  id: 'p', type: 'position', side: 'long', anchorTime: 0, barOffset: 0, widthBars: 10,
  entryPrice: 100, targetPrice: 110, stopPrice: 95,
  color: '#000000', strokeWidth: 1, lineStyle: 'solid', text: null, contractId: 'nq',
};
const candles = (list: [number, number, number][]) => (i: number): PositionCandle | null =>
  list[i] ? { high: list[i][0], low: list[i][1], close: list[i][2] } : null;

describe('positionOutcome', () => {
  it('ends where the target is reached', () => {
    const at = candles([[101, 99, 100], [105, 100, 104], [111, 104, 108], [112, 90, 91]]);
    expect(positionOutcome(at, 0, 3, LONG)).toEqual({ fillIndex: 0, endIndex: 2, exitPrice: 110, hit: 'target' });
  });

  it('counts the stop when one candle reaches both', () => {
    const at = candles([[101, 99, 100], [111, 94, 100]]);
    expect(positionOutcome(at, 0, 1, LONG)?.hit).toBe('stop');
  });

  it('is open at the latest close while neither level is reached', () => {
    const at = candles([[101, 99, 100], [104, 100, 103]]);
    expect(positionOutcome(at, 0, 8, LONG)).toEqual({ fillIndex: 0, endIndex: 1, exitPrice: 103, hit: null });
  });

  it('waits for price to reach the entry', () => {
    const at = candles([[108, 105, 106], [107, 99, 100], [111, 100, 110]]);
    expect(positionOutcome(at, 0, 2, LONG)).toMatchObject({ fillIndex: 1, hit: 'target' });
    expect(positionOutcome(candles([[108, 105, 106]]), 0, 2, LONG)).toBeNull();
  });

  it('mirrors for a short', () => {
    const at = candles([[101, 99, 100], [100, 89, 90]]);
    expect(positionOutcome(at, 0, 1, { side: 'short', entryPrice: 100, targetPrice: 90, stopPrice: 105 })?.hit).toBe('target');
  });
});

describe('movePositionLevel', () => {
  it('keeps target and stop on their side of the entry', () => {
    expect(movePositionLevel(LONG, 'target', 50, 0.25).targetPrice).toBe(100.25);
    expect(movePositionLevel(LONG, 'stop', 150, 0.25).stopPrice).toBe(99.75);
    expect(movePositionLevel({ ...LONG, side: 'short', targetPrice: 90, stopPrice: 105 }, 'target', 120, 0.25).targetPrice).toBe(99.75);
  });

  it('keeps the entry between them', () => {
    expect(movePositionLevel(LONG, 'entry', 200, 0.25).entryPrice).toBe(109.75);
    expect(movePositionLevel(LONG, 'entry', 0, 0.25).entryPrice).toBe(95.25);
    expect(movePositionLevel(LONG, 'entry', 102.1, 0.25).entryPrice).toBe(102);
  });
});

describe('positionLabels', () => {
  it('describes target, stop and entry', () => {
    const labels = positionLabels(LONG, NQ, 2);
    expect(labels.target).toBe('Target 10.00 (10.00%)  40 ticks');
    expect(labels.stop).toBe('Stop 5.00 (5.00%)  20 ticks');
    expect(labels.entry).toBe('Long  ·  2RR');
    expect(positionLabels({ ...LONG, targetPrice: 106.65 }, NQ, 2).entry).toBe('Long  ·  1.33RR');
  });
});
