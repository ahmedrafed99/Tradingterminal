import type { LineData, UTCTimestamp, WhitespaceData } from 'lightweight-charts';
import { floorToCandlePeriod, generateWhitespace } from './barUtils';
import { isTimestampInCMETradingSession } from '../../utils/marketHours';
import type { ChartRefs } from './hooks/types';

/**
 * Time axis for a chart that has no candles yet, so the axis shows and the
 * crosshair follows the mouse while bars load. The times are worked out from the
 * clock and the timeframe; no prices are involved (the price scale stays empty).
 */

/** Slots before now (≈ one screen of candles, matching the default view after a load). */
const PAST_SLOTS = 100;
/** Empty slots after the last one. */
const FUTURE_SLOTS = 50;
/** Empty space right of "now", in slots. */
const RIGHT_MARGIN_SLOTS = 10;

/** The last PAST_SLOTS period start times up to now, ascending. */
function recentSlots(periodSec: number, filter?: (t: number) => boolean): number[] {
  const slots: number[] = [];
  let t: number = floorToCandlePeriod(Date.now() / 1000, periodSec);
  // Extra headroom to walk back over closed periods (nights, weekends).
  for (let i = 0; i < PAST_SLOTS * 6 && slots.length < PAST_SLOTS; i++, t -= periodSec) {
    if (!filter || filter(t)) slots.push(t);
  }
  return slots.reverse();
}

/**
 * Show the placeholder timeline. Does nothing when candles are already on screen.
 * setFutureWhitespace replaces it once real bars arrive.
 */
export function showLoadingTimeline(
  refs: Pick<ChartRefs, 'series' | 'chart' | 'whitespaceSeries'>,
  periodSec: number,
  marketType: string | undefined,
): void {
  const series = refs.series.current;
  const ws = refs.whitespaceSeries.current;
  if (!series || !ws || series.data().length > 0) return;
  // Tick bars have no fixed period, so there are no times to show.
  if (periodSec <= 0) { ws.setData([]); return; }

  const filter = marketType === 'futures' ? isTimestampInCMETradingSession : undefined;
  const past = recentSlots(periodSec, filter);
  if (past.length === 0) return;

  // The chart library only draws a time axis once some series has a real value,
  // so the past slots carry invisible points rather than plain whitespace.
  const points: (LineData<UTCTimestamp> | WhitespaceData<UTCTimestamp>)[] = [
    ...past.map((t) => ({ time: t as UTCTimestamp, value: 0, color: 'transparent' })),
    ...generateWhitespace(past[past.length - 1], periodSec, FUTURE_SLOTS, filter),
  ];
  ws.setData(points);
  refs.chart.current?.timeScale().setVisibleLogicalRange({ from: 0, to: past.length + RIGHT_MARGIN_SLOTS });
}
