import type { MarketKind, NativeInterval, PublicBar, PublicProvider, RawSymbol } from '../types';
import { getJson, toStep, toTick } from './http';

const BASE = 'https://api.bybit.com/v5/market';

const intervals: NativeInterval[] = [
  { sec: 60, param: '1' },
  { sec: 180, param: '3' },
  { sec: 300, param: '5' },
  { sec: 900, param: '15' },
  { sec: 1800, param: '30' },
  { sec: 3600, param: '60' },
  { sec: 7200, param: '120' },
  { sec: 14_400, param: '240' },
  { sec: 21_600, param: '360' },
  { sec: 43_200, param: '720' },
  { sec: 86_400, param: 'D' },
  { sec: 604_800, param: 'W' },
  { sec: 2_592_000, param: 'M' },
];

interface BybitInstrument {
  symbol: string;
  baseCoin: string;
  quoteCoin: string;
  status: string;
  contractType?: string;
  priceFilter: { tickSize: string };
  lotSizeFilter: { qtyStep?: string; basePrecision?: string };
}

interface BybitEnvelope<T> {
  retCode: number;
  retMsg: string;
  result: T;
}

const category = (m: MarketKind) => (m === 'spot' ? 'spot' : 'linear');

export function createBybitProvider(): PublicProvider {
  return {
    id: 'bybit',
    label: 'Bybit',
    markets: ['spot', 'perpetual'],
    intervals,
    pageLimit: 1000,
    maxPages: 20,
    concurrency: 4,

    async listSymbols(market: MarketKind): Promise<RawSymbol[]> {
      const out: RawSymbol[] = [];
      let cursor = '';
      for (let page = 0; page < 10; page++) {
        const params: Record<string, string | number> = { category: category(market), limit: 1000 };
        if (cursor) params['cursor'] = cursor;
        const env = await getJson<BybitEnvelope<{ list: BybitInstrument[]; nextPageCursor?: string }>>(
          `${BASE}/instruments-info`,
          params,
        );
        for (const s of env.result.list) {
          if (s.status !== 'Trading') continue;
          if (market === 'perpetual' && s.contractType !== 'LinearPerpetual') continue;
          out.push({
            symbol: s.symbol,
            base: s.baseCoin,
            quote: s.quoteCoin,
            tickSize: toTick(s.priceFilter.tickSize),
            quantityStep: toStep(s.lotSizeFilter.qtyStep ?? s.lotSizeFilter.basePrecision),
          });
        }
        cursor = env.result.nextPageCursor ?? '';
        if (!cursor) break;
      }
      return out;
    },

    async fetchPage(q): Promise<PublicBar[]> {
      const env = await getJson<BybitEnvelope<{ list: string[][] }>>(`${BASE}/kline`, {
        category: category(q.market),
        symbol: q.symbol,
        interval: q.interval.param,
        start: q.startMs,
        end: q.endMs,
        limit: 1000,
      });
      if (env.retCode !== 0) throw new Error(`Bybit: ${env.retMsg}`);
      return (env.result.list ?? []).map((r) => ({
        t: new Date(Number(r[0])).toISOString(),
        o: Number(r[1]),
        h: Number(r[2]),
        l: Number(r[3]),
        c: Number(r[4]),
        v: Number(r[5]),
      }));
    },
  };
}
