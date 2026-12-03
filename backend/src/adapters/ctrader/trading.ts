import type { ExchangeOrders, ExchangePositions, ExchangeTrades, PlaceOrderParams } from '../types';
import { OrderType, OrderSide } from '../../types/enums';
import { PT, ORDER_TYPE, TRADE_SIDE, PRICE_SCALE, EXECUTION, POSITION_STATUS } from './protocol';
import { makeContractId, parseContractId, type CtSession, type CtSymbol } from './session';
import { protectionLegs, protectionId, parseProtectionId, hasLeg, openPositions, amendProtection, type Leg } from './protection';

const FILL_WAIT_MS = 8000;
const fromWirePrice = (p: unknown, digits: number) => Number((Number(p) / PRICE_SCALE).toFixed(digits));

/** Lots → wire volume, snapped to the symbol's step. Out-of-range sizes are refused, never adjusted. */
function toVolume(lots: number, s: CtSymbol): number {
  const volume = Math.round(Math.round(lots * s.lotSize) / s.stepVolume) * s.stepVolume;
  if (volume < s.minVolume) throw new Error(`The smallest size for ${s.name} is ${s.minVolume / s.lotSize} lots`);
  if (volume > s.maxVolume) throw new Error(`The largest size for ${s.name} is ${s.maxVolume / s.lotSize} lots`);
  return volume;
}

/**
 * Stop / target fields for a new order. Tick brackets are distances from the entry price,
 * which cTrader accepts directly (also on market orders, where the entry isn't known yet).
 */
function protection(params: PlaceOrderParams, s: CtSymbol) {
  const out: Record<string, number | boolean> = {};
  const legs = [
    { bracket: params.stopLossBracket, relative: 'relativeStopLoss', absolute: 'stopLoss' },
    { bracket: params.takeProfitBrackets?.[0], relative: 'relativeTakeProfit', absolute: 'takeProfit' },
  ];
  for (const { bracket, relative, absolute } of legs) {
    if (!bracket) continue;
    if ('ticks' in bracket) {
      // 1/100000 of a price unit; one tick is 10^(5 - digits) of those
      out[relative] = Math.abs(bracket.ticks) * Math.round(PRICE_SCALE / 10 ** s.digits);
      if (relative === 'relativeStopLoss' && bracket.type === OrderType.TrailingStop) out['trailingStopLoss'] = true;
    } else if (params.type === OrderType.Market) {
      throw new Error('cTrader market orders need the stop and target as a distance, not a price');
    } else {
      out[absolute] = bracket.price;
    }
  }
  return out;
}
const toLots = (volume: unknown, s: CtSymbol) => Number(volume) / s.lotSize;

export function mapOrder(accountId: number, o: Record<string, unknown>, s: CtSymbol) {
  const td = (o['tradeData'] ?? {}) as Record<string, unknown>;
  const wireType = Number(o['orderType']);
  const type = wireType === ORDER_TYPE.LIMIT ? OrderType.Limit
    : wireType === ORDER_TYPE.MARKET ? OrderType.Market : OrderType.Stop;
  return {
    id: String(o['orderId']),
    accountId: String(accountId),
    contractId: makeContractId(accountId, Number(td['symbolId'])),
    status: 1, // open
    type,
    side: Number(td['tradeSide']) === TRADE_SIDE.BUY ? OrderSide.Buy : OrderSide.Sell,
    size: toLots(td['volume'], s),
    limitPrice: o['limitPrice'] !== undefined ? Number(o['limitPrice']) : undefined,
    stopPrice: o['stopPrice'] !== undefined ? Number(o['stopPrice']) : undefined,
    customTag: o['label'] ? String(o['label']) : undefined,
  };
}

export function mapPosition(accountId: number, p: Record<string, unknown>, s: CtSymbol) {
  const td = (p['tradeData'] ?? {}) as Record<string, unknown>;
  return {
    id: String(p['positionId']),
    accountId: String(accountId),
    contractId: makeContractId(accountId, Number(td['symbolId'])),
    type: Number(td['tradeSide']) === TRADE_SIDE.BUY ? 1 : 2, // 1 long, 2 short
    size: toLots(td['volume'], s),
    averagePrice: Number(p['price'] ?? 0),
  };
}

