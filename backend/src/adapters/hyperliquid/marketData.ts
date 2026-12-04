import type { ExchangeMarketData } from '../types';
import type { HlClient } from './client';

// ---------------------------------------------------------------------------
// HL API types
// ---------------------------------------------------------------------------
interface HlAsset {
  name: string;
  szDecimals: number;
  maxLeverage: number;
  onlyIsolated?: boolean;
}

interface HlMeta {
  universe: HlAsset[];
}

interface HlSpotAsset {
  name: string;
  szDecimals: number;
  tokens: number[];
}

interface HlSpotMeta {
  universe: HlSpotAsset[];
  tokens: { name: string; szDecimals: number }[];
}

interface HlCandle {
  T: number;  // close time (ms)
  t: number;  // open time (ms)
  o: string;
  h: string;
  l: string;
  c: string;
  v: string;
  n: number;  // trade count
}

// ---------------------------------------------------------------------------
// Interval mapping
// ---------------------------------------------------------------------------
// Supports the app's numeric unit codes (2=Minute, 3=Hour, 4=Day, 5=Week, 6=Month)
// and string names. HL has no second candles.
const UNIT_MAP: Record<string | number, string> = {
  Minute: 'm', 2: 'm',
  Hour: 'h',   3: 'h',
  Day: 'd',    4: 'd',
  Week: 'w',   5: 'w',
  Month: 'M',  6: 'M',
};

function toHlInterval(unit: string | number, unitNumber: number): string {
  const suffix = UNIT_MAP[unit];
  if (!suffix) throw new Error(`[HL] Unsupported bar unit: ${unit}`);
  return `${unitNumber}${suffix}`;
}

// ---------------------------------------------------------------------------
// Meta cache — invalidated on disconnect or after TTL (5 minutes)
// ---------------------------------------------------------------------------
const META_CACHE_TTL_MS = 5 * 60 * 1000;
type MetaWithMids = HlMeta & { allMids: Record<string, string> };
// Per connection: testnet and mainnet number their assets differently
const metaCache = new WeakMap<HlClient, { meta: MetaWithMids; expiresAt: number }>();

export function clearMetaCache(client: HlClient): void {
  metaCache.delete(client);
}

async function getMetaWithMids(client: HlClient): Promise<MetaWithMids> {
  const cached = metaCache.get(client);
  if (cached && Date.now() < cached.expiresAt) return cached.meta;

  const [meta, allMids] = await Promise.all([
    client.info<HlMeta>({ type: 'meta' }),
    client.info<Record<string, string>>({ type: 'allMids' }),
  ]);

  const result = { ...meta, allMids };
  metaCache.set(client, { meta: result, expiresAt: Date.now() + META_CACHE_TTL_MS });
  return result;
}

// ---------------------------------------------------------------------------
// Asset index lookup (needed for order placement — exported for orders.ts)
// ---------------------------------------------------------------------------
export async function getAssetIndex(client: HlClient, coin: string): Promise<number> {
  const { universe } = await getMetaWithMids(client);
  const idx = universe.findIndex((a) => a.name === coin);
  if (idx < 0) throw new Error(`[HL] Unknown perp asset: ${coin}`);
  return idx;
}

export async function getAssetSzDecimals(client: HlClient, coin: string): Promise<number> {
  const { universe } = await getMetaWithMids(client);
  const asset = universe.find((a) => a.name === coin);
  if (!asset) throw new Error(`[HL] Unknown perp asset: ${coin}`);
  const dec = asset.szDecimals;
  if (!Number.isInteger(dec) || dec < 0 || dec > 18) {
    throw new Error(`[HL] Unexpected szDecimals for ${coin}: ${dec}`);
  }
  return dec;
}

// ---------------------------------------------------------------------------
// Normalize a perp asset into a contract object
// ---------------------------------------------------------------------------
function normalizePerp(
  asset: HlAsset,
  index: number,
  allMids: Record<string, string>,
) {
  const mid = parseFloat(allMids[asset.name] ?? '0');
  return {
    id: asset.name,
    name: asset.name,
    description: asset.name,
    contractId: asset.name,
    assetIndex: index,
    maxLeverage: asset.maxLeverage,
    quantityPrecision: asset.szDecimals,
    midPrice: mid,
    exchange: 'hyperliquid',
    category: 'perp',
  };
}

// ---------------------------------------------------------------------------
// Adapter implementation
// ---------------------------------------------------------------------------
export function createMarketData(client: HlClient): ExchangeMarketData {
  return {
    async searchContracts(searchText, _live) {
      const { universe, allMids } = await getMetaWithMids(client);
      const query = searchText.toUpperCase();
      const results = universe
        .map((a, i) => normalizePerp(a, i, allMids))
        .filter((c) => c.name.includes(query) || c.description.includes(query));
      return results;
    },

    async availableContracts(_live) {
      const [{ universe, allMids }, spotMeta] = await Promise.all([
        getMetaWithMids(client),
        client.info<HlSpotMeta>({ type: 'spotMeta' }),
      ]);

      const perps = universe.map((a, i) => normalizePerp(a, i, allMids));

      // Spot indices start at SPOT_INDEX_OFFSET to avoid colliding with perp indices.
      // Guard: if the perp universe ever reaches this offset, throw rather than silently collide.
      const SPOT_INDEX_OFFSET = 10000;
      if (universe.length >= SPOT_INDEX_OFFSET) {
        throw new Error(`[HL] Perp universe size (${universe.length}) reached spot index offset (${SPOT_INDEX_OFFSET})`);
      }

      const spots = spotMeta.universe.map((a, i) => {
        const mid = parseFloat(allMids[a.name] ?? '0');
        return {
          id: a.name,
          name: a.name,
          description: a.name,
          contractId: a.name,
          assetIndex: SPOT_INDEX_OFFSET + i,
          maxLeverage: 1,
          quantityPrecision: a.szDecimals,
          midPrice: mid,
          exchange: 'hyperliquid',
          category: 'spot',
        };
      });

      return [...perps, ...spots];
    },

    async searchContractById(contractId, _live) {
      const { universe, allMids } = await getMetaWithMids(client);
      const idx = universe.findIndex((a) => a.name === contractId);
      if (idx >= 0) {
        return normalizePerp(universe[idx], idx, allMids);
      }
      // Not found
      return null;
    },

    async retrieveBars(params) {
      const {
        contractId,
        unit,
        unitNumber,
        startTime: startTimeField,
        endTime: endTimeField,
        startTimestamp,
        endTimestamp,
      } = params as {
        contractId: string;
        unit: string | number;
        unitNumber: number;
        startTime?: string;
        endTime?: string;
        startTimestamp?: string;
        endTimestamp?: string;
      };

      const startStr = startTimeField ?? startTimestamp ?? '';
      const endStr = endTimeField ?? endTimestamp;

      const interval = toHlInterval(unit, unitNumber);
      const startTime = new Date(startStr).getTime();
      const req: Record<string, unknown> = {
        coin: contractId,
        interval,
        startTime,
      };
      if (endStr) req['endTime'] = new Date(endStr).getTime();

      const candles = await client.info<HlCandle[]>({
        type: 'candleSnapshot',
        req,
      });

      const bars = candles.map((c) => ({
        timestamp: new Date(c.t).toISOString(),
        open: parseFloat(c.o),
        high: parseFloat(c.h),
        low: parseFloat(c.l),
        close: parseFloat(c.c),
        volume: parseFloat(c.v),
        trades: c.n,
      }));
      return { success: true, bars };
    },
  };
}
