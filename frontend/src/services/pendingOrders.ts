/**
 * Order requests the broker hasn't confirmed yet. orderService records them here;
 * the chart draws their lines as pending. Not persisted.
 */
import { create } from 'zustand';
import { realtimeService, type RealtimeOrder } from './realtimeService';
import { useStore } from '../store/useStore';
import { OrderType, OrderSide } from '../types/enums';

/** Requests confirmed faster than this never look pending. */
const SHOW_AFTER_MS = 300;
/** How long an accepted new order may take to show up before its pending line is dropped. */
const ARRIVAL_TIMEOUT_MS = 5_000;

export interface PendingChange {
  /** Requests in flight for this order. */
  count: number;
  /** True once the wait is long enough to be worth showing. */
  visible: boolean;
}

export interface PendingPlacement {
  key: string;
  accountId: string;
  contractId: string;
  type: OrderType;
  side: OrderSide;
  size: number;
  price: number;
  visible: boolean;
}

interface PendingState {
  changes: Record<string, PendingChange>;
  placements: PendingPlacement[];
}

export const usePendingOrders = create<PendingState>(() => ({ changes: {}, placements: [] }));

function setChange(orderId: string, update: (c: PendingChange | undefined) => PendingChange | null): void {
  usePendingOrders.setState((s) => {
    const changes = { ...s.changes };
    const next = update(changes[orderId]);
    if (next) changes[orderId] = next;
    else delete changes[orderId];
    return { changes };
  });
}

/** Runs a change to an existing order (modify, cancel), marking it pending until it settles. */
export async function trackOrderChange<T>(orderId: string, request: () => Promise<T>): Promise<T> {
  setChange(orderId, (c) => ({ count: (c?.count ?? 0) + 1, visible: c?.visible ?? false }));
  const timer = setTimeout(() => setChange(orderId, (c) => (c ? { ...c, visible: true } : null)), SHOW_AFTER_MS);
  try {
    return await request();
  } finally {
    clearTimeout(timer);
    setChange(orderId, (c) => (c && c.count > 1 ? { ...c, count: c.count - 1 } : null));
  }
}

let _placementSeq = 0;

function dropPlacement(key: string): void {
  usePendingOrders.setState((s) => ({ placements: s.placements.filter((p) => p.key !== key) }));
}

/** Resolves the placement once the order is known to the app (open, filled or cancelled). */
function awaitArrival(key: string, orderId: string): void {
  const arrived = () => useStore.getState().openOrders.some((o) => o.id === orderId);
  if (arrived()) { dropPlacement(key); return; }
  const done = () => {
    clearTimeout(timer);
    unsubscribe();
    realtimeService.offOrder(onOrder);
    dropPlacement(key);
  };
  const onOrder = (order: RealtimeOrder) => { if (String(order.id) === orderId) done(); };
  const unsubscribe = useStore.subscribe(() => { if (arrived()) done(); });
  const timer = setTimeout(done, ARRIVAL_TIMEOUT_MS);
  realtimeService.onOrder(onOrder);
}

/** Runs a new order request; resting orders get a pending line until they arrive. */
export async function trackPlacement<T extends { orderId: string }>(
  params: { accountId: string; contractId: string; type: OrderType; side: OrderSide; size: number; limitPrice?: number; stopPrice?: number },
  request: () => Promise<T>,
): Promise<T> {
  const price = params.type === OrderType.Limit ? params.limitPrice
    : params.type === OrderType.Stop ? params.stopPrice
    : undefined;
  if (price == null) return request();

  const key = `placing:${++_placementSeq}`;
  const { accountId, contractId, type, side, size } = params;
  usePendingOrders.setState((s) => ({
    placements: [...s.placements, { key, accountId, contractId, type, side, size, price, visible: false }],
  }));
  const timer = setTimeout(() => usePendingOrders.setState((s) => ({
    placements: s.placements.map((p) => (p.key === key ? { ...p, visible: true } : p)),
  })), SHOW_AFTER_MS);

  try {
    const result = await request();
    awaitArrival(key, result.orderId);
    return result;
  } catch (err) {
    dropPlacement(key);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