export function createOrders(session: CtSession): ExchangeOrders {
  /**
   * Sends a new order and, for market orders, waits to hear that it filled — cTrader
   * first only says "accepted" and can still reject it (e.g. not enough money).
   */
  async function submit(accountId: number, request: Record<string, unknown>, waitForFill: boolean) {
    const events: Record<string, unknown>[] = [];
    let wake = () => {};
    const unlisten = session.onAccountEvent((id, pt, p) => {
      if (id !== accountId || (pt !== PT.EXECUTION_EVENT && pt !== PT.ORDER_ERROR_EVENT)) return;
      events.push(p);
      wake();
    });
    try {
      const first = await session.request(accountId, PT.NEW_ORDER_REQ, request);
      const orderId = ((first['order'] ?? {}) as Record<string, unknown>)['orderId'];
      const deadline = Date.now() + FILL_WAIT_MS;
      for (;;) {
        const mine = [first, ...events].filter((e) =>
          ((e['order'] ?? {}) as Record<string, unknown>)['orderId'] === orderId || e['orderId'] === orderId);
        const failed = mine.find((e) => e['errorCode']
          || ([EXECUTION.REJECTED, EXECUTION.CANCELLED, EXECUTION.EXPIRED] as number[]).includes(Number(e['executionType'])));
        if (failed) throw new Error(`cTrader rejected the order: ${String(failed['errorCode'] ?? 'not filled')} ${String(failed['description'] ?? '')}`.trim());
        const filled = mine.some((e) => Number(e['executionType']) === EXECUTION.FILLED);
        if (!waitForFill || filled || Date.now() >= deadline) return String(orderId ?? '');
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, deadline - Date.now());
          wake = () => { clearTimeout(timer); resolve(); };
        });
      }
    } finally {
      unlisten();
    }
  }

  /**
   * A stop or limit that would exactly close the open position is the app adding that
   * position's stop loss / take profit. Sent as an ordinary order, a hedging account
   * would open a second, opposite position instead.
   */
  async function asProtection(params: PlaceOrderParams, accountId: number, symbolId: number, sym: CtSymbol) {
    const trailing = params.type === OrderType.TrailingStop;
    const price = trailing ? params.trailPrice
      : params.type === OrderType.Stop ? params.stopPrice
        : params.type === OrderType.Limit ? params.limitPrice : undefined;
    if (price === undefined || params.stopLossBracket || params.takeProfitBrackets?.length) return null;
    const leg: Leg = params.type === OrderType.Limit ? 'takeProfit' : 'stopLoss';
    const closingSide = params.side === OrderSide.Buy ? TRADE_SIDE.SELL : TRADE_SIDE.BUY;
    const matches = (await openPositions(session, accountId)).filter((p) => {
      const td = (p['tradeData'] ?? {}) as Record<string, unknown>;
      return Number(td['symbolId']) === symbolId && Number(td['tradeSide']) === closingSide
        && Number(td['volume']) === toVolume(params.size, sym) && !hasLeg(p, { leg, trailing });
    });
    if (matches.length !== 1) return null;
    await amendProtection(session, accountId, matches[0], { leg, price, trailing });
    return protectionId(leg, matches[0]['positionId'], trailing);
  }

  return {
    async place(params: PlaceOrderParams) {
      const { accountId, symbolId } = parseContractId(params.contractId);
      // Never trade on a different account from the one selected (e.g. live instead of demo)
      if (String(accountId) !== String(params.accountId)) {
        throw new Error('This symbol belongs to another cTrader account. Pick it again from symbol search.');
      }
      const sym = await session.symbol(accountId, symbolId);
      const protectionOrderId = await asProtection(params, accountId, symbolId, sym);
      if (protectionOrderId) return { success: true, orderId: protectionOrderId };

      const orderType = params.type === OrderType.Market ? ORDER_TYPE.MARKET
        : params.type === OrderType.Limit ? ORDER_TYPE.LIMIT
        : params.type === OrderType.Stop ? ORDER_TYPE.STOP : null;
      if (orderType === null) throw new Error('This order type is not supported on cTrader yet');

      const orderId = await submit(accountId, {
        symbolId,
        orderType,
        tradeSide: params.side === OrderSide.Buy ? TRADE_SIDE.BUY : TRADE_SIDE.SELL,
        volume: toVolume(params.size, sym),
        ...(params.limitPrice !== undefined ? { limitPrice: params.limitPrice } : {}),
        ...(params.stopPrice !== undefined ? { stopPrice: params.stopPrice } : {}),
        ...protection(params, sym),
      }, orderType === ORDER_TYPE.MARKET);
      return { success: true, orderId };
    },

    async cancel({ accountId, orderId }) {
      const protect = parseProtectionId(String(orderId));
      if (protect) {
        const position = (await openPositions(session, accountId)).find((p) => Number(p['positionId']) === protect.positionId);
        // A closed position has already taken its stop and target with it
        // Nor is there anything to do for the old id after a switch to or from trailing
        if (position && hasLeg(position, protect)) await amendProtection(session, accountId, position, { leg: protect.leg, price: null });
        return { success: true };
      }
      await session.request(accountId, PT.CANCEL_ORDER_REQ, { orderId: Number(orderId) });
      return { success: true };
    },

    async modify(params) {
      const accountId = String(params['accountId']);
      const protect = parseProtectionId(String(params['orderId']));
      if (protect) {
        const position = (await openPositions(session, accountId)).find((p) => Number(p['positionId']) === protect.positionId);
        if (!position) throw new Error('That position is already closed');
        // Dragging a trailing stop sends its new price as `trailPrice`
        const price = protect.leg === 'takeProfit' ? params['limitPrice'] : params['stopPrice'] ?? params['trailPrice'];
        // Their size always follows the position's, so a size-only change has nothing to send
        if (price !== undefined) await amendProtection(session, accountId, position, { leg: protect.leg, price: Number(price) });
        return { success: true };
      }
      const orderId = Number(params['orderId']);
      let volume: number | undefined;
      if (params['size'] !== undefined) {
        const rec = await session.request(accountId, PT.RECONCILE_REQ, {});
        const o = ((rec['order'] as Record<string, unknown>[] | undefined) ?? []).find((x) => Number(x['orderId']) === orderId);
        const symbolId = Number(((o?.['tradeData'] ?? {}) as Record<string, unknown>)['symbolId']);
        volume = toVolume(Number(params['size']), await session.symbol(accountId, symbolId));
      }
      await session.request(accountId, PT.AMEND_ORDER_REQ, {
        orderId,
        ...(volume !== undefined ? { volume } : {}),
        ...(params['limitPrice'] !== undefined ? { limitPrice: params['limitPrice'] } : {}),
        ...(params['stopPrice'] !== undefined ? { stopPrice: params['stopPrice'] } : {}),
      });
      return { success: true };
    },

    async searchOpen(accountId) {
      const rec = await session.request(accountId, PT.RECONCILE_REQ, {});
      const orders = [];
      for (const o of (rec['order'] as Record<string, unknown>[] | undefined) ?? []) {
        if (Number(o['orderType']) === ORDER_TYPE.STOP_LOSS_TAKE_PROFIT) continue; // read from the position below
        const symbolId = Number(((o['tradeData'] ?? {}) as Record<string, unknown>)['symbolId']);
        orders.push(mapOrder(Number(accountId), o, await session.symbol(accountId, symbolId)));
      }
      for (const p of (rec['position'] as Record<string, unknown>[] | undefined) ?? []) {
        if (Number(p['positionStatus']) === POSITION_STATUS.CREATED) continue;
        const symbolId = Number(((p['tradeData'] ?? {}) as Record<string, unknown>)['symbolId']);
        for (const leg of protectionLegs(Number(accountId), p, await session.symbol(accountId, symbolId))) {
          if (leg.order) orders.push(leg.order);
        }
      }
      return { success: true, orders };
    },
  };
}

