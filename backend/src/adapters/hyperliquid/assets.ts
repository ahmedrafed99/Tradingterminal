/**
 * Hyperliquid's perp list, kept in two ways because one download serves two needs:
 * - the coin numbers and size decimals orders are built from. These practically never
 *   change, so an order uses the saved copy however old it is and never waits for them.
 * - the market figures (prices, volume), downloaded again once they are 5 minutes old.
 *
 * The saved copy is replaced on connect, once a day, with every download of the figures,
 * when a coin isn't in it, and after an order is refused over the coin or its size.
 * A failed download leaves it as it was.
 */
import type { HlClient } from './client';

export interface HlAsset {
  name: string;
  szDecimals: number;
  maxLeverage: number;
  isDelisted?: boolean;
}

export interface HlAssetCtx {
  markPx: string;
  midPx: string | null;
  dayNtlVlm: string;
}

type Assets = { universe: HlAsset[]; ctxs: HlAssetCtx[] };
type OrderAsset = { index: number; szDecimals: number };

const MARKET_FIGURES_TTL_MS = 5 * 60 * 1000;
const DAILY_REFRESH_MS = 24 * 60 * 60 * 1000;
/** Refusals that suggest the saved coin number or size decimals are out of date. */
const OUTDATED_REFUSAL = /invalid (size|asset)|unknown asset|asset not found/i;

interface Store {
  figures?: { assets: Assets; expiresAt: number };
  orderAssets?: Map<string, OrderAsset>;
  download?: Promise<Assets>;
  daily?: ReturnType<typeof setInterval>;
}

// Per connection: testnet and mainnet number their assets differently
const stores = new WeakMap<HlClient, Store>();

function storeOf(client: HlClient): Store {
  let store = stores.get(client);
  if (!store) stores.set(client, store = {});
  return store;
}

/** One download at a time; whoever asks meanwhile shares it. */
function download(client: HlClient): Promise<Assets> {
  const store = storeOf(client);
  store.download ??= client
    .info<[{ universe: HlAsset[] }, HlAssetCtx[]]>({ type: 'metaAndAssetCtxs' })
    .then(([meta, ctxs]) => {
      const assets = { universe: meta.universe, ctxs };
      store.figures = { assets, expiresAt: Date.now() + MARKET_FIGURES_TTL_MS };
      store.orderAssets = new Map(meta.universe.map((a, index) => [a.name, { index, szDecimals: a.szDecimals }]));
      return assets;
    })
    .finally(() => { store.download = undefined; });
  return store.download;
}

const refreshQuietly = (client: HlClient) => { download(client).catch(() => {}); };

/** The perp list with market figures at most 5 minutes old. */
export async function getAssets(client: HlClient): Promise<Assets> {
  const { figures } = storeOf(client);
  return figures && Date.now() < figures.expiresAt ? figures.assets : download(client);
}

async function orderAsset(client: HlClient, coin: string): Promise<OrderAsset> {
  let asset = storeOf(client).orderAssets?.get(coin);
  if (!asset) {
    const { universe } = await download(client);
    const index = universe.findIndex((a) => a.name === coin);
    if (index >= 0) asset = { index, szDecimals: universe[index].szDecimals };
  }
  if (!asset) throw new Error(`[HL] Unknown perp asset: ${coin}`);
  return asset;
}

/** The number Hyperliquid knows a coin by. */
export async function getAssetIndex(client: HlClient, coin: string): Promise<number> {
  return (await orderAsset(client, coin)).index;
}

export async function getAssetSzDecimals(client: HlClient, coin: string): Promise<number> {
  const dec = (await orderAsset(client, coin)).szDecimals;
  if (!Number.isInteger(dec) || dec < 0 || dec > 18) {
    throw new Error(`[HL] Unexpected szDecimals for ${coin}: ${dec}`);
  }
  return dec;
}

/** Downloads the list ahead of the first order, then once a day. */
export function startAssets(client: HlClient): void {
  const store = storeOf(client);
  refreshQuietly(client);
  if (store.daily) return;
  store.daily = setInterval(() => refreshQuietly(client), DAILY_REFRESH_MS);
  store.daily.unref?.();
}

export function stopAssets(client: HlClient): void {
  clearInterval(stores.get(client)?.daily);
  stores.delete(client);
}

/**
 * Runs a signed action. A refusal over the coin or its size refreshes the saved list for
 * the next try; the action itself is never sent again.
 */
export async function refreshingAssetsOnRefusal<T>(client: HlClient, send: () => Promise<T>): Promise<T> {
  try {
    return await send();
  } catch (err) {
    if (err instanceof Error && OUTDATED_REFUSAL.test(err.message)) refreshQuietly(client);
    throw err;
  }
}
