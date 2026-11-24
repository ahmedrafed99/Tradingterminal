import type { MarketKind, NativeInterval, PublicBar, PublicProvider, RawSymbol } from '../types';
import { getJson, toStep, toTick } from './http';

const BASE = 'https://api.exchange.coinbase.com';

const intervals: NativeInterval[] = [
  { sec: 60, param: '60' },
  { sec: 300, param: '300' },
  { sec: 900, param: '900' },
  { sec: 3600, param: '3600' },
  { sec: 21_600, param: '21600' },
  { sec: 86_400, param: '86400' },
];

interface CoinbaseProduct {
  id: string;
  base_currency: string;
  quote_currency: string;
  quote_increment: string;
  base_increment: string;
  status: string;
  trading_disabled: boolean;
}

export function createCoinbaseProvider(): PublicProvider {
  return {
    id: 'coinbase',
    label: 'Coinbase',
    markets: ['spot'],
    intervals,
    pageLimit: 300,
    maxPages: 20,
    concurrency: 3,

    async listSymbols(_market: MarketKind): Promise<RawSymbol[]> {
      const products = await getJson<CoinbaseProduct[]>(`${BASE}/products`);
      return products
        .filter((p) => p.status === 'online' && !p.trading_disabled)
        .map((p) => ({
          symbol: p.id,
          base: p.base_currency,
          quote: p.quote_currency,
          tickSize: toTick(p.quote_increment),
          quantityStep: toStep(p.base_increment),
        }));
    },

    async fetchPage(q): Promise<PublicBar[]> {
      // Row: [time(sec), low, high, open, close, volume]
      const rows = await getJson<number[][]>(`${BASE}/products/${encodeURIComponent(q.symbol)}/candles`, {
        granularity: q.interval.param,
        start: new Date(q.startMs).toISOString(),
        end: new Date(q.endMs).toISOString(),
      });
      return rows.map((r) => ({
        t: new Date(r[0] * 1000).toISOString(),
        o: r[3],
        h: r[2],
        l: r[1],
        c: r[4],
        v: r[5],
      }));
    },
  };
}
