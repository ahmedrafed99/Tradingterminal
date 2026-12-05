import { useEffect, useState, useCallback } from 'react';
import type { MouseEventParams, Time } from 'lightweight-charts';
import type { ChartRefs } from './types';
import type { Bar } from '../../../services/marketDataService';
import { getCandlePeriodSeconds } from '../barUtils';
import { useStore, type Timeframe } from '../../../store/useStore';

export interface ContextMenuState {
  x: number;
  y: number;
  /** Bar under the cursor — null when the click wasn't on a candle ("Open bar in timeframe" hidden). */
  candleTime: number | null;
  candleSeconds: number;
  /** Price at the cursor (for "Create alert"). */
  price: number | null;
}

export interface TimeScaleMenuState {
  x: number;
  y: number;
}

function findBarByTime(bars: Bar[], utcSeconds: number): Bar | null {
  let lo = 0, hi = bars.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = Math.floor(new Date(bars[mid].t).getTime() / 1000);
    if (t === utcSeconds) return bars[mid];
    if (t < utcSeconds) lo = mid + 1;
    else hi = mid - 1;
  }
  return null;
}

export function useChartContextMenu(
  refs: ChartRefs,
  timeframe: Timeframe,
  /** When true the menu opens anywhere on the price pane (it has rows that need no candle), not only on candles. */
  opensAnywhere = false,
): {
  menuState: ContextMenuState | null;
  closeMenu: () => void;
  timeScaleMenuState: TimeScaleMenuState | null;
  closeTimeScaleMenu: () => void;
} {
  const [menuState, setMenuState] = useState<ContextMenuState | null>(null);
  const [timeScaleMenuState, setTimeScaleMenuState] = useState<TimeScaleMenuState | null>(null);

  const closeMenu = useCallback(() => setMenuState(null), []);
  const closeTimeScaleMenu = useCallback(() => setTimeScaleMenuState(null), []);

  useEffect(() => {
    const container = refs.container.current;
    if (!container) return;

    function setCursorOnCanvases(cursor: string) {
      container!.querySelectorAll('canvas').forEach((c) => { c.style.cursor = cursor; });
    }

    function isOverCandle(utcSeconds: number, pointY: number): boolean {
      const bar = findBarByTime(refs.bars.current, utcSeconds);
      if (!bar) return false;
      const series = refs.series.current;
      const highY = series?.priceToCoordinate(bar.h) ?? null;
      const lowY  = series?.priceToCoordinate(bar.l) ?? null;
      if (highY == null || lowY == null) return false;
      return pointY >= highY && pointY <= lowY;
    }

    function handleContextMenu(e: MouseEvent) {
      e.preventDefault();
      // Suppress chart menu while any drawing tool is active
      if (useStore.getState().activeTool !== 'select') return;
      const chart = refs.chart.current;
      if (!chart) return;

      const timeScaleRow = chart.chartElement().querySelector('table tr:last-child');
      if (timeScaleRow && e.clientY >= timeScaleRow.getBoundingClientRect().top) {
        setMenuState(null);
        setTimeScaleMenuState({ x: e.clientX, y: timeScaleRow.getBoundingClientRect().top });
        return;
      }

      const firstRow = chart.chartElement().querySelector('table tr:first-child');
      if (firstRow) {
        const cells = firstRow.querySelectorAll('td');
        if (cells.length >= 2) {
          const priceScaleCell = cells[cells.length - 1];
          if (e.clientX >= priceScaleCell.getBoundingClientRect().left) return;
        }
      }

      const rect = container!.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      // priceToCoordinate returns pane-relative Y; find the pane canvas top to match.
      // Falls back to container top if the canvas isn't found (single-pane charts always have it).
      const paneCanvas = chart.chartElement().querySelector('tr:first-child td:first-child canvas') as HTMLCanvasElement | null;
      const localY = e.clientY - (paneCanvas?.getBoundingClientRect().top ?? rect.top);
      const time = chart.timeScale().coordinateToTime(localX);
      const lastBar = refs.lastBar.current;
      const onCandle = time != null
        && !(lastBar && (time as number) > (lastBar.time as number))
        && isOverCandle(time as number, localY);
      const price = refs.series.current?.coordinateToPrice(localY) ?? null;

      if (!onCandle && !(opensAnywhere && price != null)) return;

      setTimeScaleMenuState(null);
      setMenuState({
        x: e.clientX,
        y: e.clientY,
        candleTime: onCandle ? (time as number) : null,
        candleSeconds: getCandlePeriodSeconds(timeframe),
        price: price as number | null,
      });
    }

    const chart = refs.chart.current;
    let unsubCrosshair: (() => void) | null = null;
    if (chart) {
      const handler = (param: MouseEventParams<Time>) => {
        if (!param.time || !param.point) { setCursorOnCanvases(''); return; }
        // Hand over a candle, or over an indicator line (double-click opens its settings)
        const onCandle = (param.paneIndex ?? 0) === 0 && isOverCandle(param.time as number, param.point.y);
        const onIndicator = refs.studies.current?.isLineAt(param) ?? false;
        setCursorOnCanvases(onCandle || onIndicator ? 'pointer' : '');
      };
      chart.subscribeCrosshairMove(handler);
      unsubCrosshair = () => chart.unsubscribeCrosshairMove(handler);
    }

    container.addEventListener('contextmenu', handleContextMenu);
    return () => {
      container.removeEventListener('contextmenu', handleContextMenu);
      unsubCrosshair?.();
      setCursorOnCanvases('');
    };
  }, [refs, timeframe, opensAnywhere]);

  return { menuState, closeMenu, timeScaleMenuState, closeTimeScaleMenu };
}
