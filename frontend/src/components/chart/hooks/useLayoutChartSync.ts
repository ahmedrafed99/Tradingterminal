import { useEffect, type MutableRefObject } from 'react';
import type { IChartApi, ISeriesApi, MouseEventParams, Time, IRange } from 'lightweight-charts';
import type { CandlestickChartHandle } from '../CandlestickChart';
interface SyncOptions {
  crosshair: boolean;
  time: boolean;
}

interface Peer {
  index: number;
  chart: IChartApi;
  series: ISeriesApi<'Candlestick'>;
}

/** Frames to wait for every chart to exist before syncing the ones that do (empty panes never mount one). */
const MAX_WAIT_FRAMES = 30;
/** Delay before clearing peers when the crosshair leaves a chart — lets the quick-order (+) hover keep it. */
const CLEAR_DELAY_MS = 16;

/**
 * Keeps the charts of a multi-chart layout in sync:
 *  - crosshair: the chart under the mouse drives a crosshair (same time + price) on every other chart
 *  - time: scrolling / zooming the chart under the mouse moves every other chart to the same time range
 *
 * The chart the mouse is physically inside (mouseenter/mouseleave on its panel) is the only one allowed
 * to drive the others, which blocks echoes from the programmatic crosshair moves on the peers.
 */
export function useLayoutChartSync(
  handles: MutableRefObject<(CandlestickChartHandle | null)[]>,
  panels: MutableRefObject<(HTMLDivElement | null)[]>,
  count: number,
  { crosshair, time }: SyncOptions,
  /** Changes whenever charts may have been created / destroyed (re-subscribes). */
  resubscribeKey: string,
): void {
  useEffect(() => {
    if (count < 2 || (!crosshair && !time)) return;

    let cancelled = false;
    let retryId = 0;
    let waited = 0;
    let unsubscribe: (() => void) | null = null;

    const indices = Array.from({ length: count }, (_, i) => i);
    const handle = (i: number) => handles.current[i] ?? null;

    // Chart the mouse is physically inside — the only one that may drive the others.
    let focus: number | null = null;
    const clearTimers = new Map<number, ReturnType<typeof setTimeout>>();
    // Charts whose next crosshair callback is the echo of our own clear (LWC fires it async).
    const clearing = new Set<number>();

    const cancelTimer = (i: number) => {
      const t = clearTimers.get(i);
      if (t) { clearTimeout(t); clearTimers.delete(i); }
    };
    const resetFocus = () => {
      focus = null;
      indices.forEach((i) => handle(i)?.setPeerHovered(false));
      clearTimers.forEach((t) => clearTimeout(t));
      clearTimers.clear();
    };
    const enterHandlers = indices.map((i) => () => { focus = i; });
    const panelEls = indices.map((i) => panels.current[i] ?? null);
    panelEls.forEach((el, i) => {
      el?.addEventListener('mouseenter', enterHandlers[i]);
      el?.addEventListener('mouseleave', resetFocus);
    });

    function subscribe(peers: Peer[]) {
      const others = (i: number) => peers.filter((p) => p.index !== i);

      /**
       * A peer's chart can be removed (layout shrank) before this effect re-runs.
       * Calling into a removed chart throws "Object is disposed" — skip it.
       */
      const isLive = (p: Peer) => handle(p.index)?.getChartApi() === p.chart;

      const clearPeer = (p: Peer) => {
        if (!isLive(p)) return;
        clearing.add(p.index);
        p.chart.clearCrosshairPosition();
        handle(p.index)?.setCrosshairPrice(null);
        handle(p.index)?.setPeerHovered(false);
      };

      /**
       * LWC throws ("Value is null") when the peer has no bars in view, e.g. an
       * empty pane whose instrument has no data. It has no public check for that,
       * so treat the throw as "nothing to show" and clear the peer instead.
       */
      const setPeerCrosshair = (p: Peer, price: number, t: Time) => {
        if (!isLive(p)) return;
        try {
          p.chart.setCrosshairPosition(price, t, p.series);
          handle(p.index)?.setCrosshairPrice(price);
        } catch {
          clearPeer(p);
        }
      };

      const movePeer = (p: Peer, price: number, t: Time) => {
        if (!isLive(p)) return;
        const range = p.chart.timeScale().getVisibleRange();
        const bar = t as number;
        if (!range || bar < (range.from as number) || bar > (range.to as number)) {
          clearPeer(p);
        } else {
          setPeerCrosshair(p, price, t);
        }
      };

      const cleanups: (() => void)[] = [];

      if (crosshair) {
        for (const src of peers) {
          const onMove = (param: MouseEventParams) => {
            if (clearing.has(src.index)) { clearing.delete(src.index); return; }
            if (focus !== null && focus !== src.index) return;
            for (const p of peers) handle(p.index)?.setPeerHovered(p.index !== src.index);

            if (!param.time || !param.point) {
              // Mouse left the plot (maybe onto the quick-order button) — clear peers a frame later
              cancelTimer(src.index);
              clearTimers.set(src.index, setTimeout(() => {
                clearTimers.delete(src.index);
                if (!handle(src.index)?.isQoHovered()) others(src.index).forEach(clearPeer);
              }, CLEAR_DELAY_MS));
              return;
            }
            cancelTimer(src.index);
            const price = src.series.coordinateToPrice(param.point.y);
            if (price == null) { others(src.index).forEach(clearPeer); return; }
            for (const p of others(src.index)) movePeer(p, price, param.time);
          };
          src.chart.subscribeCrosshairMove(onMove);

          // Quick-order drag moves the crosshair directly — mirror it without the async callback lag
          handle(src.index)?.setPeerSync((price, t) => {
            for (const p of others(src.index)) setPeerCrosshair(p, price, t as Time);
          });

          cleanups.push(() => {
            src.chart.unsubscribeCrosshairMove(onMove);
            handle(src.index)?.setPeerSync(null);
          });
        }
      }

      if (time) {
        for (const src of peers) {
          const onRange = (range: IRange<Time> | null) => {
            if (!range || focus !== src.index) return;
            for (const p of others(src.index)) {
              if (!isLive(p)) continue;
              try {
                // Peers render only a recent window of bars — widen it so they can follow.
                handle(p.index)?.ensureTimeRendered(range.from as number);
                p.chart.timeScale().setVisibleRange(range);
              } catch {
                // Peer has no bars yet (still loading) — it can't follow; skip it.
              }
            }
          };
          src.chart.timeScale().subscribeVisibleTimeRangeChange(onRange);
          cleanups.push(() => src.chart.timeScale().unsubscribeVisibleTimeRangeChange(onRange));
        }
      }

      unsubscribe = () => cleanups.forEach((fn) => fn());
    }

    function trySubscribe() {
      if (cancelled) return;
      const peers: Peer[] = [];
      for (const i of indices) {
        const chart = handle(i)?.getChartApi();
        const series = handle(i)?.getSeriesApi();
        if (chart && series) peers.push({ index: i, chart, series });
      }
      if (peers.length < count && waited++ < MAX_WAIT_FRAMES) {
        retryId = requestAnimationFrame(trySubscribe);
        return;
      }
      if (peers.length >= 2) subscribe(peers);
    }

    trySubscribe();

    return () => {
      cancelled = true;
      cancelAnimationFrame(retryId);
      clearTimers.forEach((t) => clearTimeout(t));
      unsubscribe?.();
      panelEls.forEach((el, i) => {
        el?.removeEventListener('mouseenter', enterHandlers[i]);
        el?.removeEventListener('mouseleave', resetFocus);
      });
    };
  }, [count, crosshair, time, resubscribeKey, handles, panels]);
}
