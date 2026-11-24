import type { MarketKind, NativeInterval, PublicBar, PublicProvider } from './types';

/** BarUnit codes used by the frontend: 1 Second, 2 Minute, 3 Hour, 4 Day, 5 Week, 6 Month, 7 Tick. */
const UNIT_SECONDS: Record<number, number> = {
  1: 1,
  2: 60,
  3: 3600,
  4: 86_400,
  5: 604_800,
  6: 2_592_000,
};

export interface CandleRequest {
  market: MarketKind;
  symbol: string;
  unit: number;
  unitNumber: number;
  startMs: number;
  endMs: number;
  limit: number;
}

export class UnsupportedTimeframeError extends Error {}

const RETRY_ATTEMPTS = 5;
const RETRY_BASE_DELAY_MS = 400;

function isRateLimited(err: unknown): boolean {
  const status = (err as { response?: { status?: number } })?.response?.status;
  if (status === 429 || status === 418) return true;
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return msg.includes('too many') || msg.includes('rate limit');
}

/** Exchanges throttle bursts of history requests; back off and retry instead of failing the chart. */
async function withBackoff<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= RETRY_ATTEMPTS || !isRateLimited(err)) throw err;
      await new Promise((r) => setTimeout(r, RETRY_BASE_DELAY_MS * 2 ** attempt));
    }
  }
}

/**
 * Pick the coarsest native interval that divides the requested period evenly,
 * so the result can be built by aggregating (or used as-is when equal).
 * Weeks and months can't be aggregated safely — they need an exact native match.
 */
export function pickNativeInterval(
  provider: PublicProvider,
  market: MarketKind,
  unit: number,
  unitNumber: number,
): { native: NativeInterval; periodSec: number } {
  const base = UNIT_SECONDS[unit];
  if (!base) throw new UnsupportedTimeframeError('Tick charts are not available for this exchange');
  const periodSec = base * unitNumber;
  const usable = provider.intervals.filter((i) => !i.markets || i.markets.includes(market));

  if (unit >= 5) {
    const exact = usable.find((i) => i.sec === periodSec);
    if (!exact) throw new UnsupportedTimeframeError('This timeframe is not available for this exchange');
    return { native: exact, periodSec };
  }

  const candidates = usable.filter((i) => i.sec <= periodSec && periodSec % i.sec === 0);
  if (candidates.length === 0) {
    throw new UnsupportedTimeframeError('This timeframe is not available for this exchange');
  }
  const native = candidates.reduce((a, b) => (b.sec > a.sec ? b : a));
  return { native, periodSec };
}

function aggregate(bars: PublicBar[], periodSec: number): PublicBar[] {
  const out: PublicBar[] = [];
  let bucket = -1;
  let cur: PublicBar | null = null;
  for (const b of bars) {
    const sec = Math.floor(new Date(b.t).getTime() / 1000);
    const start = Math.floor(sec / periodSec) * periodSec;
    if (start !== bucket || !cur) {
      if (cur) out.push(cur);
      bucket = start;
      cur = { t: new Date(start * 1000).toISOString(), o: b.o, h: b.h, l: b.l, c: b.c, v: b.v };
    } else {
      if (b.h > cur.h) cur.h = b.h;
      if (b.l < cur.l) cur.l = b.l;
      cur.c = b.c;
      cur.v += b.v;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * Fetch candles for any timeframe from an exchange that only serves some.
 * Time windows are computed up front (not by walking cursors) so pages can be
 * requested in parallel, newest window first.
 */
export async function retrieveCandles(provider: PublicProvider, req: CandleRequest): Promise<PublicBar[]> {
  const { native, periodSec } = pickNativeInterval(provider, req.market, req.unit, req.unitNumber);
  const ratio = periodSec / native.sec;
  const nativeWanted = req.limit * ratio;
  const windowMs = provider.pageLimit * native.sec * 1000;

  const windows: Array<{ startMs: number; endMs: number }> = [];
  let end = req.endMs;
  while (
    end > req.startMs &&
    windows.length < provider.maxPages &&
    windows.length * provider.pageLimit < nativeWanted
  ) {
    const start = Math.max(req.startMs, end - windowMs + 1);
    windows.push({ startMs: start, endMs: end });
    end = start - 1;
  }

  const results: PublicBar[][] = new Array(windows.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (next < windows.length) {
      const idx = next++;
      const w = windows[idx];
      results[idx] = await withBackoff(() =>
        provider.fetchPage({
          market: req.market,
          symbol: req.symbol,
          interval: native,
          startMs: w.startMs,
          endMs: w.endMs,
        }),
      );
    }
  }
  await Promise.all(Array.from({ length: Math.min(provider.concurrency, windows.length) }, worker));

  const bySec = new Map<number, PublicBar>();
  for (const page of results) {
    for (const b of page ?? []) {
      const ms = new Date(b.t).getTime();
      if (ms < req.startMs || ms > req.endMs) continue;
      bySec.set(Math.floor(ms / 1000), b);
    }
  }
  let bars = [...bySec.entries()].sort((a, b) => a[0] - b[0]).map(([, b]) => b);
  if (ratio > 1) bars = aggregate(bars, periodSec);
  return bars.length > req.limit ? bars.slice(bars.length - req.limit) : bars;
}
