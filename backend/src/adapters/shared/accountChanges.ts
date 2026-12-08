/**
 * Turns two readings of an account into the events the app's broker sockets send, for
 * brokers whose feed only says that something changed.
 */
export interface AccountSnapshot<O, P> {
  orders: Map<string, O>;
  positions: Map<string, P>;
  balance: number;
}

export interface AccountChangeOptions<O, P> {
  /** How the broker said an order ended; ids it never mentioned count as cancelled unless filled. */
  ended: Map<string, { status: number; order?: O }>;
  fillPrices: Map<string, number>;
  filled: number;
  cancelled: number;
  positionChanged: (before: P, after: P) => boolean;
  /** The account as the app shows it, sent when the balance moved (and first of all). */
  account: unknown;
}

export interface AccountEvent {
  event: 'GatewayUserOrder' | 'GatewayUserPosition' | 'GatewayUserAccount';
  data: unknown;
  action: 1 | 2;
}

export function accountChanges<O extends object, P extends object>(
  prev: AccountSnapshot<O, P> | null,
  next: AccountSnapshot<O, P>,
  options: AccountChangeOptions<O, P>,
): AccountEvent[] {
  const events: AccountEvent[] = [];
  const order = (data: unknown, action: 1 | 2) => events.push({ event: 'GatewayUserOrder', data, action });
  const position = (data: unknown, action: 1 | 2) => events.push({ event: 'GatewayUserPosition', data, action });
  const account = () => events.push({ event: 'GatewayUserAccount', data: options.account, action: 1 });

  if (!prev) account();

  // Orders first: when an entry fills, its stop and target must already be known
  if (prev) {
    for (const [id, now] of next.orders) {
      if (JSON.stringify(prev.orders.get(id)) !== JSON.stringify(now)) order(now, 1);
    }
  }
  const gone = new Map<string, O>();
  for (const [id, before] of prev?.orders ?? []) if (!next.orders.has(id)) gone.set(id, before);
  // Placed and finished between two readings
  for (const [id, end] of options.ended) {
    if (end.order && !next.orders.has(id) && !gone.has(id)) gone.set(id, end.order);
  }
  for (const [id, before] of gone) {
    const status = options.ended.get(id)?.status ?? (options.fillPrices.has(id) ? options.filled : options.cancelled);
    order({ ...before, status, filledPrice: options.fillPrices.get(id) }, 2);
  }

  if (!prev) return events;
  for (const [id, now] of next.positions) {
    const before = prev.positions.get(id);
    if (!before || options.positionChanged(before, now)) position(now, 1);
  }
  for (const [id, before] of prev.positions) {
    if (!next.positions.has(id)) position({ ...before, size: 0 }, 2);
  }
  if (prev.balance !== next.balance) account();
  return events;
}
