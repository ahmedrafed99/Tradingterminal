import { useCallback, useEffect, useRef, useState } from 'react';
import { MismatchDirection, type MouseEventParams } from 'lightweight-charts';
import type { Bar, Contract } from '../../../services/marketDataService';
import type { Timeframe } from '../../../store/useStore';
import { useStore } from '../../../store/useStore';
import { realtimeService } from '../../../services/realtimeService';
import { getSchedule } from '../../../utils/marketHours';
import { isTyping } from '../../../utils/dom';
import { getEffectiveShortcuts, matchesShortcut } from '../../../constants/shortcuts';
import { barToCandle, getCandlePeriodSeconds } from '../barUtils';
import { ensureWindowCovers, firstIndexAtOrAfter, setFutureWhitespace, windowCandles } from '../barWindow';
import type { ChartId, ChartRefs } from '../hooks/types';
import { REPLAY_BASE_INTERVAL_MS, shiftSpeed, useReplayStore, type ReplayPhase } from './replayStore';

const secOf = (b: Bar) => Math.floor(new Date(b.t).getTime() / 1000);

/** Bar time at chart x — the bar whose slot contains x, clamped to the drawn bars. */
function barTimeAtX(refs: Pick<ChartRefs, 'series' | 'chart'>, x: number): number | null {
  const series = refs.series.current;
  const ts = refs.chart.current?.timeScale();
  if (!series || !ts) return null;
  const count = series.data().length;
  if (count === 0) return null;
  const logical = ts.coordinateToLogical(x);
  if (logical === null) return null;
  const idx = Math.max(0, Math.min(count - 1, Math.round(logical)));
  const d = series.dataByIndex(idx, MismatchDirection.NearestLeft);
  return d ? (d.time as number) : null;
}

/**
 * Keep the price scale exactly as it is: hiding the bars after the replay point
 * would otherwise make it re-fit to the remaining bars (a vertical zoom jump).
 * `restore` remembers the auto-fit setting to put back on exit.
 */
function freezePriceScale(refs: Pick<ChartRefs, 'chart'>, restore: { current: boolean | null }): void {
  const scale = refs.chart.current?.priceScale('right');
  if (!scale || restore.current !== null) return;
  const range = scale.getVisibleRange();
  restore.current = scale.options().autoScale;
  scale.setAutoScale(false);
  if (range) scale.setVisibleRange(range);
}

function unfreezePriceScale(refs: Pick<ChartRefs, 'chart'>, restore: { current: boolean | null }): void {
  const scale = refs.chart.current?.priceScale('right');
  if (scale && restore.current !== null) scale.setAutoScale(restore.current);
  restore.current = null;
}

/** Move the replay point (null = no replay); read by the bar loaders and volume. */
function setReplayEnd(refs: Pick<ChartRefs, 'replay'>, endSec: number | null): void {
  refs.replay.current = endSec === null ? null : { endSec };
}

export interface BarReplayApi {
  /** Null when this chart is not in replay. */
  phase: ReplayPhase | null;
  /** Time (unix s) of the bar under the curtain line while picking. */
  pickSec: number | null;
  /**
   * While picking: false = the line follows the mouse; true = a click placed it
   * and it stays put (so the mouse can reach play). Clicking the chart toggles.
   */
  pickLocked: boolean;
  /** Time (unix s) of the last bar shown while replaying. */
  cursorSec: number | null;
  speed: number;
  setSpeed: (speed: number) => void;
  /** One speed step down / up (see REPLAY_SPEEDS). */
  slower: () => void;
  faster: () => void;
  /** Start the replay from the curtain line. */
  start: () => void;
  togglePlay: () => void;
  stepForward: () => void;
  stepBack: () => void;
  /** Go back to choosing a start bar. */
  repick: () => void;
  exit: () => void;
}

/**
 * Bar replay for one chart. While a replay runs, the candle series only holds
 * bars up to the replay point (refs.replay.endSec) and they are revealed one at
 * a time. Live data keeps loading into refs.bars in the background (the bar
 * loaders skip drawing it, see useRealtimeQuotes), so leaving the replay just
 * redraws the up-to-date chart.
 */
