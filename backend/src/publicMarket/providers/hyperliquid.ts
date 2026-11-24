import type { MarketKind, NativeInterval, PublicBar, PublicProvider, RawSymbol } from '../types';
import { postJson, toStep, toTick } from './http';

const INFO = 'https://api.hyperliquid.xyz/info';

const intervals: NativeInterval[] = [
  { sec: 60, param: '1m' },
  { sec: 180, param: '3m' },
  { sec: 300, param: '5m' },
  { sec: 900, param: '15m' },
  { sec: 1800, param: '30m' },
  { sec: 3600, param: '1h' },
  { sec: 7200, param: '2h' },
  { sec: 14_400, param: '4h' },
  { sec: 28_800, param: '8h' },
  { sec: 43_200, param: '12h' },
  { sec: 86_400, param: '1d' },
  { sec: 604_800, param: '1w' },
  { sec: 2_592_000, param: '1M' },
];

interface HlMeta {
  universe: Array<{ name: string; szDecimals: number; isDelisted?: boolean }>;
}

interface HlCandle {
  t: number;
  o: string;
  h: string;
  l: string;
  c: string;
  v: string;
}

// Perpetual prices allow at most 6 decimals minus the size decimals.
const MAX_PERP_DECIMALS = 6;

export function createHyperliquidProvider(): PublicProvider {
  return {
    id: 'hyperliquid',
    label: 'Hyperliquid',
    markets: ['perpetual'],
    intervals,
    pageLimit: 5000,
    maxPages: 6,
    concurrency: 3,

    async listSymbols(_market: MarketKind): Promise<RawSymbol[]> {
      const meta = await postJson<HlMeta>(INFO, { type: 'meta' });
      return meta.universe
        .filter((u) => !u.isDelisted)
        .map((u) => ({
          symbol: u.name,
          base: u.name,
          quote: 'USDC',
          tickSize: toTick(Math.pow(10, -Math.max(0, MAX_PERP_DECIMALS - u.szDecimals))),
          quantityStep: toStep(Math.pow(10, -u.szDecimals)),
        }));
    },

    async fetchPage(q): Promise<PublicBar[]> {
      const rows = await postJson<HlCandle[]>(INFO, {
        type: 'candleSnapshot',
        req: { coin: q.symbol, interval: q.interval.param, startTime: q.startMs, endTime: q.endMs },
      });
      return rows.map((r) => ({
        t: new Date(r.t).toISOString(),
        o: Number(r.o),
        h: Number(r.h),
        l: Number(r.l),
        c: Number(r.c),
        v: Number(r.v),
      }));
    },
  };
}
