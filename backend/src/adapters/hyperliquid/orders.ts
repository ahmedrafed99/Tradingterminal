import type { BracketParam, ExchangeOrders, PlaceOrderParams } from '../types';
import { OrderType, OrderSide } from '../../types/enums';
import type { HlClient } from './client';
import { formatPrice, formatSize } from './client';
import { getAssetIndex, getAssetSzDecimals, refreshingAssetsOnRefusal } from './assets';
import { getTickSize } from './marketData';
import { coinOf, isPerpCoin, type HlIds } from './ids';
import { openPositions } from './positions';
import { isHeldTargetId, type DeferredTargets } from './deferredTargets';

// ---------------------------------------------------------------------------
// HL API types
// ---------------------------------------------------------------------------
export interface HlOpenOrder {
  coin: string;
  limitPx: string;
  oid: number;
  side: 'B' | 'A';
  sz: string;
  timestamp: number;
  orderType: string;  // e.g. "Limit", "Stop Market", "Take Profit Market"
  triggerPx?: string;
  isTrigger?: boolean;
  reduceOnly?: boolean;
  isPositionTpsl?: boolean;
  /** Stop / target waiting for this order to fill. */
  children?: HlOpenOrder[];
}

/** App order status codes (frontend types/enums OrderStatus). */
export const STATUS = { working: 1, filled: 2, cancelled: 3, suspended: 8 } as const;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
export const isTakeProfit = (orderType: string) => orderType.startsWith('Take Profit');

function statusesOf(result: unknown): unknown[] {
  const statuses = (result as { response?: { data?: { statuses?: unknown[] } } })?.response?.data?.statuses;
  return Array.isArray(statuses) ? statuses : [];
}

/** Extract the first order's oid from an HL exchange response. */
function extractFirstOid(result: unknown): number | null {
  const first = statusesOf(result)[0] as Record<string, { oid?: number } | undefined> | undefined;
  for (const key of ['resting', 'filled', 'waitingForFill']) {
    const oid = first?.[key]?.oid;
    if (oid != null) return oid;
  }
  return null;
}

const OK_STATUSES = new Set(['success', 'waitingForFill', 'waitingForTrigger']);

/**
 * HL returns HTTP 200 + status:"ok" even when an individual order in the batch
 * was rejected. Check statuses[] and throw if any error is present.
 */
function assertOrderStatuses(result: unknown, context: string): void {
  for (const s of statusesOf(result)) {
    if (typeof s === 'string') {
      if (!OK_STATUSES.has(s)) throw new Error(`[HL] ${context}: ${s}`);
    } else if (s && typeof s === 'object' && 'error' in s) {
      throw new Error(`[HL] ${context}: ${(s as { error: string }).error}`);
    }
  }
}

/**
 * The app draws a stop as a stop order (stopPrice) and a target as a limit order
 * (limitPrice), whatever Hyperliquid triggers underneath.
 */
export function normalizeOrder(o: HlOpenOrder, accountId: string, ids: HlIds) {
  const trigger = o.isTrigger ? parseFloat(o.triggerPx ?? o.limitPx) : undefined;
  const stop = trigger != null && !isTakeProfit(o.orderType);
  return {
    id: ids.appId(o.coin, o.oid),
    contractId: ids.contract(o.coin),
    accountId,
    side: o.side === 'B' ? OrderSide.Buy : OrderSide.Sell,
    size: parseFloat(o.sz),
    type: stop ? OrderType.Stop : OrderType.Limit,
    limitPrice: stop ? undefined : trigger ?? parseFloat(o.limitPx),
    stopPrice: stop ? trigger : undefined,
    status: STATUS.working as number,
    customTag: undefined as string | undefined,
  };
}

export type AppOrder = ReturnType<typeof normalizeOrder>;

