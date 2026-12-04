import type { ExchangeMarketData } from '../types';
import type { HlClient, HlState } from './client';
import type { HlIds } from './ids';

// ---------------------------------------------------------------------------
// HL API types
// ---------------------------------------------------------------------------
interface HlAsset {
  name: string;
  szDecimals: number;
  maxLeverage: number;
  isDelisted?: boolean;
}

interface HlAssetCtx {
  markPx: string;
  midPx: string | null;
  dayNtlVlm: string;
}

interface HlCandle {
  T: number;  // close time (ms)
  t: number;  // open time (ms)
  o: string;
  h: string;
  l: string;
  c: string;
  v: string;
}

// ---------------------------------------------------------------------------
// Bar intervals: the app's unit codes (2=Minute 3=Hour 4=Day 5=Week 6=Month)
// ---------------------------------------------------------------------------
const UNIT_SUFFIX: Record<number, string> = { 2: 'm', 3: 'h', 4: 'd', 5: 'w', 6: 'M' };
const INTERVALS = new Set(['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '8h', '12h', '1d', '3d', '1w', '1M']);

function toHlInterval(unit: number, unitNumber: number): string {
  const interval = `${unitNumber}${UNIT_SUFFIX[unit] ?? '?'}`;
  if (!INTERVALS.has(interval)) throw new Error('Hyperliquid does not provide this timeframe');
  return interval;
}

// ---------------------------------------------------------------------------
// Asset cache — per connection: testnet and mainnet number their assets differently
// ---------------------------------------------------------------------------
const META_CACHE_TTL_MS = 5 * 60 * 1000;
type Assets = { universe: HlAsset[]; ctxs: HlAssetCtx[] };
const metaCache = new WeakMap<HlClient, { assets: Promise<Assets>; expiresAt: number }>();

export function clearMetaCache(client: HlClient): void {
  metaCache.delete(client);
}

function getAssets(client: HlClient): Promise<Assets> {
  const cached = metaCache.get(client);
  if (cached && Date.now() < cached.expiresAt) return cached.assets;
  const assets = client
    .info<[{ universe: HlAsset[] }, HlAssetCtx[]]>({ type: 'metaAndAssetCtxs' })
    .then(([meta, ctxs]) => ({ universe: meta.universe, ctxs }));
  assets.catch(() => metaCache.delete(client));
  metaCache.set(client, { assets, expiresAt: Date.now() + META_CACHE_TTL_MS });
  return assets;
}

async function findAsset(client: HlClient, coin: string): Promise<{ asset: HlAsset; index: number; ctx: HlAssetCtx }> {
  const { universe, ctxs } = await getAssets(client);
  const index = universe.findIndex((a) => a.name === coin);
  if (index < 0) throw new Error(`[HL] Unknown perp asset: ${coin}`);
  return { asset: universe[index], index, ctx: ctxs[index] };
}

// Needed for order placement
export async function getAssetIndex(client: HlClient, coin: string): Promise<number> {
  return (await findAsset(client, coin)).index;
}

export async function getAssetSzDecimals(client: HlClient, coin: string): Promise<number> {
  const dec = (await findAsset(client, coin)).asset.szDecimals;
  if (!Number.isInteger(dec) || dec < 0 || dec > 18) {
    throw new Error(`[HL] Unexpected szDecimals for ${coin}: ${dec}`);
  }
  return dec;
}

// ---------------------------------------------------------------------------
// Price and size steps
// ---------------------------------------------------------------------------
const MAX_PRICE_DECIMALS = 6;
const PRICE_SIG_FIGS = 5;
/** Smallest order value Hyperliquid accepts, with a little room for price movement. */
const MIN_NOTIONAL_USD = 10.5;

/** Perp prices allow 5 significant figures and (6 - szDecimals) decimals; integers always pass. */
function priceDecimals(price: number, szDecimals: number): number {
  const bySigFigs = price > 0 ? PRICE_SIG_FIGS - 1 - Math.floor(Math.log10(price)) : MAX_PRICE_DECIMALS;
  return Math.max(0, Math.min(MAX_PRICE_DECIMALS - szDecimals, bySigFigs));
}

const tickOf = (decimals: number) => Number((10 ** -decimals).toFixed(decimals));

export async function getTickSize(client: HlClient, coin: string): Promise<number> {
  const { asset, ctx } = await findAsset(client, coin);
  return tickOf(priceDecimals(parseFloat(ctx.markPx), asset.szDecimals));
}

/** A round starting size worth at least the exchange's minimum (e.g. 0.001 BTC). */
function defaultQuantity(price: number, szDecimals: number): number {
  const step = tickOf(szDecimals);
  if (!(price > 0)) return step;
  const rounded = 10 ** Math.ceil(Math.log10(MIN_NOTIONAL_USD / price));
  return Number(Math.max(step, rounded).toFixed(szDecimals));
}

/** `kPEPE` is a thousand PEPE; the logo is PEPE's. */
const baseOf = (coin: string) => (/^k[A-Z]/.test(coin) ? coin.slice(1) : coin);

/** Contract shape the frontend already understands (same as the other brokers). */
function toContract(asset: HlAsset, ctx: HlAssetCtx, isTestnet: boolean, ids: HlIds) {
  const price = parseFloat(ctx.midPx ?? ctx.markPx);
  const decimals = priceDecimals(price, asset.szDecimals);
  const tickSize = tickOf(decimals);
  const step = tickOf(asset.szDecimals);
  return {
    id: ids.contract(asset.name),
    name: asset.name,
    description: `${asset.name} perpetual`,
    tickSize,
    tickValue: tickSize,                 // one coin: P&L = price difference × size
    ticksPerPoint: Math.round(1 / tickSize), // a "point" is one dollar of price
    activeContract: true,
    marketType: 'crypto' as const,
    pricePrecision: decimals,
    quantityPrecision: asset.szDecimals,
    quantityUnit: 'units' as const,
    quantityStep: step,
    minQuantity: step,
    defaultQuantity: defaultQuantity(price, asset.szDecimals),
    unitName: asset.name,
    base: baseOf(asset.name),
    midPrice: price,
    maxLeverage: asset.maxLeverage,
    exchange: 'hyperliquid',
    exchangeLabel: isTestnet ? 'Hyperliquid testnet' : 'Hyperliquid',
  };
}

// ---------------------------------------------------------------------------
// Adapter implementation
// ---------------------------------------------------------------------------
export function createMarketData(client: HlClient, state: HlState, ids: HlIds): ExchangeMarketData {
  async function listContracts(query = '') {
    const q = query.trim().toUpperCase();
    const { universe, ctxs } = await getAssets(client);
    return universe
      .map((asset, i) => ({ asset, ctx: ctxs[i] }))
      .filter(({ asset }) => !asset.isDelisted && asset.name.toUpperCase().includes(q))
      // Names starting with what was typed come first, then the most traded
      .sort((a, b) =>
        Number(!a.asset.name.toUpperCase().startsWith(q)) - Number(!b.asset.name.toUpperCase().startsWith(q))
        || parseFloat(b.ctx.dayNtlVlm) - parseFloat(a.ctx.dayNtlVlm))
      .map(({ asset, ctx }) => toContract(asset, ctx, state.isTestnet, ids));
  }

  return {
    async searchContracts(searchText) {
      return { success: true, contracts: await listContracts(searchText) };
    },

    async availableContracts() {
      return { success: true, contracts: await listContracts() };
    },

    async searchContractById(contractId) {
      const { asset, ctx } = await findAsset(client, ids.coin(contractId));
      return { success: true, contract: toContract(asset, ctx, state.isTestnet, ids) };
    },

    async retrieveBars(params) {
      const { contractId, unit, unitNumber, startTime, endTime, limit, includePartialBar } = params as {
        contractId: string;
        unit: number;
        unitNumber: number;
        startTime: string;
        endTime?: string;
        limit?: number;
        includePartialBar?: boolean;
      };

      const candles = await client.info<HlCandle[]>({
        type: 'candleSnapshot',
        req: {
          coin: ids.coin(contractId),
          interval: toHlInterval(unit, unitNumber),
          startTime: new Date(startTime).getTime(),
          ...(endTime ? { endTime: new Date(endTime).getTime() } : {}),
        },
      });

      const now = Date.now();
      const bars = candles
        .filter((c) => includePartialBar || c.T < now)
        .map((c) => ({
          t: new Date(c.t).toISOString(),
          o: parseFloat(c.o),
          h: parseFloat(c.h),
          l: parseFloat(c.l),
          c: parseFloat(c.c),
          v: parseFloat(c.v),
        }))
        .reverse(); // newest first, like the other brokers
      return { success: true, bars: limit ? bars.slice(0, limit) : bars };
    },
  };
}
