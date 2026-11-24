import type { MarketKind, PublicContract, PublicProvider, RawSymbol } from './types';
import { listPublicProviders, getPublicProvider } from './registry';

const ID_PREFIX = 'pub';
const SYMBOL_TTL_MS = 10 * 60_000;

/** Search ordering hint: well-known base assets first when the query is empty, USD-ish quotes before exotic ones. */
const POPULAR_BASES = ['BTC', 'ETH', 'SOL', 'XRP', 'BNB', 'DOGE', 'ADA', 'AVAX', 'LINK', 'LTC', 'SUI', 'TON'];
const PREFERRED_QUOTES = ['USDT', 'USD', 'USDC'];

interface CacheEntry {
  at: number;
  symbols: PublicContract[];
}
const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<PublicContract[]>>();

export function buildContractId(exchange: string, market: MarketKind, symbol: string): string {
  return `${ID_PREFIX}:${exchange}:${market}:${symbol}`;
}

export function parseContractId(id: string): { exchange: string; market: MarketKind; symbol: string } | null {
  const parts = id.split(':');
  if (parts.length < 4 || parts[0] !== ID_PREFIX) return null;
  const market = parts[2];
  if (market !== 'spot' && market !== 'perpetual') return null;
  return { exchange: parts[1], market, symbol: parts.slice(3).join(':') };
}

function decimalsOf(step: number): number {
  const s = step.toString();
  const dot = s.indexOf('.');
  return dot < 0 ? 0 : s.length - dot - 1;
}

function toContract(p: PublicProvider, market: MarketKind, raw: RawSymbol): PublicContract {
  const suffix = market === 'perpetual' ? '.P' : '';
  return {
    id: buildContractId(p.id, market, raw.symbol),
    name: `${raw.base}${raw.quote}${suffix}`,
    description: `${raw.base} / ${raw.quote} ${market === 'perpetual' ? 'Perpetual' : 'Spot'}`,
    tickSize: raw.tickSize,
    tickValue: raw.tickSize, // crypto: 1 unit of price × size = quote currency
    activeContract: true,
    marketType: 'crypto',
    ticksPerPoint: 1,
    quantityStep: raw.quantityStep,
    pricePrecision: decimalsOf(raw.tickSize),
    quantityPrecision: decimalsOf(raw.quantityStep),
    viewOnly: true,
    exchange: p.id,
    exchangeLabel: p.label,
    market,
    base: raw.base,
    quote: raw.quote,
    nativeSymbol: raw.symbol,
  };
}

async function load(p: PublicProvider, market: MarketKind): Promise<PublicContract[]> {
  const key = `${p.id}:${market}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < SYMBOL_TTL_MS) return hit.symbols;
  const pending = inflight.get(key);
  if (pending) return pending;

  const promise = p
    .listSymbols(market)
    .then((raws) => {
      const symbols = raws.map((r) => toContract(p, market, r));
      cache.set(key, { at: Date.now(), symbols });
      return symbols;
    })
    .catch((err) => {
      // Serve stale data rather than failing the picker when an exchange hiccups.
      if (hit) return hit.symbols;
      throw err;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

export async function getContract(id: string): Promise<PublicContract | null> {
  const parsed = parseContractId(id);
  if (!parsed) return null;
  const provider = getPublicProvider(parsed.exchange);
  if (!provider) return null;
  const all = await load(provider, parsed.market);
  return all.find((c) => c.nativeSymbol === parsed.symbol) ?? null;
}

/** Lower = better. Match quality first, then well-known assets, then common quote currencies. */
function rank(c: PublicContract, q: string): number {
  const popular = POPULAR_BASES.indexOf(c.base);
  const quotePref = PREFERRED_QUOTES.indexOf(c.quote);
  const tiebreak = (popular < 0 ? POPULAR_BASES.length : popular) * 10 + (quotePref < 0 ? PREFERRED_QUOTES.length : quotePref);
  if (!q) return tiebreak;
  const name = `${c.base}${c.quote}`.toUpperCase();
  const tier = name === q ? 0 : name.startsWith(q) ? 1 : name.includes(q) ? 2 : 3;
  return tier * 1000 + tiebreak + name.length / 100;
}

export interface SearchOptions {
  q: string;
  exchange?: string;
  market?: MarketKind;
  limit: number;
}

export async function searchSymbols(opts: SearchOptions): Promise<PublicContract[]> {
  const q = opts.q.trim().toUpperCase().replace(/[\s/\-_]/g, '');
  const providers = listPublicProviders().filter((p) => !opts.exchange || p.id === opts.exchange);

  const lists = await Promise.all(
    providers.flatMap((p) =>
      p.markets
        .filter((m) => !opts.market || m === opts.market)
        // One exchange being down must not blank the whole picker.
        .map((m) => load(p, m).catch(() => [] as PublicContract[])),
    ),
  );

  return lists
    .flat()
    .filter((c) => !q || `${c.base}${c.quote}`.toUpperCase().includes(q))
    .map((c) => ({ c, r: rank(c, q) }))
    .sort((a, b) => a.r - b.r)
    .slice(0, opts.limit)
    .map((x) => x.c);
}
