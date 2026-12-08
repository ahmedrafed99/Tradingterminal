import { beforeEach, describe, expect, it, vi } from 'vitest';

// The store reads browser storage as it loads; tests have none
vi.hoisted(() => {
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
});

const visibleRange = vi.fn();
vi.mock('../components/chart/screenshot/chartRegistry', () => ({
  getChartEntry: () => ({ chart: { timeScale: () => ({ getVisibleRange: visibleRange }) } }),
}));

import { candleIndexAt, focusRange, isTradeInView, showTradeOnChart } from '../components/chart/tradeFocus';
import { useStore } from '../store/useStore';
import type { Contract } from '../services/marketDataService';

const MNQ = { id: 'MNQ', name: 'MNQ', tickSize: 0.25 } as Contract;
const MES = { id: 'MES', name: 'MES', tickSize: 0.25 } as Contract;
const ENTRY = '2026-06-16T14:00:00Z';
const EXIT = '2026-06-16T14:10:00Z';
const ENTRY_SEC = Date.parse(ENTRY) / 1000;
const click = () => showTradeOnChart({ ids: ['t1'], contract: MNQ, entryTime: ENTRY, exitTime: EXIT });

beforeEach(() => {
  useStore.setState({ visibleTradeIds: [], pendingTradeFocus: null, selectedChart: 0 });
  useStore.getState().setChartContract(0, MES);
  visibleRange.mockReturnValue({ from: ENTRY_SEC - 3600, to: ENTRY_SEC + 3600 });
});

describe('clicking a trade', () => {
  it('switches the chart, marks the trade and asks the chart to go there', () => {
    click();
    const s = useStore.getState();
    expect(s.chartPanes[0].contract?.id).toBe('MNQ');
    expect(s.visibleTradeIds).toEqual(['t1']);
    expect(s.pendingTradeFocus).toEqual({ chartId: 0, contractId: 'MNQ', from: ENTRY_SEC, to: ENTRY_SEC + 600 });
  });

  it('removes the mark when the trade is already on screen', () => {
    click();
    useStore.setState({ pendingTradeFocus: null });
    click();
    expect(useStore.getState().visibleTradeIds).toEqual([]);
    expect(useStore.getState().pendingTradeFocus).toBeNull();
  });

  it('goes back to a marked trade that was scrolled away from, keeping the mark', () => {
    click();
    useStore.setState({ pendingTradeFocus: null });
    visibleRange.mockReturnValue({ from: ENTRY_SEC + 86_400, to: ENTRY_SEC + 90_000 });
    click();
    expect(useStore.getState().visibleTradeIds).toEqual(['t1']);
    expect(useStore.getState().pendingTradeFocus).not.toBeNull();
  });
});

describe('framing a trade', () => {
  it('keeps the current zoom and centres a short trade', () => {
    expect(focusRange(500, 510, 100)).toEqual({ from: 455, to: 555 });
  });

  it('zooms out to fit a long trade', () => {
    const range = focusRange(100, 400, 100);
    expect(range).toEqual({ from: 0, to: 500 });
  });

  it('finds the candle holding a time', () => {
    const candles = [{ time: 60 }, { time: 120 }, { time: 180 }];
    expect(candleIndexAt(candles, 150)).toBe(1);
    expect(candleIndexAt(candles, 180)).toBe(2);
    expect(candleIndexAt(candles, 10)).toBe(0);
  });

  it('counts an exit inside the last visible candle as on screen', () => {
    expect(isTradeInView({ from: 0, to: 600 }, 60, 630, 60)).toBe(true);
    expect(isTradeInView({ from: 0, to: 600 }, 60, 700, 60)).toBe(false);
  });
});
