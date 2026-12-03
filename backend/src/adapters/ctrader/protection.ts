/**
 * cTrader keeps a position's stop loss and take profit on the position itself; they are
 * not open orders. The app draws and edits them as orders with made-up ids
 * ("SL.<positionId>", "TSL.<positionId>" while trailing, "TP.<positionId>"), translated
 * here to position amendments.
 *
 * The id changes with trailing on purpose: the app switches it by placing the new kind
 * and then cancelling the old id, which must not remove the stop it has just set.
 */
import { OrderType, OrderSide } from '../../types/enums';
import { PT, TRADE_SIDE } from './protocol';
import { makeContractId, type CtSession, type CtSymbol } from './session';

export type Leg = 'stopLoss' | 'takeProfit';
export interface ProtectionRef { leg: Leg; trailing: boolean; positionId: number }
type Raw = Record<string, unknown>;

const KINDS = [
  { prefix: 'SL', leg: 'stopLoss', trailing: false, type: OrderType.Stop },
  { prefix: 'TSL', leg: 'stopLoss', trailing: true, type: OrderType.TrailingStop },
  { prefix: 'TP', leg: 'takeProfit', trailing: false, type: OrderType.Limit },
] as const;

export function protectionId(leg: Leg, positionId: unknown, trailing = false) {
  const kind = KINDS.find((k) => k.leg === leg && k.trailing === (leg === 'stopLoss' && trailing))!;
  return `${kind.prefix}.${positionId}`;
}

export function parseProtectionId(orderId: string): ProtectionRef | null {
  const [prefix, id] = orderId.split('.');
  const kind = KINDS.find((k) => k.prefix === prefix);
  return kind && /^\d+$/.test(id ?? '') ? { leg: kind.leg, trailing: kind.trailing, positionId: Number(id) } : null;
}

/** Whether the position currently has the leg this id stands for. */
export const hasLeg = (p: Raw, ref: Pick<ProtectionRef, 'leg' | 'trailing'>) =>
  p[ref.leg] !== undefined && (ref.leg !== 'stopLoss' || Boolean(p['trailingStopLoss']) === ref.trailing);

/** Every possible id of a position as an app order; `order` is null where it isn't set. */
export function protectionLegs(accountId: number, p: Raw, s: CtSymbol) {
  const td = (p['tradeData'] ?? {}) as Raw;
  const isLong = Number(td['tradeSide']) === TRADE_SIDE.BUY;
  return KINDS.map((kind) => {
    const base = {
      id: `${kind.prefix}.${p['positionId']}`,
      accountId: String(accountId),
      contractId: makeContractId(accountId, Number(td['symbolId'])),
      type: kind.type,
      side: isLong ? OrderSide.Sell : OrderSide.Buy,
      size: Number(td['volume']) / s.lotSize,
    };
    if (!hasLeg(p, kind)) return { base, order: null };
    const price = Number(Number(p[kind.leg]).toFixed(s.digits));
    return { base, order: { ...base, status: 1, ...(kind.leg === 'stopLoss' ? { stopPrice: price } : { limitPrice: price }) } };
  });
}

export async function openPositions(session: CtSession, accountId: number | string): Promise<Raw[]> {
  const rec = await session.request(accountId, PT.RECONCILE_REQ, {});
  return (rec['position'] as Raw[] | undefined) ?? [];
}

/**
 * Sets (a price) or removes (null) one leg. cTrader replaces both on every amendment,
 * so whatever isn't being changed is sent back as it was.
 */
export async function amendProtection(
  session: CtSession, accountId: number | string, position: Raw,
  change: { leg: Leg; price: number | null; trailing?: boolean },
) {
  const next: Record<Leg, unknown> = { stopLoss: position['stopLoss'], takeProfit: position['takeProfit'] };
  next[change.leg] = change.price ?? undefined;
  const trailing = change.leg === 'stopLoss' && change.trailing !== undefined
    ? change.trailing : Boolean(position['trailingStopLoss']);
  await session.request(accountId, PT.AMEND_POSITION_SLTP_REQ, {
    positionId: Number(position['positionId']),
    ...(next.stopLoss !== undefined ? {
      stopLoss: Number(next.stopLoss),
      trailingStopLoss: trailing,
      ...(position['guaranteedStopLoss'] ? { guaranteedStopLoss: true } : {}),
    } : {}),
    ...(next.takeProfit !== undefined ? { takeProfit: Number(next.takeProfit) } : {}),
    ...(position['stopLossTriggerMethod'] ? { stopLossTriggerMethod: position['stopLossTriggerMethod'] } : {}),
  });
}
