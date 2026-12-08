import type { BracketParam, ExchangeOrders, PlaceOrderParams } from '../types';
import { OrderSide, OrderType } from '../../types/enums';
import type { OkxClient, OkxState } from './client';
import { orderId, parseOrderId, type Leg, type OkxIds, type OrderRef } from './ids';
import { toCoins, toContracts, toPrice, type OkxInstrument, type OkxInstruments } from './instruments';
import { openPositions } from './positions';

// ---------------------------------------------------------------------------
// OKX shapes. Empty strings mean "not set".
// ---------------------------------------------------------------------------
export interface OkxAttached {
  attachAlgoId?: string;
  tpTriggerPx?: string;
  slTriggerPx?: string;
  sz?: string;
}

export interface OkxOrder {
  instId: string;
  ordId: string;
  side: 'buy' | 'sell';
  sz: string;
  accFillSz: string;
  px: string;
  attachAlgoOrds?: OkxAttached[];
}

export interface OkxAlgo {
  instId: string;
  algoId: string;
  ordType: 'conditional' | 'oco' | 'trigger';
  side: 'buy' | 'sell';
  sz: string;
  tpTriggerPx?: string;
  slTriggerPx?: string;
  triggerPx?: string;
  attachAlgoOrds?: OkxAttached[];
}

/** App order status codes (frontend types/enums OrderStatus). */
export const STATUS = { working: 1, filled: 2, cancelled: 3, suspended: 8 } as const;

/** Positions are opened with cross margin. */
const MARGIN_MODE = 'cross';
/** OKX's way of saying "fill at market" once a trigger is hit. */
const AT_MARKET = '-1';
/** A trigger price of zero removes that stop or target. */
const REMOVE = '0';

const sideOf = (side: 'buy' | 'sell') => (side === 'buy' ? OrderSide.Buy : OrderSide.Sell);

/**
 * The app draws a stop as a stop order (stopPrice) and a target as a limit order
 * (limitPrice), whatever OKX triggers underneath.
 */
function appOrder(
  ref: OrderRef, accountId: string, ids: OkxIds, side: OrderSide, size: number,
  price: { limit: number } | { stop: number },
) {
  const stop = 'stop' in price;
  return {
    id: orderId(ref),
    contractId: ids.contract(ref.instId),
    accountId,
    side,
    size,
    type: stop ? OrderType.Stop : OrderType.Limit,
    limitPrice: 'limit' in price ? price.limit : undefined,
    stopPrice: 'stop' in price ? price.stop : undefined,
    status: STATUS.working as number,
    customTag: undefined as string | undefined,
  };
}

export type AppOrder = ReturnType<typeof appOrder>;

/** The stops and targets riding on an entry that hasn't filled. They close it: opposite side. */
function waitingLegs(
  entry: { instId: string; parentId: string; stopEntry: boolean; side: 'buy' | 'sell'; sz: string; attachAlgoOrds?: OkxAttached[] },
  accountId: string, ids: OkxIds, instrument: OkxInstrument,
): AppOrder[] {
  const exit = entry.side === 'buy' ? OrderSide.Sell : OrderSide.Buy;
  return (entry.attachAlgoOrds ?? []).flatMap((attached, index) => {
    const size = toCoins(instrument, Number(attached.sz || entry.sz));
    const leg = (name: Leg, price: number): AppOrder => ({
      ...appOrder(
        { kind: 'waiting', instId: entry.instId, parentId: entry.parentId, attachId: attached.attachAlgoId || String(index), leg: name, stopEntry: entry.stopEntry },
        accountId, ids, exit, size, name === 'sl' ? { stop: price } : { limit: price },
      ),
      status: STATUS.suspended,
      customTag: name === 'sl' ? 'OKX-SL' : 'OKX-TP',
    });
    return [
      ...(Number(attached.slTriggerPx) > 0 ? [leg('sl', Number(attached.slTriggerPx))] : []),
      ...(Number(attached.tpTriggerPx) > 0 ? [leg('tp', Number(attached.tpTriggerPx))] : []),
    ];
  });
}

export function mapOrder(o: OkxOrder, accountId: string, ids: OkxIds, instrument: OkxInstrument): AppOrder[] {
  const size = toCoins(instrument, Number(o.sz) - Number(o.accFillSz || 0));
  const order = appOrder({ kind: 'order', instId: o.instId, ordId: o.ordId }, accountId, ids, sideOf(o.side), size, { limit: Number(o.px) });
  return [order, ...waitingLegs({ ...o, parentId: o.ordId, stopEntry: false }, accountId, ids, instrument)];
}