export async function openOrders(client: HlClient, ids: HlIds, held: DeferredTargets): Promise<AppOrder[]> {
  const wallet = client.getWalletAddress();
  await ids.settled();
  const raw = (await client.info<HlOpenOrder[]>({ type: 'frontendOpenOrders', user: wallet }))
    .filter((o) => isPerpCoin(o.coin));

  // A stop / target attached to the whole position carries no size of its own
  const positions = raw.some((o) => o.isPositionTpsl && !parseFloat(o.sz)) ? await openPositions(client, ids) : [];

  const listed = raw.flatMap((o) => {
    const order = normalizeOrder(o, client.getAccountId(), ids);
    if (!order.size) order.size = positions.find((p) => p.contractId === order.contractId)?.size ?? 0;
    const waiting = (o.children ?? []).map((child) => ({
      ...normalizeOrder(child, client.getAccountId(), ids),
      status: STATUS.suspended,
      customTag: isTakeProfit(child.orderType) ? 'HL-TP' : 'HL-SL',
    }));
    return [order, ...waiting];
  });
  // A waiting stop / target is also listed on its own; keep only the copy that says it waits
  const waitingIds = new Set(listed.filter((o) => o.status === STATUS.suspended).map((o) => o.id));
  const unique = listed.filter((o) => o.status === STATUS.suspended || !waitingIds.has(o.id));

  // Take profits the server is still holding back until their entry fills
  return [...unique, ...held.orders(client.getAccountId())];
}

/**
 * Distribute total size across TP legs.
 * Legs with an explicit size keep it; the rest split the remainder equally.
 */
function distributeSizes(tps: { size?: number }[], totalSize: number): number[] {
  const specifiedSum = tps.reduce((s, tp) => s + (tp.size ?? 0), 0);
  if (specifiedSum > totalSize + 1e-9) {
    throw new Error(`[HL] Explicit TP sizes (${specifiedSum}) exceed entry size (${totalSize})`);
  }
  const unspecified = tps.filter((tp) => tp.size == null).length;
  const share = unspecified > 0 ? (totalSize - specifiedSum) / unspecified : 0;
  return tps.map((tp) => tp.size ?? share);
}

// ---------------------------------------------------------------------------
// Build HL order wire object
// ---------------------------------------------------------------------------
interface WireParams {
  contractId: string;
  type: OrderType;
  side: OrderSide;
  size: number;
  limitPrice?: number;
  stopPrice?: number;
  reduceOnly?: boolean;
  takeProfit?: boolean;
  /** Market orders: how far through the mid price they may fill. */
  slippage?: number;
}

/**
 * A market order is an immediate-or-cancel limit this far through the mid price, widest first.
 * Hyperliquid refuses prices too far from its oracle price, so when the market itself trades
 * away from the oracle (common on testnet) a tighter limit is tried.
 */
const MARKET_SLIPPAGES = [0.05, 0.02, 0.005, 0.001];
const isPriceBandError = (err: unknown) => err instanceof Error && /too far from oracle/i.test(err.message);

/** Runs a market order, tightening its limit while the exchange refuses the price. A refused order never fills. */
export async function withMarketSlippage<T>(type: OrderType, send: (slippage: number) => Promise<T>): Promise<T> {
  const steps = type === OrderType.Market ? MARKET_SLIPPAGES : MARKET_SLIPPAGES.slice(0, 1);
  for (let i = 0; ; i++) {
    try {
      return await send(steps[i]);
    } catch (err) {
      if (!isPriceBandError(err)) throw err;
      if (i < steps.length - 1) continue;
      throw new Error(type === OrderType.Market
        ? "Hyperliquid refused the price: this market is trading too far from its reference price. Try a limit order closer to it."
        : "Hyperliquid refused the price: it is too far from the market's reference price.");
    }
  }
}

async function midPrice(client: HlClient, coin: string): Promise<number> {
  const mids = await client.info<Record<string, string>>({ type: 'allMids' });
  const mid = parseFloat(mids[coin] ?? '0');
  if (!mid) throw new Error(`[HL] No mid price available for ${coin}`);
  return mid;
}

