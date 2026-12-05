/**
 * Pairs closing trades with the entry they closed.
 * Pure — used by the trades table, the stats and the chart's trade marks.
 */

import { brokerOfContract } from '../constants/brokers';
import type { Trade } from '../services/tradeService';
import { OrderSide } from '../types/enums';
import { tradingDurationMs } from './marketHours';
import { roundSize } from './sizing';

const SIZE_EPSILON = 1e-8;

const _nyDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
const _nyHour = new Intl.DateTimeFormat('en-US', { hour: '2-digit', hour12: false, timeZone: 'America/New_York' });

/** CME session day: trades from 6 PM–midnight ET belong to the next calendar day's session. */
function cmeSessionDay(isoStr: string): string {
  const date = new Date(isoStr);
  if (parseInt(_nyHour.format(date), 10) >= 18)
    return _nyDate.format(new Date(date.getTime() + 86_400_000));
  return _nyDate.format(date);
}

function followsCmeSessions(contractId: string): boolean {
  return !brokerOfContract(contractId)?.ignoresCmeSessions;
}

/** How long a position was held. Futures leave out the hours their market is closed. */
export function heldDurationMs(contractId: string, fromIso: string, toIso: string): number {
  if (followsCmeSessions(contractId)) return tradingDurationMs(fromIso, toIso);
  return Math.max(0, new Date(toIso).getTime() - new Date(fromIso).getTime());
}

const timeOf = (t: Trade) => new Date(t.creationTimestamp).getTime();

/** One entry standing for several opening fills: their average price, total size and fees. */
function combineEntries(opens: Trade[], closed: Map<string, number>): Trade {
  if (opens.length === 1) return opens[0];
  let value = 0;
  let qty = 0;
  for (const o of opens) {
    value += o.price * (closed.get(o.id) ?? 0);
    qty += closed.get(o.id) ?? 0;
  }
  return {
    ...opens[0],
    price: value / qty,
    size: roundSize(opens.reduce((s, o) => s + o.size, 0)),
    fees: opens.reduce((s, o) => s + o.fees, 0),
    commissions: opens.reduce((s, o) => s + o.commissions, 0),
  };
}

/** Opening fills an exit closes: one big enough on its own, otherwise the oldest ones added up. */
function claim(exit: Trade, opens: Trade[], remaining: Map<string, number>): { open: Trade; size: number }[] {
  const available = opens.filter(
    (o) => o.side !== exit.side && (remaining.get(o.id) ?? 0) > SIZE_EPSILON && timeOf(o) <= timeOf(exit),
  );
  const whole = available.find((o) => remaining.get(o.id)! >= exit.size - SIZE_EPSILON);
  if (whole) return [{ open: whole, size: exit.size }];

  const claims: { open: Trade; size: number }[] = [];
  let needed = exit.size;
  for (const open of available) {
    const size = Math.min(needed, remaining.get(open.id)!);
    claims.push({ open, size });
    needed -= size;
    if (needed <= SIZE_EPSILON) return claims;
  }
  return []; // the entry isn't fully in the history
}

/**
 * Map of closing-trade ID → its entry. Fills of one opening order, and entries closed
 * together, count as one entry. Futures are matched within a CME session day, so entries
 * from one session never absorb exits from another; other markets carry over.
 */
export function buildEntryMap(trades: Trade[]): Map<string, Trade> {
  const map = new Map<string, Trade>();

  const byMarket = new Map<string, { opens: Trade[]; closes: Trade[] }>();
  for (const t of trades) {
    if (t.voided) continue;
    const key = followsCmeSessions(t.contractId)
      ? `${t.contractId}:${cmeSessionDay(t.creationTimestamp)}`
      : t.contractId;
    if (!byMarket.has(key)) byMarket.set(key, { opens: [], closes: [] });
    const group = byMarket.get(key)!;
    if (t.profitAndLoss === null) group.opens.push(t);
    else group.closes.push(t);
  }

  for (const { opens, closes } of byMarket.values()) {
    opens.sort((a, b) => timeOf(a) - timeOf(b));
    closes.sort((a, b) => timeOf(a) - timeOf(b));

    // Opening fills linked together form one entry
    const parent = new Map<string, string>();
    const root = (id: string): string => {
      const p = parent.get(id);
      return p === undefined ? id : root(p);
    };
    const link = (a: string, b: string) => {
      if (root(a) !== root(b)) parent.set(root(b), root(a));
    };

    const firstOfOrder = new Map<string, string>();
    for (const o of opens) {
      if (!o.orderId) continue;
      const key = `${o.orderId}:${o.side === OrderSide.Buy}`;
      const first = firstOfOrder.get(key);
      if (first) link(first, o.id);
      else firstOfOrder.set(key, o.id);
    }

    const remaining = new Map(opens.map((o) => [o.id, o.size]));
    const closed = new Map<string, number>();
    const matched: { exitId: string; openId: string }[] = [];

    for (const exit of closes) {
      const claims = claim(exit, opens, remaining);
      if (claims.length === 0) continue;
      for (const { open, size } of claims) {
        remaining.set(open.id, remaining.get(open.id)! - size);
        closed.set(open.id, (closed.get(open.id) ?? 0) + size);
        link(claims[0].open.id, open.id);
      }
      matched.push({ exitId: exit.id, openId: claims[0].open.id });
    }

    const members = new Map<string, Trade[]>();
    for (const o of opens) {
      const key = root(o.id);
      if (!members.has(key)) members.set(key, []);
      members.get(key)!.push(o);
    }
    const entries = new Map<string, Trade>();
    for (const { exitId, openId } of matched) {
      const key = root(openId);
      if (!entries.has(key)) entries.set(key, combineEntries(members.get(key)!, closed));
      map.set(exitId, entries.get(key)!);
    }
  }

  return map;
}