export function mapAlgo(o: OkxAlgo, accountId: string, ids: OkxIds, instrument: OkxInstrument): AppOrder[] {
  const size = toCoins(instrument, Number(o.sz || 0));
  const make = (leg: Leg, price: { limit: number } | { stop: number }) =>
    appOrder({ kind: 'algo', instId: o.instId, algoId: o.algoId, leg }, accountId, ids, sideOf(o.side), size, price);

  if (o.ordType === 'trigger') {
    return [
      make('entry', { stop: Number(o.triggerPx) }),
      ...waitingLegs({ ...o, parentId: o.algoId, stopEntry: true }, accountId, ids, instrument),
    ];
  }
  return [
    ...(Number(o.slTriggerPx) > 0 ? [make('sl', { stop: Number(o.slTriggerPx) })] : []),
    ...(Number(o.tpTriggerPx) > 0 ? [make('tp', { limit: Number(o.tpTriggerPx) })] : []),
  ];
}

const pendingOrders = (client: OkxClient) =>
  client.get<OkxOrder[]>('/api/v5/trade/orders-pending', { instType: 'SWAP' });

async function pendingAlgos(client: OkxClient): Promise<OkxAlgo[]> {
  const lists = await Promise.all(['conditional,oco', 'trigger'].map((ordType) =>
    client.get<OkxAlgo[]>('/api/v5/trade/orders-algo-pending', { instType: 'SWAP', ordType })));
  return lists.flat();
}

export async function openOrders(client: OkxClient, ids: OkxIds, instruments: OkxInstruments): Promise<AppOrder[]> {
  const [orders, algos, list] = await Promise.all([pendingOrders(client), pendingAlgos(client), instruments.all()]);
  const accountId = client.accountId();
  return [
    ...orders.flatMap((o) => (list.has(o.instId) ? mapOrder(o, accountId, ids, list.get(o.instId)!) : [])),
    ...algos.flatMap((o) => (list.has(o.instId) ? mapAlgo(o, accountId, ids, list.get(o.instId)!) : [])),
  ];
}

// ---------------------------------------------------------------------------
// Placing
// ---------------------------------------------------------------------------
type PricedLeg = { price: number; size?: number };

/** A bracket leg as a price. The app sends tick offsets from the entry; a price is also accepted. */
function pricedLeg(leg: BracketParam, instrument: OkxInstrument, entry: number): PricedLeg {
  if ('price' in leg) return leg;
  if (leg.type === OrderType.TrailingStop) throw new Error('Trailing stops are not available on OKX here');
  return { price: entry + leg.ticks * (leg.tickSize ?? Number(instrument.tickSz)), size: leg.size };
}

/** Legs with their own size keep it; the rest share what is left. */
function targetSizes(targets: PricedLeg[], total: number): number[] {
  const given = targets.reduce((sum, t) => sum + (t.size ?? 0), 0);
  if (given > total + 1e-9) throw new Error('The take profit sizes add up to more than the order');
  const open = targets.filter((t) => t.size == null).length;
  return targets.map((t) => t.size ?? (total - given) / open);
}

/** The stops and targets sent along with an entry. */
export function attachedOrders(
  instrument: OkxInstrument, size: number, stop: PricedLeg | undefined, targets: PricedLeg[],
): Record<string, string>[] {
  const sl = stop ? { slTriggerPx: toPrice(instrument, stop.price), slOrdPx: AT_MARKET } : null;
  const tp = (t: PricedLeg) => ({ tpTriggerPx: toPrice(instrument, t.price), tpOrdPx: AT_MARKET });
  if (targets.length <= 1) {
    const one = { ...(targets[0] ? tp(targets[0]) : {}), ...(sl ?? {}) };
    return Object.keys(one).length ? [one] : [];
  }
  const sizes = targetSizes(targets, size);
  return [
    ...targets.map((t, i) => ({ ...tp(t), sz: toContracts(instrument, sizes[i]) })),
    ...(sl ? [sl] : []),
  ];
}