export function createPositions(session: CtSession): ExchangePositions {
  return {
    async searchOpen(accountId) {
      const rec = await session.request(accountId, PT.RECONCILE_REQ, {});
      const positions = [];
      for (const p of (rec['position'] as Record<string, unknown>[] | undefined) ?? []) {
        const symbolId = Number(((p['tradeData'] ?? {}) as Record<string, unknown>)['symbolId']);
        positions.push(mapPosition(Number(accountId), p, await session.symbol(accountId, symbolId)));
      }
      return { success: true, positions };
    },

    async closeContract({ accountId, contractId }) {
      const { symbolId } = parseContractId(contractId);
      const rec = await session.request(accountId, PT.RECONCILE_REQ, {});
      const open = ((rec['position'] as Record<string, unknown>[] | undefined) ?? [])
        .filter((p) => Number(((p['tradeData'] ?? {}) as Record<string, unknown>)['symbolId']) === symbolId);
      for (const p of open) {
        const td = (p['tradeData'] ?? {}) as Record<string, unknown>;
        await session.request(accountId, PT.CLOSE_POSITION_REQ, { positionId: Number(p['positionId']), volume: Number(td['volume']) });
      }
      return { success: true };
    },
  };
}

export function createTrades(session: CtSession): ExchangeTrades {
  return {
    async search({ accountId, startTimestamp, endTimestamp }) {
      const res = await session.request(accountId, PT.DEAL_LIST_REQ, {
        fromTimestamp: new Date(startTimestamp).getTime(),
        toTimestamp: endTimestamp ? new Date(endTimestamp).getTime() : Date.now(),
        maxRows: 1000,
      });
      const trades = [];
      for (const d of (res['deal'] as Record<string, unknown>[] | undefined) ?? []) {
        const sym = await session.symbol(accountId, Number(d['symbolId']));
        const money = 10 ** Number(d['moneyDigits'] ?? 2);
        const close = d['closePositionDetail'] as Record<string, unknown> | undefined;
        const commission = Math.abs(Number(d['commission'] ?? 0)) / money;
        trades.push({
          id: String(d['dealId']),
          accountId: String(accountId),
          contractId: makeContractId(accountId, Number(d['symbolId'])),
          price: fromWirePrice(Number(d['executionPrice']) * PRICE_SCALE, sym.digits),
          profitAndLoss: close ? (Number(close['grossProfit']) + Number(close['swap'] ?? 0)) / money : null,
          fees: 0,
          commissions: commission,
          side: Number(d['tradeSide']) === TRADE_SIDE.BUY ? OrderSide.Buy : OrderSide.Sell,
          size: toLots(d['filledVolume'], sym),
          voided: false,
          orderId: String(d['orderId']),
          creationTimestamp: new Date(Number(d['executionTimestamp'] ?? d['createTimestamp'])).toISOString(),
        });
      }
      return { success: true, trades };
    },
  };
}