export function useBarReplay(
  refs: ChartRefs,
  chartId: ChartId,
  contract: Contract | null,
  timeframe: Timeframe,
): BarReplayApi {
  const phase = useReplayStore((s) => (s.chartId === chartId ? s.phase : null));
  const speed = useReplayStore((s) => s.speed);
  const setSpeed = useReplayStore((s) => s.setSpeed);
  const [pickSec, setPickSec] = useState<number | null>(null);
  const [pickLocked, setPickLocked] = useState(false);
  const [cursorSec, setCursorSec] = useState<number | null>(null);
  // Price-scale auto-fit setting from before the replay froze it (null = not frozen).
  const priceScaleRestore = useRef<boolean | null>(null);

  const periodSec = getCandlePeriodSeconds(timeframe);
  const marketType = contract?.marketType;

  /** Show `bar` as the current one: price label, drawings' last-bar anchor. */
  const showAsLast = useCallback((bar: Bar) => {
    const cd = refs.countdown.current;
    cd?.updatePrice(bar.c, false);
    cd?.setOpen(bar.o);
    cd?.setLive(false);
    refs.drawingsPrimitive.current?.setCountdownPrice(bar.c, cd?.getTimerOffset() ?? 0);
    refs.drawingsPrimitive.current?.setLastBarTime(secOf(bar));
  }, [refs]);

  /** Redraw the series with bars up to endSec, keeping the current view. */
  const drawUpTo = useCallback((endSec: number) => {
    const series = refs.series.current;
    const ts = refs.chart.current?.timeScale();
    if (!series || !ts) return;
    const view = ts.getVisibleLogicalRange();
    series.setData(windowCandles(refs.bars.current, refs.windowStartSec.current, endSec));
    setFutureWhitespace(refs, endSec, periodSec, marketType);
    if (view) ts.setVisibleLogicalRange(view);
  }, [refs, periodSec, marketType]);

  /** Hide every bar after `sec` and enter replay there. */
  const applyReplay = useCallback((sec: number): boolean => {
    const bars = refs.bars.current;
    const idx = firstIndexAtOrAfter(bars, sec + 1) - 1;
    if (idx < 0) return false;
    const bar = bars[idx];
    const endSec = secOf(bar);
    freezePriceScale(refs, priceScaleRestore);
    setReplayEnd(refs, endSec);
    ensureWindowCovers(refs, endSec);
    drawUpTo(endSec);
    showAsLast(bar);
    setCursorSec(endSec);
    return true;
  }, [refs, drawUpTo, showAsLast]);

  /** Leave replay: draw every bar again, back to the live price. */
  const restoreLive = useCallback((scrollToNow: boolean) => {
    if (!refs.replay.current) return;
    setReplayEnd(refs, null);
    const series = refs.series.current;
    const ts = refs.chart.current?.timeScale();
    if (!series || !ts) return;
    const view = ts.getVisibleLogicalRange();
    series.setData(windowCandles(refs.bars.current, refs.windowStartSec.current));
    const last = refs.lastBar.current;
    if (last) {
      setFutureWhitespace(refs, last.time as number, periodSec, marketType);
      const live = periodSec > 0 && getSchedule(marketType).isOpen();
      refs.countdown.current?.updatePrice(last.close, live);
      refs.countdown.current?.setOpen(last.open);
      refs.drawingsPrimitive.current?.setCountdownPrice(last.close, refs.countdown.current?.getTimerOffset() ?? 0);
      refs.drawingsPrimitive.current?.setLastBarTime(last.time as number);
    }
    if (scrollToNow) ts.scrollToRealTime();
    else if (view) ts.setVisibleLogicalRange(view);
    // Re-picking keeps the frozen price range (same view while choosing a new start).
    if (scrollToNow) unfreezePriceScale(refs, priceScaleRestore);
    setCursorSec(null);
  }, [refs, periodSec, marketType]);

  /** Reveal the next bar. False when there is none left (caught up with live). */
  const advance = useCallback((): boolean => {
    const r = refs.replay.current;
    const series = refs.series.current;
    if (!r || !series) return false;
    const bars = refs.bars.current;
    const i = firstIndexAtOrAfter(bars, r.endSec + 1);
    if (i >= bars.length) return false;
    const bar = bars[i];
    const endSec = secOf(bar);
    setReplayEnd(refs, endSec);
    series.update(barToCandle(bar));
    showAsLast(bar);
    setCursorSec(endSec);
    return true;
  }, [refs, showAsLast]);

  const retreat = useCallback(() => {
    const r = refs.replay.current;
    if (!r) return;
    const bars = refs.bars.current;
    const i = firstIndexAtOrAfter(bars, r.endSec) - 1;
    if (i < 0) return;
    const bar = bars[i];
    const endSec = secOf(bar);
    setReplayEnd(refs, endSec);
    ensureWindowCovers(refs, endSec);
    drawUpTo(endSec);
    showAsLast(bar);
    setCursorSec(endSec);
  }, [refs, drawUpTo, showAsLast]);

  /** Move the curtain line by `delta` bars (keyboard). Locks it so the mouse doesn't take it back. */
  const nudgePick = useCallback((delta: number) => {
    setPickLocked(true);
    setPickSec((cur) => {
      if (cur === null) return cur;
      const bars = refs.bars.current;
      const i = firstIndexAtOrAfter(bars, cur) + delta;
      if (i < 0 || i >= bars.length) return cur;
      const sec = secOf(bars[i]);
      return sec < refs.windowStartSec.current ? cur : sec;
    });
  }, [refs]);

  // ── Phase changes coming from the store (toolbar button, re-pick, exit) ──
  useEffect(() => useReplayStore.subscribe((s, prev) => {
    const now = s.chartId === chartId ? s.phase : null;
    const before = prev.chartId === chartId ? prev.phase : null;
    if (now === before) return;
    if (now === 'picking') {
      // Re-picking during a replay starts the line at the current replay bar.
      const resumeAt = refs.replay.current?.endSec ?? null;
      restoreLive(false);
      // Fresh start: line in the middle of what's on screen until the mouse moves.
      setPickSec(resumeAt ?? barTimeAtX(refs, (refs.chart.current?.timeScale().width() ?? 0) / 2));
      setPickLocked(false);
    } else if (now === null) {
      restoreLive(true);
      setPickSec(null);
    }
  }), [chartId, refs, restoreLive]);

  // ── Choosing the start bar: the line follows the mouse; a click places it, another click frees it ──
  useEffect(() => {
    const chart = refs.chart.current;
    if (phase !== 'picking' || !chart) return;
    const onMove = (p: MouseEventParams) => {
      if (pickLocked || !p.point) return;
      const sec = barTimeAtX(refs, p.point.x);
      if (sec !== null) setPickSec(sec);
    };
    // Library click events only fire for clicks, not for drags (panning the chart).
    const onClick = (p: MouseEventParams) => {
      if (!p.point) return;
      const sec = barTimeAtX(refs, p.point.x);
      if (sec !== null) setPickSec(sec);
      setPickLocked((locked) => !locked);
    };
    chart.subscribeCrosshairMove(onMove);
    chart.subscribeClick(onClick);
    return () => {
      chart.unsubscribeCrosshairMove(onMove);
      chart.unsubscribeClick(onClick);
    };
  }, [phase, pickLocked, refs]);

  // ── Playback ──
  useEffect(() => {
    if (phase !== 'playing') return;
    const id = window.setInterval(() => {
      if (!advance()) useReplayStore.getState().setPhase('paused');
    }, REPLAY_BASE_INTERVAL_MS / speed);
    return () => window.clearInterval(id);
  }, [phase, speed, advance]);

  // ── Leave replay when the instrument, timeframe or connection changes, or on unmount ──
  useEffect(() => {
    const leave = () => {
      if (useReplayStore.getState().chartId !== chartId) return;
      setReplayEnd(refs, null); // the chart reloads its bars itself
      unfreezePriceScale(refs, priceScaleRestore);
      useReplayStore.getState().exit();
    };
    realtimeService.onMarketReconnect(leave);
    return () => {
      realtimeService.offMarketReconnect(leave);
      leave();
    };
  }, [chartId, contract?.id, timeframe.unit, timeframe.unitNumber, refs]);

  // ── Actions ──
  const start = useCallback(() => {
    if (pickSec === null) return;
    if (applyReplay(pickSec)) useReplayStore.getState().setPhase('paused');
  }, [pickSec, applyReplay]);

  const togglePlay = useCallback(() => {
    const store = useReplayStore.getState();
    if (phase === 'playing') store.setPhase('paused');
    else if (phase === 'paused') store.setPhase('playing');
    else if (phase === 'picking' && pickSec !== null && applyReplay(pickSec)) store.setPhase('playing');
  }, [phase, pickSec, applyReplay]);

  const stepForward = useCallback(() => {
    if (phase === 'picking') nudgePick(1);
    else if (phase === 'paused') advance();
  }, [phase, nudgePick, advance]);

  const stepBack = useCallback(() => {
    if (phase === 'picking') nudgePick(-1);
    else if (phase === 'paused') retreat();
  }, [phase, nudgePick, retreat]);

  const repick = useCallback(() => {
    if (typeof chartId === 'number') useReplayStore.getState().pick(chartId);
  }, [chartId]);

  const exit = useCallback(() => useReplayStore.getState().exit(), []);

  const slower = useCallback(() => { const s = useReplayStore.getState(); s.setSpeed(shiftSpeed(s.speed, -1)); }, []);
  const faster = useCallback(() => { const s = useReplayStore.getState(); s.setSpeed(shiftSpeed(s.speed, 1)); }, []);

  // ── Keyboard shortcuts (configurable in Settings → Shortcuts) ──
  useEffect(() => {
    if (phase === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const keys = getEffectiveShortcuts(useStore.getState().customShortcuts);
      const run = (fn: () => void) => { e.preventDefault(); fn(); };
      if (phase === 'picking' && matchesShortcut(e, keys['replay.start'])) run(start);
      else if (matchesShortcut(e, keys['replay.playPause'])) run(togglePlay);
      else if (matchesShortcut(e, keys['replay.stepForward'])) run(stepForward);
      else if (matchesShortcut(e, keys['replay.stepBack'])) run(stepBack);
      else if (matchesShortcut(e, keys['replay.faster'])) run(faster);
      else if (matchesShortcut(e, keys['replay.slower'])) run(slower);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, start, togglePlay, stepForward, stepBack, faster, slower]);

  return {
    phase, pickSec, pickLocked, cursorSec, speed, setSpeed, slower, faster,
    start, togglePlay, stepForward, stepBack, repick, exit,
  };
}