async function buildOrderWire(client: HlClient, ids: HlIds, params: WireParams): Promise<Record<string, unknown>> {
  const coin = ids.coin(params.contractId);
  const [assetIndex, szDecimals] = await Promise.all([
    getAssetIndex(client, coin),
    getAssetSzDecimals(client, coin),
  ]);

  const isBuy = params.side === OrderSide.Buy;
  const sz = formatSize(params.size, szDecimals);
  if (sz === '0') throw new Error(`[HL] Size ${params.size} is below the smallest ${coin} step`);

  let orderType: Record<string, unknown>;
  let px: string;

  if (params.type === OrderType.Market) {
    const mid = await midPrice(client, coin);
    const slippage = params.slippage ?? MARKET_SLIPPAGES[0];
    px = formatPrice(mid * (isBuy ? 1 + slippage : 1 - slippage), szDecimals);
    orderType = { limit: { tif: 'Ioc' } };
  } else if (params.type === OrderType.Stop) {
    if (params.stopPrice == null) throw new Error('[HL] Stop orders require a stopPrice');
    const triggerPx = formatPrice(params.stopPrice, szDecimals);
    const isMarket = params.limitPrice == null;
    px = isMarket ? triggerPx : formatPrice(params.limitPrice!, szDecimals);
    orderType = { trigger: { isMarket, triggerPx, tpsl: params.takeProfit ? 'tp' : 'sl' } };
  } else if (params.type === OrderType.Limit) {
    if (params.limitPrice == null) throw new Error('[HL] Limit orders require a limitPrice');
    px = formatPrice(params.limitPrice, szDecimals);
    orderType = { limit: { tif: 'Gtc' } };
  } else {
    throw new Error('Hyperliquid has no trailing stop orders');
  }

  return { a: assetIndex, b: isBuy, p: px, s: sz, r: params.reduceOnly ?? false, t: orderType };
}

/** True when the order can only shrink an open position: opposite side, no larger than it. */
async function reducesPosition(client: HlClient, ids: HlIds, params: PlaceOrderParams): Promise<boolean> {
  const position = (await openPositions(client, ids))
    .find((p) => coinOf(p.contractId) === coinOf(params.contractId));
  if (!position) return false;
  const opposite = (position.type === 1) === (params.side === OrderSide.Sell);
  return opposite && params.size <= position.size + 1e-9;
}

type Leg = { price: number; size?: number };

/**
 * A bracket leg as an absolute price. The app sends tick offsets from the entry
 * (with the tick size it measured them in); a price is also accepted.
 */
async function legPrice(client: HlClient, coin: string, leg: BracketParam, entry: () => Promise<number>): Promise<Leg> {
  if ('price' in leg) return leg;
  if (leg.type === OrderType.TrailingStop) throw new Error('Hyperliquid has no trailing stop orders');
  const tickSize = leg.tickSize ?? await getTickSize(client, coin);
  return { price: await entry() + leg.ticks * tickSize, size: leg.size };
}

function sendAction(client: HlClient, action: Record<string, unknown>, context: string) {
  return refreshingAssetsOnRefusal(client, async () => {
    const result = await client.exchange(action);
    assertOrderStatuses(result, context);
    return result;
  });
}

const sendOrders = (client: HlClient, orders: Record<string, unknown>[], grouping: string, context: string) =>
  sendAction(client, { type: 'order', orders, grouping }, context);

/** Market order that can only shrink a position — never opens or flips one. */
export async function placeReduceOnlyMarket(
  client: HlClient,
  ids: HlIds,
  params: { contractId: string; side: OrderSide; size: number },
): Promise<void> {
  await withMarketSlippage(OrderType.Market, async (slippage) => {
    const wire = await buildOrderWire(client, ids, { ...params, type: OrderType.Market, reduceOnly: true, slippage });
    return sendOrders(client, [wire], 'na', 'close position');
  });
}

/** Hyperliquid's smallest order value, in dollars. */
const MIN_ORDER_VALUE = 10;

