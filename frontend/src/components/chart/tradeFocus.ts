/**
 * "Click a trade, see it on the chart": the Trades tab asks for a trade, the selected chart
 * switches to its symbol and, once its candles are loaded, scrolls to it.
 */
import type { UTCTimestamp } from 'lightweight-charts';
import type { Contract } from '../../services/marketDataService';
import { useStore } from '../../store/useStore';
import { showToast } from '../../utils/toast';
import { getCandlePeriodSeconds } from './barUtils';
import { ensureWindowCovers, nextChartFrame } from './barWindow';
import { getChartEntry } from './screenshot/chartRegistry';
import type { ChartRefs, ChartId } from './hooks/types';

/** Most of the chart width a trade may take before the chart zooms out to fit it. */
const MAX_TRADE_SHARE = 0.6;
const DEFAULT_VISIBLE_BARS = 100;
/** Stops a runaway history fetch on a very old trade at a very fine timeframe. */
const MAX_OLDER_FETCHES = 100;

const toSec = (timestamp: string) => Math.floor(new Date(timestamp).getTime() / 1000);

/** Visible bar range centred on a trade, keeping the current zoom unless the trade needs more room. */
export function focusRange(entryIdx: number, exitIdx: number, visibleBars: number): { from: number; to: number } {
  const width = Math.max(visibleBars, (exitIdx - entryIdx) / MAX_TRADE_SHARE);
  const middle = (entryIdx + exitIdx) / 2;
  return { from: middle - width / 2, to: middle + width / 2 };
}

/** True when both ends of the trade are inside the visible time range (candle open times). */
export function isTradeInView(
  range: { from: number; to: number } | null,
  entrySec: number,
  exitSec: number,
  periodSec: number,
): boolean {
  return range != null && range.from <= entrySec && exitSec < range.to + Math.max(periodSec, 1);
}

/** Index of the candle holding this time: the last one opening at or before it. */
export function candleIndexAt(candles: readonly { time: unknown }[], sec: number): number {
  let lo = 0;
  let hi = candles.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((candles[mid].time as number) <= sec) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(0, lo - 1);
}

export interface TradeClick {
  /** Closing trade ids the clicked row stands for. */
  ids: string[];
  contract: Contract;
  entryTime: string;
  exitTime: string;
}

/**
 * A click on a trade row. Not on screen → mark it and take the selected chart there.
 * Already marked and on screen → remove the mark.
 */
export function showTradeOnChart({ ids, contract, entryTime, exitTime }: TradeClick): void {
  const s = useStore.getState();
  const chartId = s.selectedChart;
  const pane = s.chartPanes[chartId];
  const from = toSec(entryTime);
  const to = toSec(exitTime);
  const sameSymbol = String(pane?.contract?.id) === String(contract.id);
  const marked = ids.every((id) => s.visibleTradeIds.includes(id));

  if (marked && sameSymbol) {
    const range = getChartEntry(String(chartId))?.chart.timeScale().getVisibleRange() ?? null;
    if (isTradeInView(range as { from: number; to: number } | null, from, to, getCandlePeriodSeconds(pane.timeframe))) {
      s.toggleTradeVisibilityBulk(ids);
      return;
    }
  }

  if (!marked) s.toggleTradeVisibilityBulk(ids);
  if (!sameSymbol) s.setChartContract(chartId, contract);
  s.setOrderContract(contract);
  useStore.getState().setPendingTradeFocus({ chartId, contractId: String(contract.id), from, to });
}

/**
 * Run by a chart once its candles are loaded: scrolls to a waiting trade, and to every
 * later one for the same symbol. Returns the unsubscribe function.
 */
export function watchTradeFocus(
  refs: ChartRefs,
  chartId: ChartId,
  contractId: string,
  loadOlder: () => Promise<void>,
): () => void {
  let disposed = false;

  async function apply() {
    const target = useStore.getState().pendingTradeFocus;
    if (!target || target.chartId !== chartId || target.contractId !== contractId) return;
    useStore.getState().clearPendingTradeFocus();

    const firstBarSec = () => (refs.bars.current.length > 0 ? toSec(refs.bars.current[0].t) : Infinity);
    for (let i = 0; i < MAX_OLDER_FETCHES && firstBarSec() > target.from; i++) {
      const before = firstBarSec();
      await loadOlder();
      if (disposed) return;
      if (firstBarSec() === before) break;
    }

    const chart = refs.chart.current;
    const series = refs.series.current;
    if (!chart || !series) return;
    if (firstBarSec() > target.from) {
      showToast('warning', 'Trade not on chart', 'Price history does not go back that far on this timeframe.');
      return;
    }

    ensureWindowCovers(refs, target.from);
    const candles = series.data();
    const ts = chart.timeScale();
    const visible = ts.getVisibleLogicalRange();
    chart.priceScale('right').applyOptions({ autoScale: true });
    ts.setVisibleLogicalRange(focusRange(
      candleIndexAt(candles as { time: UTCTimestamp }[], target.from),
      candleIndexAt(candles as { time: UTCTimestamp }[], target.to),
      visible ? visible.to - visible.from : DEFAULT_VISIBLE_BARS,
    ));
    // Fit the price axis to the trade, then hand vertical dragging back to the user.
    await nextChartFrame();
    if (!disposed) refs.chart.current?.priceScale('right').applyOptions({ autoScale: false });
  }

  // A request left over from a symbol this chart never showed must not fire later.
  const waiting = useStore.getState().pendingTradeFocus;
  if (waiting && waiting.chartId === chartId && waiting.contractId !== contractId) {
    useStore.getState().clearPendingTradeFocus();
  }
  void apply();

  const unsubscribe = useStore.subscribe((s, prev) => {
    if (s.pendingTradeFocus !== prev.pendingTradeFocus) void apply();
  });
  return () => { disposed = true; unsubscribe(); };
}
