import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = {
  sizeDisplay: 'quantity' as 'quantity' | 'value',
  accounts: [],
  activeAccountId: null,
  setSizeDisplay: (v: 'quantity' | 'value') => { state.sizeDisplay = v; },
};
vi.mock('../store/useStore', () => ({ useStore: { getState: () => state } }));

import { sizeCell } from '../components/chart/hooks/sizeCell';
import type { Contract } from '../services/marketDataService';

const sol = { id: 'hyperliquid:SOL', tickSize: 0.01, tickValue: 0.01, quantityUnit: 'SOL', quantityStep: 0.01 } as unknown as Contract;
const nq = { id: 'CON.F.US.ENQ', tickSize: 0.25, tickValue: 5 } as unknown as Contract;

describe('chart label quantity cell', () => {
  beforeEach(() => { state.sizeDisplay = 'quantity'; });

  it('switches a coin quantity to its value and back on click', () => {
    const cell = sizeCell(sol, 2);
    expect(cell.liveText!(58.85)).toBe('2');
    cell.onClick!();
    expect(cell.liveText!(58.85)).toBe('$117.70');
    cell.onClick!();
    expect(cell.liveText!(58.85)).toBe('2');
  });

  it('values at the given price instead of the line price', () => {
    state.sizeDisplay = 'value';
    expect(sizeCell(sol, 1, () => 60).liveText!(58.85)).toBe('$60.00');
  });

  it('leaves futures contracts as a plain quantity', () => {
    state.sizeDisplay = 'value';
    const cell = sizeCell(nq, 3);
    expect(cell.text).toBe('3');
    expect(cell.onClick).toBeUndefined();
    expect(cell.liveText).toBeUndefined();
  });
});