export function createOrders(
  client: OkxClient, state: OkxState, ids: OkxIds, instruments: OkxInstruments,
): ExchangeOrders {
  const assertCanTrade = () => {
    if (state.blocked) throw new Error(state.blocked);
  };

  /** True when the order can only shrink an open position: opposite side, no larger than it. */
  async function reducesPosition(params: PlaceOrderParams): Promise<boolean> {
    const position = (await openPositions(client, ids, instruments)).find((p) => p.contractId === params.contractId);
    if (!position) return false;
    const opposite = (position.type === 1) === (params.side === OrderSide.Sell);
    return opposite && params.size <= position.size + 1e-9;
  }

  const lastPrice = async (instId: string) =>
    Number((await client.public<{ last: string }[]>('/api/v5/market/ticker', { instId }))[0].last);

  const findAlgo = async (algoId: string) => {
    const found = (await pendingAlgos(client)).find((a) => a.algoId === algoId);
    if (!found) throw new Error('OKX: that order is no longer open');
    return found;
  };

  const findOrder = async (ordId: string) => {
    const found = (await pendingOrders(client)).find((o) => o.ordId === ordId);
    if (!found) throw new Error('OKX: that order is no longer open');
    return found;
  };

  const amendOrder = (body: Record<string, unknown>) => client.post('/api/v5/trade/amend-order', body);
  const amendAlgo = (body: Record<string, unknown>) => client.post('/api/v5/trade/amend-algos', body);

  /** The change that moves (or, at price zero, removes) one stop or target. */
  const legChange = (leg: Leg, price: string): Record<string, string> => (leg === 'sl'
    ? { newSlTriggerPx: price, newSlOrdPx: AT_MARKET }
    : { newTpTriggerPx: price, newTpOrdPx: AT_MARKET });

  const amendWaiting = (ref: Extract<OrderRef, { kind: 'waiting' }>, change: Record<string, string>) => (ref.stopEntry
    ? amendAlgo({ instId: ref.instId, algoId: ref.parentId, attachAlgoOrds: [change] })
    : amendOrder({ instId: ref.instId, ordId: ref.parentId, attachAlgoOrds: [{ attachAlgoId: ref.attachId, ...change }] }));

  /** Attached stops and targets keep their distance to an entry that moved. */
  const shifted = (instrument: OkxInstrument, attached: OkxAttached[] | undefined, shift: number) =>
    (attached ?? []).map((a) => ({
      ...(a.attachAlgoId ? { attachAlgoId: a.attachAlgoId } : {}),
      ...(Number(a.slTriggerPx) > 0 ? legChange('sl', toPrice(instrument, Number(a.slTriggerPx) + shift)) : {}),
      ...(Number(a.tpTriggerPx) > 0 ? legChange('tp', toPrice(instrument, Number(a.tpTriggerPx) + shift)) : {}),
    }));

  return {
    async place(params: PlaceOrderParams) {
      assertCanTrade();
      const { contractId, type, size, limitPrice, stopPrice, stopLossBracket, takeProfitBrackets } = params;
      const instId = ids.instId(contractId);
      const instrument = await instruments.get(instId);
      const side = params.side === OrderSide.Buy ? 'buy' : 'sell';
      if (type === OrderType.TrailingStop) throw new Error('Trailing stops are not available on OKX here');
      if (type === OrderType.Limit && limitPrice == null) throw new Error('A limit order needs a price');
      if (type === OrderType.Stop && stopPrice == null) throw new Error('A stop order needs a price');

      const hasLegs = !!stopLossBracket || !!takeProfitBrackets?.length;
      const entry = !hasLegs ? 0 : limitPrice ?? stopPrice ?? await lastPrice(instId);
      const stop = stopLossBracket ? pricedLeg(stopLossBracket, instrument, entry) : undefined;
      const targets = (takeProfitBrackets ?? []).map((leg) => pricedLeg(leg, instrument, entry));
      const attachAlgoOrds = attachedOrders(instrument, size, stop, targets);
      const attached = attachAlgoOrds.length ? { attachAlgoOrds } : {};

      const base = { instId, tdMode: MARGIN_MODE, side, sz: toContracts(instrument, size) };
      const reduceOnly = !hasLegs && type !== OrderType.Market && await reducesPosition(params);

      if (type === OrderType.Stop) {
        if (targets.length > 1) throw new Error('OKX takes one take profit on a stop entry');
        const body = reduceOnly
          // A stop on an open position
          ? { ...base, ordType: 'conditional', reduceOnly: true, slTriggerPx: toPrice(instrument, stopPrice!), slOrdPx: AT_MARKET }
          : { ...base, ordType: 'trigger', triggerPx: toPrice(instrument, stopPrice!), orderPx: AT_MARKET, ...attached };
        const [result] = await client.post<{ algoId: string }[]>('/api/v5/trade/order-algo', body);
        return { success: true, orderId: orderId({ kind: 'algo', instId, algoId: result.algoId, leg: reduceOnly ? 'sl' : 'entry' }) };
      }

      const [result] = await client.post<{ ordId: string }[]>('/api/v5/trade/order', {
        ...base,
        ...(type === OrderType.Market ? { ordType: 'market' } : { ordType: 'limit', px: toPrice(instrument, limitPrice!) }),
        ...(reduceOnly ? { reduceOnly: true } : {}),
        ...attached,
      });
      return { success: true, orderId: orderId({ kind: 'order', instId, ordId: result.ordId }) };
    },

    async cancel({ orderId: id }) {
      const ref = parseOrderId(id);
      if (ref.kind === 'order') {
        await client.post('/api/v5/trade/cancel-order', { instId: ref.instId, ordId: ref.ordId });
      } else if (ref.kind === 'waiting') {
        await amendWaiting(ref, legChange(ref.leg, REMOVE));
      } else {
        const algo = await findAlgo(ref.algoId);
        // A stop and target pair is one OKX order: cancelling one side keeps the other
        const paired = ref.leg !== 'entry' && Number(algo.slTriggerPx) > 0 && Number(algo.tpTriggerPx) > 0;
        if (paired) await amendAlgo({ instId: ref.instId, algoId: ref.algoId, ...legChange(ref.leg, REMOVE) });
        else await client.post('/api/v5/trade/cancel-algos', [{ instId: ref.instId, algoId: ref.algoId }]);
      }
      return { success: true };
    },

    async modify(params) {
      assertCanTrade();
      const { orderId: id, size, limitPrice, stopPrice } = params as {
        orderId: string;
        size?: number;
        limitPrice?: number;
        stopPrice?: number;
      };
      const ref = parseOrderId(id);
      const instrument = await instruments.get(ref.instId);
      // The app moves a target by its limit price and a stop by its stop price
      const wanted = ref.kind !== 'order' && ref.leg === 'tp' ? limitPrice ?? stopPrice : stopPrice ?? limitPrice;
      const price = wanted == null ? undefined : toPrice(instrument, wanted);

      if (ref.kind === 'order') {
        const existing = await findOrder(ref.ordId);
        const shift = price == null ? 0 : Number(price) - Number(existing.px);
        await amendOrder({
          instId: ref.instId,
          ordId: ref.ordId,
          ...(price == null ? {} : { newPx: price }),
          // OKX counts the part already filled in the new size
          ...(size == null ? {} : { newSz: toContracts(instrument, size + toCoins(instrument, Number(existing.accFillSz || 0))) }),
          ...(shift && existing.attachAlgoOrds?.length ? { attachAlgoOrds: shifted(instrument, existing.attachAlgoOrds, shift) } : {}),
        });
      } else if (ref.kind === 'waiting') {
        if (price != null) await amendWaiting(ref, legChange(ref.leg, price));
      } else {
        const newSz = size == null ? {} : { newSz: toContracts(instrument, size) };
        if (ref.leg === 'entry') {
          const existing = await findAlgo(ref.algoId);
          const shift = price == null ? 0 : Number(price) - Number(existing.triggerPx);
          await amendAlgo({
            instId: ref.instId,
            algoId: ref.algoId,
            ...newSz,
            ...(price == null ? {} : { newTriggerPx: price, newOrdPx: AT_MARKET }),
            ...(shift && existing.attachAlgoOrds?.length ? { attachAlgoOrds: shifted(instrument, existing.attachAlgoOrds, shift) } : {}),
          });
        } else {
          await amendAlgo({ instId: ref.instId, algoId: ref.algoId, ...newSz, ...(price == null ? {} : legChange(ref.leg, price)) });
        }
      }
      return { success: true };
    },

    async searchOpen() {
      return { success: true, orders: await openOrders(client, ids, instruments) };
    },
  };
}
