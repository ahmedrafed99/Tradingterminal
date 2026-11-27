import type { CandlestickData, UTCTimestamp } from 'lightweight-charts';
import type { Bar } from '../../services/marketDataService';
import { barToCandle } from './barUtils';
import type { ChartRefs } from './hooks/types';

/**
 * Rendered bar window.
 *
 * A chart keeps its full bar history in refs.bars (drawings, FRVP, ruler and
 * crosshair lookups use it), but only hands the chart library the bars from
 * refs.windowStartSec onward. Loading 20k candles into the library is the
 * single most expensive step of opening a chart, while only ~100 are on screen.
 * Scrolling near the left edge widens the window (see expandWindowStart).
 */

/** Bars rendered when a chart opens. */
export const INITIAL_WINDOW_BARS = 1500;
/** Bars added each time the user scrolls near the window's left edge. */
export const EXPAND_WINDOW_BARS = 2000;
/** Bars of padding kept before the earliest time something on the chart is anchored to. */
const ANCHOR_PADDING_BARS = 20;

const barSec = (b: Bar) => Math.floor(new Date(b.t).getTime() / 1000);

/** Index of the first bar with time >= sec (bars sorted ascending). */
export function firstIndexAtOrAfter(bars: Bar[], sec: number): number {
  let lo = 0, hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (barSec(bars[mid]) < sec) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/**
 * Window start (unix seconds) for a freshly loaded chart: the last
 * INITIAL_WINDOW_BARS bars, widened to include anchorSec (earliest drawing,
 * drill-down target...) when given.
 */
export function initialWindowStart(bars: Bar[], anchorSec: number | null): number {
  if (bars.length === 0) return 0;
  let idx = Math.max(0, bars.length - INITIAL_WINDOW_BARS);
  if (anchorSec != null) {
    const anchorIdx = Math.max(0, firstIndexAtOrAfter(bars, anchorSec) - ANCHOR_PADDING_BARS);
    if (anchorIdx < idx) idx = anchorIdx;
  }
  return barSec(bars[idx]);
}

/** New, earlier window start after scrolling to the left edge, or null when every loaded bar is already rendered. */
export function expandWindowStart(bars: Bar[], windowStartSec: number): number | null {
  const idx = firstIndexAtOrAfter(bars, windowStartSec);
  if (idx <= 0) return null;
  return barSec(bars[Math.max(0, idx - EXPAND_WINDOW_BARS)]);
}

/**
 * Widen the rendered window so it reaches back to `sec` (Go to date, time sync
 * from another pane...). Keeps the current view. Returns true if it changed.
 * Only covers bars already in memory; older history still loads on scroll.
 */
export function ensureWindowCovers(
  refs: Pick<ChartRefs, 'bars' | 'windowStartSec' | 'series' | 'chart'>,
  sec: number,
): boolean {
  const bars = refs.bars.current;
  const series = refs.series.current;
  if (!series || bars.length === 0 || sec >= refs.windowStartSec.current) return false;
  const idx = Math.max(0, firstIndexAtOrAfter(bars, sec) - ANCHOR_PADDING_BARS);
  const newStart = barSec(bars[idx]);
  if (newStart >= refs.windowStartSec.current) return false;
  const ts = refs.chart.current?.timeScale();
  const visibleRange = ts?.getVisibleRange() ?? null;
  refs.windowStartSec.current = newStart;
  series.setData(windowCandles(bars, newStart));
  if (visibleRange) ts!.setVisibleRange(visibleRange);
  return true;
}

/** Candles for the rendered window. */
export function windowCandles(bars: Bar[], windowStartSec: number): CandlestickData<UTCTimestamp>[] {
  const start = firstIndexAtOrAfter(bars, windowStartSec);
  const out = new Array<CandlestickData<UTCTimestamp>>(bars.length - start);
  for (let i = start; i < bars.length; i++) out[i - start] = barToCandle(bars[i]);
  return out;
}

/**
 * Resolves on the next free frame, after paint, handing out one slot per frame.
 * Charts that load together (a new layout) each get their own frame instead of
 * stacking their setup into one long freeze, and the layout paints first.
 */
let slotChain: Promise<void> = Promise.resolve();
export function nextChartFrame(): Promise<void> {
  const slot = slotChain.then(
    () => new Promise<void>((resolve) => {
      // Hidden tabs get no animation frames — don't stall loading there.
      if (document.hidden) { setTimeout(resolve, 0); return; }
      requestAnimationFrame(() => setTimeout(resolve, 0));
    }),
  );
  slotChain = slot;
  return slot;
}
