import { useEffect, useMemo, useRef, useState } from 'react';
import { realtimeService } from '../services/realtimeService';
import { marketDataService, type Contract } from '../services/marketDataService';

export interface WatchlistQuote {
  last: number | null;
  /** Previous daily close — the reference for Chg / Chg%. */
  prevClose: number | null;
}

const EMPTY: WatchlistQuote = { last: null, prevClose: null };
/** Live ticks are batched so a busy symbol doesn't re-render the panel on every trade. */
const FLUSH_MS = 250;
const PREV_CLOSE_REFRESH_MS = 5 * 60_000;
const DAY_MS = 86_400_000;
const DAILY_UNIT = 4;

/** Previous daily close, plus the latest close so quiet instruments show a price before their next trade. */
async function fetchDailyRef(contractId: string): Promise<{ prevClose: number | null; lastClose: number | null }> {
  const now = Date.now();
  const bars = await marketDataService.retrieveBars({
    contractId,
    live: false,
    unit: DAILY_UNIT,
    unitNumber: 1,
    startTime: new Date(now - 10 * DAY_MS).toISOString(),
    endTime: new Date(now).toISOString(),
    limit: 10,
    includePartialBar: true,
  });
  if (bars.length === 0) return { prevClose: null, lastClose: null };
  const sorted = [...bars].sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  const startOfUtcDay = Math.floor(now / DAY_MS) * DAY_MS;
  const last = sorted[sorted.length - 1];
  // The newest daily bar is today's (still forming) one → yesterday's close is the one before it.
  if (Date.parse(last.t) >= startOfUtcDay) {
    return { prevClose: sorted.length > 1 ? sorted[sorted.length - 2].c : null, lastClose: last.c };
  }
  return { prevClose: last.c, lastClose: last.c };
}

/**
 * Live last price + previous close for each watchlist instrument.
 * Subscriptions are ref-counted in the adapter, so this never disturbs the chart's own feed.
 */
export function useWatchlistQuotes(contracts: Contract[]): Record<string, WatchlistQuote> {
  const idsKey = useMemo(() => contracts.map((c) => c.id).join('|'), [contracts]);
  const [quotes, setQuotes] = useState<Record<string, WatchlistQuote>>({});
  const live = useRef(new Map<string, WatchlistQuote>());

  // Live prices
  useEffect(() => {
    const ids = idsKey ? idsKey.split('|') : [];
    const wanted = new Set(ids);
    let timer: ReturnType<typeof setTimeout> | null = null;

    const flush = () => {
      timer = null;
      setQuotes(Object.fromEntries(live.current));
    };
    const patch = (id: string, change: Partial<WatchlistQuote>) => {
      live.current.set(id, { ...(live.current.get(id) ?? EMPTY), ...change });
      if (!timer) timer = setTimeout(flush, FLUSH_MS);
    };
    const onQuote = (id: string, q: { lastPrice: number }) => {
      if (wanted.has(id)) patch(id, { last: q.lastPrice });
    };

    realtimeService.onQuote(onQuote);
    ids.forEach((id) => realtimeService.subscribeQuotes(id));

    // Previous close: once on change, then refreshed every few minutes.
    let cancelled = false;
    const loadPrevCloses = () => {
      ids.forEach((id) => {
        fetchDailyRef(id)
          .then(({ prevClose, lastClose }) => {
            if (cancelled) return;
            const change: Partial<WatchlistQuote> = {};
            if (prevClose !== null) change.prevClose = prevClose;
            // Live trades always win; this only fills a symbol that hasn't traded yet.
            if (lastClose !== null && live.current.get(id)?.last == null) change.last = lastClose;
            if (Object.keys(change).length) patch(id, change);
          })
          .catch(() => { /* leave Chg blank for this symbol */ });
      });
    };
    loadPrevCloses();
    const refresh = setInterval(loadPrevCloses, PREV_CLOSE_REFRESH_MS);

    return () => {
      cancelled = true;
      clearInterval(refresh);
      if (timer) clearTimeout(timer);
      realtimeService.offQuote(onQuote);
      ids.forEach((id) => realtimeService.unsubscribeQuotes(id));
    };
  }, [idsKey]);

  return quotes;
}
