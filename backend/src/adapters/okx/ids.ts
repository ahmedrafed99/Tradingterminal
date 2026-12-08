/**
 * Id formats the app sees. Contracts are `OKX.<instId>` (live) or `OKX.DEMO.<instId>` (demo),
 * so the two never share a price cache. Orders say which of OKX's three kinds they are:
 *   o:<instId>:<ordId>                      a resting order
 *   w:<instId>:<ordId>:<attachId>:<tp|sl>   a stop / target waiting for that order to fill
 *   v:<instId>:<algoId>:<attachId>:<tp|sl>  the same, waiting for a stop entry
 *   a:<instId>:<algoId>:<tp|sl|entry>       a stop, target or stop entry of its own
 */
const PREFIX = 'OKX.';
const DEMO_PREFIX = 'OKX.DEMO.';

export const instIdOf = (contractId: string) => {
  for (const prefix of [DEMO_PREFIX, PREFIX]) {
    if (contractId.startsWith(prefix)) return contractId.slice(prefix.length);
  }
  return contractId;
};

export type Leg = 'tp' | 'sl' | 'entry';

export type OrderRef =
  | { kind: 'order'; instId: string; ordId: string }
  /** `parentId` is an order id, or an algo id when the entry is a stop. */
  | { kind: 'waiting'; instId: string; parentId: string; attachId: string; leg: Leg; stopEntry: boolean }
  | { kind: 'algo'; instId: string; algoId: string; leg: Leg };

export function orderId(ref: OrderRef): string {
  if (ref.kind === 'order') return `o:${ref.instId}:${ref.ordId}`;
  if (ref.kind === 'waiting') return `${ref.stopEntry ? 'v' : 'w'}:${ref.instId}:${ref.parentId}:${ref.attachId}:${ref.leg}`;
  return `a:${ref.instId}:${ref.algoId}:${ref.leg}`;
}

export function parseOrderId(id: string): OrderRef {
  const [kind, instId, first, second, third] = id.split(':');
  if (kind === 'o' && first) return { kind: 'order', instId, ordId: first };
  if ((kind === 'w' || kind === 'v') && third) {
    return { kind: 'waiting', instId, parentId: first, attachId: second, leg: third as Leg, stopEntry: kind === 'v' };
  }
  if (kind === 'a' && second) return { kind: 'algo', instId, algoId: first, leg: second as Leg };
  throw new Error(`OKX: unknown order id "${id}"`);
}

/** The contract ids of one connection. */
export class OkxIds {
  constructor(private state: { isDemo: boolean }) {}

  contract(instId: string): string {
    return `${this.state.isDemo ? DEMO_PREFIX : PREFIX}${instId}`;
  }

  /** True for this network's contract ids. */
  owns(contractId: string): boolean {
    return contractId.startsWith(PREFIX) && contractId === this.contract(instIdOf(contractId));
  }

  /** The instrument behind a contract id; refuses a symbol saved from the other network. */
  instId(contractId: string): string {
    const instId = instIdOf(contractId);
    if (contractId.startsWith(PREFIX) && !this.owns(contractId)) {
      throw new Error(`${instId} on this chart is from OKX ${this.state.isDemo ? 'live' : 'demo'}. Connect it in Settings, or pick the symbol again from symbol search.`);
    }
    return instId;
  }
}
