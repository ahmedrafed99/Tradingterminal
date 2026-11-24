import type { MarketKind, NativeInterval, PublicBar, PublicProvider, RawSymbol } from '../types';
import { getJson, toStep, toTick } from './http';

// data-api.binance.vision serves spot market data without the regional blocks api.binance.com has.
const SPOT = 'https://data-api.binance.vision/api/v3';
const FUTURES = 'https://fapi.binance.com/fapi/v1';

const intervals: NativeInterval[] = [
  { sec: 1, param: '1s', markets: ['spot'] },
  { sec: 60, param: '1m' },
  { sec: 180, param: '3m' },
  { sec: 300, param: '5m' },
  { sec: 900, param: '15m' },
  { sec: 1800, param: '30m' },
  { sec: 3600, param: '1h' },
  { sec: 7200, param: '2h' },
  { sec: 14_400, param: '4h' },
  { sec: 21_600, param: '6h' },
  { sec: 28_800, param: '8h' },
  { sec: 43_200, param: '12h' },
  { sec: 86_400, param: '1d' },
  { sec: 604_800, param: '1w' },
  { sec: 2_592_000, param: '1M' },
];

interface BinanceSymbol {
  symbol: string;
  status: string;
  baseAsset: string;
  quoteAsset: string;
  contractType?: string;
  filters: Array<{ filterType: string; tickSize?: string; stepSize?: string }>;
}

export function createBinanceProvider(): PublicProvider {
  return {
    id: 'binance',
    label: 'Binance',
    markets: ['spot', 'perpetual'],
    intervals,
    pageLimit: 1000,
    maxPages: 20,
    concurrency: 5,

    async listSymbols(market: MarketKind): Promise<RawSymbol[]> {
      const url = market === 'spot' ? `${SPOT}/exchangeInfo` : `${FUTURES}/exchangeInfo`;
      const data = await getJson<{ symbols: BinanceSymbol[] }>(url);
      return data.symbols
        .filter((s) => s.status === 'TRADING' && (market === 'spot' || s.contractType === 'PERPETUAL'))
        .map((s) => ({
          symbol: s.symbol,
          base: s.baseAsset,
          quote: s.quoteAsset,
          tickSize: toTick(s.filters.find((f) => f.filterType === 'PRICE_FILTER')?.tickSize),
          quantityStep: toStep(s.filters.find((f) => f.filterType === 'LOT_SIZE')?.stepSize),
        }));
    },

    async fetchPage(q): Promise<PublicBar[]> {
      const url = q.market === 'spot' ? `${SPOT}/klines` : `${FUTURES}/klines`;
      const rows = await getJson<Array<Array<string | number>>>(url, {
        symbol: q.symbol,
        interval: q.interval.param,
        startTime: q.startMs,
        endTime: q.endMs,
        limit: 1000,
      });
      return rows.map((r) => ({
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
