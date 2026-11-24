import type { MarketKind, NativeInterval, PublicBar, PublicProvider, RawSymbol } from '../types';
import { getJson, toStep, toTick } from './http';

const BASE = 'https://api.kraken.com/0/public';

const intervals: NativeInterval[] = [
  { sec: 60, param: '1' },
  { sec: 300, param: '5' },
  { sec: 900, param: '15' },
  { sec: 1800, param: '30' },
  { sec: 3600, param: '60' },
  { sec: 14_400, param: '240' },
  { sec: 86_400, param: '1440' },
  { sec: 604_800, param: '10080' },
];

interface KrakenPair {
  altname: string;
  wsname?: string;
  status?: string;
  tick_size?: string;
  lot_decimals?: number;
}

interface KrakenEnvelope<T> {
  error: string[];
  result: T;
}

/** Kraken still lists Bitcoin as XBT; users (and Kraken's v2 websocket) use BTC. */
function normalise(asset: string): string {
  return asset === 'XBT' ? 'BTC' : asset === 'XDG' ? 'DOGE' : asset;
}

/**
 * Symbols are exposed as "BTC/USD" (the form Kraken's websocket uses) while the
 * REST candle endpoint wants the alt name ("XBTUSD"). The map is built from the
 * pair list and reloaded on demand so a restarted server can still serve a
 * contract the browser remembered.
 */
let altBySymbol = new Map<string, string>();

async function loadPairs(): Promise<RawSymbol[]> {
  const env = await getJson<KrakenEnvelope<Record<string, KrakenPair>>>(`${BASE}/AssetPairs`);
  const out: RawSymbol[] = [];
  const map = new Map<string, string>();
  for (const p of Object.values(env.result)) {
    if (p.status && p.status !== 'online') continue;
    const [wsBase, wsQuote] = (p.wsname ?? '').split('/');
    if (!wsBase || !wsQuote) continue;
    const base = normalise(wsBase);
    const quote = normalise(wsQuote);
    const symbol = `${base}/${quote}`;
    map.set(symbol, p.altname);
    out.push({
      symbol,
      base,
      quote,
      tickSize: toTick(p.tick_size),
      quantityStep: toStep(Math.pow(10, -(p.lot_decimals ?? 3))),
    });
  }
  altBySymbol = map;
  return out;
}

export function createKrakenProvider(): PublicProvider {
  return {
    id: 'kraken',
    label: 'Kraken',
    markets: ['spot'],
    intervals,
    // Kraken only returns the most recent 720 candles, so one page is all there is.
    pageLimit: 720,
    maxPages: 1,
    concurrency: 1,

    async listSymbols(_market: MarketKind): Promise<RawSymbol[]> {
      return loadPairs();
    },

    async fetchPage(q): Promise<PublicBar[]> {
      if (!altBySymbol.has(q.symbol)) await loadPairs();
      const pair = altBySymbol.get(q.symbol);
      if (!pair) throw new Error(`Unknown Kraken pair ${q.symbol}`);

      // Row: [time(sec), open, high, low, close, vwap, volume, count]
      const env = await getJson<KrakenEnvelope<Record<string, unknown>>>(`${BASE}/OHLC`, {
        pair,
        interval: q.interval.param,
      });
      if (env.error.length > 0) throw new Error(`Kraken: ${env.error.join(', ')}`);
      const key = Object.keys(env.result).find((k) => k !== 'last');
      const rows = (key ? env.result[key] : []) as Array<Array<string | number>>;
      return rows.map((r) => ({
        t: new Date(Number(r[0]) * 1000).toISOString(),
        o: Number(r[1]),
        h: Number(r[2]),
        l: Number(r[3]),
        c: Number(r[4]),
        v: Number(r[6]),
      }));
    },
  };
}
