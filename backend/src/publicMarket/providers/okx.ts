import type { MarketKind, NativeInterval, PublicBar, PublicProvider, RawSymbol } from '../types';
import { getJson, toStep, toTick } from './http';

const BASE = 'https://www.okx.com/api/v5';

// OKX day/week/month candles open at 16:00 UTC unless the UTC variants are requested.
const intervals: NativeInterval[] = [
  { sec: 60, param: '1m' },
  { sec: 180, param: '3m' },
  { sec: 300, param: '5m' },
  { sec: 900, param: '15m' },
  { sec: 1800, param: '30m' },
  { sec: 3600, param: '1H' },
  { sec: 7200, param: '2H' },
  { sec: 14_400, param: '4H' },
  { sec: 21_600, param: '6Hutc' },
  { sec: 43_200, param: '12Hutc' },
  { sec: 86_400, param: '1Dutc' },
  { sec: 604_800, param: '1Wutc' },
  { sec: 2_592_000, param: '1Mutc' },
];

interface OkxEnvelope<T> {
  code: string;
  msg: string;
  data: T;
}

interface OkxInstrument {
  instId: string;
  baseCcy?: string;
  quoteCcy?: string;
  ctValCcy?: string;
  settleCcy?: string;
  state: string;
  tickSz: string;
  lotSz: string;
}

export function createOkxProvider(): PublicProvider {
  return {
    id: 'okx',
    label: 'OKX',
    markets: ['spot', 'perpetual'],
    intervals,
    pageLimit: 100,
    maxPages: 30,
    concurrency: 2,

    async listSymbols(market: MarketKind): Promise<RawSymbol[]> {
      const env = await getJson<OkxEnvelope<OkxInstrument[]>>(`${BASE}/public/instruments`, {
        instType: market === 'spot' ? 'SPOT' : 'SWAP',
      });
      const out: RawSymbol[] = [];
      for (const s of env.data) {
        if (s.state !== 'live') continue;
        if (market === 'perpetual') {
          // Linear USDT/USDC swaps only — keeps one quote currency per contract.
          if (!s.instId.endsWith('-USDT-SWAP') && !s.instId.endsWith('-USDC-SWAP')) continue;
          const [base, quote] = s.instId.split('-');
          out.push({ symbol: s.instId, base, quote, tickSize: toTick(s.tickSz), quantityStep: toStep(s.lotSz) });
        } else {
          out.push({
            symbol: s.instId,
            base: s.baseCcy ?? s.instId.split('-')[0],
            quote: s.quoteCcy ?? s.instId.split('-')[1],
            tickSize: toTick(s.tickSz),
            quantityStep: toStep(s.lotSz),
          });
        }
      }
      return out;
    },

    async fetchPage(q): Promise<PublicBar[]> {
      // `after` = return candles older than this timestamp (exclusive), newest first.
      const env = await getJson<OkxEnvelope<string[][]>>(`${BASE}/market/history-candles`, {
        instId: q.symbol,
        bar: q.interval.param,
        after: q.endMs + 1,
        limit: 100,
      });
      if (env.code !== '0') throw new Error(`OKX: ${env.msg}`);
      return env.data.map((r) => ({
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
