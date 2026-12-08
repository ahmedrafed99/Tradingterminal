import api from './api';
import { useStore } from '../store/useStore';
import { brokerForContract, brokerIdOf } from '../constants/brokers';
import { retryAsync } from '../utils/retry';
import { OrderType, OrderSide, OrderStatus } from '../types/enums';
import * as copyTracker from './copyTracker';
import { metricCollector } from './monitor/metricCollector';
import { trackOrderChange, trackPlacement } from './pendingOrders';
import type { BracketConfig } from '../types/bracket';
import type { ManagedBracket } from './pendingBracket';

export interface Order {
  id: string;
  contractId: string;
  type: OrderType;
  side: OrderSide;
  size: number;
  limitPrice?: number;
  stopPrice?: number;
  status?: OrderStatus;
  customTag?: string;
}

export interface OrderBracket {
  ticks: number;
  type: number;
  /** Coins only: the tick size `ticks` counts. */
  tickSize?: number;
}

export interface PlaceOrderParams {
  accountId: string;
  contractId: string;
  contractName?: string;
  type: OrderType;
  side: OrderSide;
  size: number;
  limitPrice?: number;
  stopPrice?: number;
  stopLossBracket?: OrderBracket;
  takeProfitBrackets?: (OrderBracket & { size?: number })[];
  /** See services/pendingBracket. */
  managedBracket?: ManagedBracket;
}

export interface PlacedOrder {
  orderId: string;
  /** The server took on the bracket sent with this order. */
  bracketManaged?: boolean;
}

export interface ModifyOrderParams {
  accountId: string;
  orderId: string;
  size?: number;
  limitPrice?: number;
  stopPrice?: number;
  trailPrice?: number;
}

export interface TrailToggleParams {
  accountId: string;
  orderId: string;
  contractId: string;
  side: OrderSide;
  size: number;
  stopPrice: number;
  trailPrice?: number;
  targetType: typeof OrderType.Stop | typeof OrderType.TrailingStop;
}

interface GatewayResponse {
  success: boolean;
  errorMessage?: string;
}

function assertSuccess(data: GatewayResponse) {
  if (!data.success) {
    throw new Error(data.errorMessage || 'Gateway returned success=false');
  }
}

/** With account and chart unlinked, the chart can show a symbol the account can't trade. */
function assertSameBroker(accountId: string, contractId: string) {
  const account = useStore.getState().accounts.find((a) => a.id === accountId);
  if (!account) return;
  const broker = brokerForContract(String(contractId));
  if (brokerIdOf(account) !== broker.id) throw new Error(`Switch to your ${broker.label} account to trade this.`);
}

export const orderService = {
  async placeOrder(params: PlaceOrderParams): Promise<PlacedOrder> {
    assertSameBroker(params.accountId, params.contractId);
    const startTime = performance.now();
    let ok = true;
    try {
      const result = await trackPlacement(params, () => retryAsync(async () => {
        const res = await api.post<GatewayResponse & { orderId: number | string; bracketManaged?: boolean }>('/orders/place', params);
        assertSuccess(res.data);
        const placed: PlacedOrder = { orderId: String(res.data.orderId) };
        if (res.data.bracketManaged) placed.bracketManaged = true;
        return placed;
      }));
      copyTracker.onPlaceOrder(params.accountId, params, result.orderId);
      return result;
    } catch (e) { ok = false; throw e; }
    finally { metricCollector.onApiCall('POST', '/orders/place', performance.now() - startTime, ok); }
  },

  async cancelOrder(accountId: string, orderId: string): Promise<void> {
    const startTime = performance.now();
    let ok = true;
    try {
      await trackOrderChange(orderId, () => retryAsync(async () => {
        const res = await api.post<GatewayResponse>('/orders/cancel', { accountId, orderId });
        assertSuccess(res.data);
      }));
      copyTracker.onCancelOrder(accountId, orderId);
    } catch (e) { ok = false; throw e; }
    finally { metricCollector.onApiCall('POST', '/orders/cancel', performance.now() - startTime, ok); }
  },

  async modifyOrder(params: ModifyOrderParams): Promise<void> {
    const startTime = performance.now();
    let ok = true;
    try {
      await trackOrderChange(params.orderId, () => retryAsync(async () => {
        const res = await api.patch<GatewayResponse>('/orders/modify', params);
        assertSuccess(res.data);
      }));
      copyTracker.onModifyOrder(params.accountId, params.orderId, params);
    } catch (e) { ok = false; throw e; }
    finally { metricCollector.onApiCall('PATCH', '/orders/modify', performance.now() - startTime, ok); }
  },

  async trailToggle(params: TrailToggleParams): Promise<{ orderId: string }> {
    const startTime = performance.now();
    let ok = true;
    try {
      // No retryAsync — place-first ordering means a timeout retry could land two new orders.
      const res = await trackOrderChange(params.orderId, () =>
        api.post<GatewayResponse & { orderId: number | string }>('/orders/trail-toggle', params));
      assertSuccess(res.data);
      return { orderId: String(res.data.orderId) };
    } catch (e) { ok = false; throw e; }
    finally { metricCollector.onApiCall('POST', '/orders/trail-toggle', performance.now() - startTime, ok); }
  },

  /** Tells the server a leg moved before its entry filled. Too late once it has. */
  async updateBracketPlan(accountId: string, orderId: string, config: BracketConfig): Promise<void> {
    await api.put('/orders/bracket-plan', { accountId, orderId, config });
  },

  async searchOpenOrders(accountId: string): Promise<Order[]> {
    const startTime = performance.now();
    let ok = true;
    try {
      const res = await retryAsync(() =>
        api.get<GatewayResponse & { orders: Order[] }>(`/orders/open?accountId=${accountId}`),
      );
      assertSuccess(res.data);
      return (res.data.orders ?? []).map((o) => ({ ...o, id: String(o.id) }));
    } catch (e) { ok = false; throw e; }
    finally { metricCollector.onApiCall('GET', '/orders/open', performance.now() - startTime, ok); }
  },
};