// ---------------------------------------------------------------------------
// Adapter implementation
// ---------------------------------------------------------------------------
export function createOrders(client: HlClient, ids: HlIds, held: DeferredTargets): ExchangeOrders {
  held.useSender(async ({ coin, side, size, price }) => {
    const exit = { contractId: ids.contract(coin), side, size, reduceOnly: true };
    try {
      const wire = await buildOrderWire(client, ids, { ...exit, type: OrderType.Stop, stopPrice: price, takeProfit: true });
      await sendOrders(client, [wire], 'na', 'take profit');
    } catch {
      // The market is already past the target: a limit there fills at that price or better
      const wire = await buildOrderWire(client, ids, { ...exit, type: OrderType.Limit, limitPrice: price });
      await sendOrders(client, [wire], 'na', 'take profit');
    }
  });

  const placed = (result: unknown, contractId: string) => {
    const oid = extractFirstOid(result);
    return { success: true, orderId: oid != null ? ids.appId(coinOf(contractId), oid) : '' };
  };

  return {
    async place(params: PlaceOrderParams) {
      const { contractId, type, side, size, limitPrice, stopPrice, stopLossBracket, takeProfitBrackets } = params;
      const coin = ids.coin(contractId);

      let entryPrice: Promise<number> | undefined;
      const entry = () => (entryPrice ??= Promise.resolve(limitPrice ?? stopPrice ?? midPrice(client, coin)));
      const [stopLoss, takeProfits] = await Promise.all([
        stopLossBracket ? legPrice(client, coin, stopLossBracket, entry) : undefined,
        Promise.all((takeProfitBrackets ?? []).map((leg) => legPrice(client, coin, leg, entry))),
      ]);

      if (!stopLoss && takeProfits.length === 0) {
        const reduceOnly = type !== OrderType.Market && await reducesPosition(client, ids, params);
        const result = await withMarketSlippage(type, async (slippage) => {
          const wire = await buildOrderWire(client, ids, { contractId, type, side, size, limitPrice, stopPrice, reduceOnly, slippage });
          return sendOrders(client, [wire], 'na', 'place');
        });
        return placed(result, contractId);
      }

      const exit = { contractId, type: OrderType.Stop, side: side === OrderSide.Buy ? OrderSide.Sell : OrderSide.Buy, reduceOnly: true };
      const tpSizes = distributeSizes(takeProfits, size);
      const entryWire = (slippage: number) => buildOrderWire(client, ids, { contractId, type, side, size, limitPrice, stopPrice, slippage });
      const legWires = await Promise.all([
        ...takeProfits.map((tp, i) => buildOrderWire(client, ids, { ...exit, size: tpSizes[i], stopPrice: tp.price, takeProfit: true })),
        ...(stopLoss ? [buildOrderWire(client, ids, { ...exit, size, stopPrice: stopLoss.price })] : []),
      ]);

      // At most one target and one stop go in with the entry: all are accepted or none
      if (takeProfits.length <= 1) {
        const result = await withMarketSlippage(type, async (slippage) =>
          sendOrders(client, [await entryWire(slippage), ...legWires], 'normalTpsl', 'place (bracket)'));
        return placed(result, contractId);
      }

      // Several targets: the stop goes in with the entry, the targets wait for it to fill
      const small = takeProfits.findIndex((tp, i) => tpSizes[i] * tp.price < MIN_ORDER_VALUE);
      if (small >= 0) {
        throw new Error(`Take profit ${small + 1} is worth less than $${MIN_ORDER_VALUE}, Hyperliquid's smallest order. Use a bigger size or fewer targets.`);
      }
      const stopWires = legWires.slice(takeProfits.length);
      const result = await withMarketSlippage(type, async (slippage) =>
        sendOrders(client, [await entryWire(slippage), ...stopWires], stopWires.length ? 'normalTpsl' : 'na', 'place (entry)'));
      const oid = extractFirstOid(result);
      if (oid != null) {
        const szDecimals = await getAssetSzDecimals(client, coin);
        held.add({
          coin, oid, side, size,
          targets: takeProfits.map((tp, i) => ({
            price: parseFloat(formatPrice(tp.price, szDecimals)),
            size: parseFloat(formatSize(tpSizes[i], szDecimals)),
          })),
        });
        if (type === OrderType.Market) await held.check();
      }
      return placed(result, contractId);
    },

    async cancel({ orderId }) {
      if (isHeldTargetId(orderId)) {
        await held.cancel(orderId);
        return { success: true };
      }
      await ids.settled();
      const { coin, oid } = ids.resolve(orderId);
      await sendAction(client, {
        type: 'cancel',
        cancels: [{ a: await getAssetIndex(client, coin), o: oid }],
      }, 'cancel');
      await held.check(); // drops the targets of a cancelled entry right away
      return { success: true };
    },

    modify(params) {
      const { orderId, size, limitPrice, stopPrice } = params as {
        orderId: string;
        size?: number;
        limitPrice?: number;
        stopPrice?: number;
      };

      if (isHeldTargetId(orderId)) {
        return held.modify(orderId, { price: limitPrice ?? stopPrice, size }).then(() => ({ success: true }));
      }

      return held.exclusive(() => ids.modifying(async () => {
        const { coin, oid } = ids.resolve(orderId);
        const wallet = client.getWalletAddress();
        const list = () => client.info<HlOpenOrder[]>({ type: 'frontendOpenOrders', user: wallet });

        const before = await list();
        const existing = before.flatMap((o) => [o, ...(o.children ?? [])]).find((o) => o.coin === coin && o.oid === oid);
        if (!existing) throw new Error(`[HL] Order not found: ${orderId}`);

        const [assetIndex, szDecimals] = await Promise.all([getAssetIndex(client, coin), getAssetSzDecimals(client, coin)]);
        const price = (next: number | undefined, current: string) => formatPrice(next ?? parseFloat(current), szDecimals);

        /** Modifies one order in place, so a stop loss is never missing between a cancel and a re-place. */
        const change = async (target: HlOpenOrder, next: { size?: number; limitPrice?: number; stopPrice?: number }) => {
          let t: Record<string, unknown>;
          let px: string;
          if (target.isTrigger) {
            const takeProfit = isTakeProfit(target.orderType);
            // The app moves a target by its limit price and a stop by its stop price
            const triggerPx = price(takeProfit ? next.limitPrice ?? next.stopPrice : next.stopPrice, target.triggerPx ?? target.limitPx);
            const isMarket = target.orderType.includes('Market');
            px = isMarket ? triggerPx : price(takeProfit ? undefined : next.limitPrice, target.limitPx);
            t = { trigger: { isMarket, triggerPx, tpsl: takeProfit ? 'tp' : 'sl' } };
          } else {
            px = price(next.limitPrice, target.limitPx);
            t = { limit: { tif: 'Gtc' } };
          }
          const sz = formatSize(next.size ?? parseFloat(target.sz), szDecimals);
          const known = new Set((await list()).flatMap((o) => [o, ...(o.children ?? [])]).map((o) => o.oid));
          const result = await sendAction(client, {
            type: 'batchModify',
            modifies: [{
              oid: target.oid,
              order: { a: assetIndex, b: target.side === 'B', p: px, s: sz, r: target.reduceOnly ?? false, t },
            }],
          }, 'modify');

          let newOid = extractFirstOid(result);
          if (newOid == null) {
            newOid = (await list()).flatMap((o) => [o, ...(o.children ?? [])])
              .find((o) => o.coin === coin && o.side === target.side && !known.has(o.oid))?.oid ?? null;
          }
          if (newOid != null && newOid !== target.oid) {
            ids.replaced(target.oid, newOid);
            held.entryMoved(target.oid, newOid);
          }
          return parseFloat(target.isTrigger ? price(next.stopPrice ?? next.limitPrice, target.triggerPx ?? target.limitPx) : px);
        };

        const priceBefore = parseFloat(existing.isTrigger ? existing.triggerPx ?? existing.limitPx : existing.limitPx);
        const priceAfter = await change(existing, { size, limitPrice, stopPrice });

        // Hyperliquid leaves a waiting stop / target where it was: they keep their distance to the entry
        const shift = priceAfter - priceBefore;
        if (!existing.reduceOnly && shift) {
          held.shift(ids.resolve(orderId).oid, (p) => parseFloat(formatPrice(p + shift, szDecimals)));
          for (const leg of existing.children ?? []) {
            const to = parseFloat(leg.triggerPx ?? leg.limitPx) + shift;
            try {
              await change(leg, { stopPrice: to, limitPrice: isTakeProfit(leg.orderType) ? to : undefined });
            } catch (err) {
              const what = isTakeProfit(leg.orderType) ? 'take profit' : 'stop loss';
              throw new Error(`The order moved, but its ${what} did not: ${err instanceof Error ? err.message : err}`);
            }
          }
        }
        return { success: true };
      }));
    },

    async searchOpen() {
      return { success: true, orders: await openOrders(client, ids, held) };
    },
  };
}
