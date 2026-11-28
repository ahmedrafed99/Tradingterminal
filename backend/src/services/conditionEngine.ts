import type { Response } from 'express';
import { getAdapterForAccount, isConnected } from '../adapters/registry';
import * as store from './conditionStore';
import type { Condition } from '../types/condition';
import { OrderType, OrderSide } from '../types/enums';
import type { PlaceOrderParams } from '../adapters/types';
import * as barAggregator from './barAggregator';
import { isCloseConditionMet } from './triggerConditions';

/** Open SSE streams and the user each belongs to — events go only to the condition's owner. */
const sseClients = new Map<Response, number>();

export function addSSEClient(res: Response, userId: number): void {
  sseClients.set(res, userId);
  const cleanup = () => sseClients.delete(res);
  res.on('close', cleanup);
  res.on('error', cleanup);
}

function broadcast(event: string, data: Condition | null): void {
  if (!data) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const [client, userId] of sseClients) {
    if (userId === data.userId) client.write(payload);
  }
}

/**
 * Evaluate one user's armed conditions against a completed bar.
 * Called when a bar closes (from that user's tick feed or from REST polling).
 *
 * @param userId     - Owner whose conditions are evaluated
 * @param contractId - The contract the bar belongs to
 * @param timeframe  - e.g. "1m", "5m", "15m"
 * @param close      - The bar's close price
 */
export async function evaluateBar(
  userId: number,
  contractId: string,
  timeframe: string,
  close: number,
  barCloseTime?: string,
): Promise<void> {
  const armed = store.getArmed().filter(
    (c) => c.userId === userId && c.contractId === contractId && c.timeframe === timeframe,
  );

  if (armed.length === 0) return;

  // Measure delay from candle close to evaluation
  const delaySec = barCloseTime
    ? ((Date.now() - new Date(barCloseTime).getTime()) / 1000).toFixed(1)
    : '?';

  for (const condition of armed) {
    const met = isCloseConditionMet(condition.conditionType, condition.triggerPrice, close);

    if (!met) {
      console.log(`[conditionEngine] ${condition.conditionType} trigger=${condition.triggerPrice} close=${close} → not met (delay: ${delaySec}s)`);
      continue;
    }

    console.log(`[conditionEngine] TRIGGERED ${condition.id}: ${condition.conditionType} trigger=${condition.triggerPrice} close=${close} (delay: ${delaySec}s after bar close)`);

    try {
      const triggeredOrderId = await executeCondition(condition);
      const updated = store.setStatus(condition.id, 'triggered', {
        triggeredAt: new Date().toISOString(),
        ...(triggeredOrderId != null ? { triggeredOrderId } : {}),
      });
      broadcast('triggered', updated);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      console.error(`[conditionEngine] Failed to execute condition ${condition.id}:`, msg);
      const updated = store.setStatus(condition.id, 'failed', { errorMessage: msg });
      broadcast('failed', updated);
    }
  }
}

async function executeCondition(condition: Condition): Promise<string | undefined> {
  const userId = condition.userId;
  if (userId == null || !isConnected(userId)) throw new Error('Not connected to exchange');

  // Only ever the owner's own connection
  const adapter = getAdapterForAccount(userId, condition.accountId);

  const orderParams: PlaceOrderParams = {
    accountId: condition.accountId,
    contractId: condition.contractId,
    type: condition.orderType === 'market' ? OrderType.Market : OrderType.Limit,
    side: condition.orderSide === 'buy' ? OrderSide.Buy : OrderSide.Sell,
    size: condition.orderSize,
  };

  if (condition.orderType === 'limit' && condition.orderPrice != null) {
    orderParams.limitPrice = condition.orderPrice;
  }

  // Attach gateway-native bracket if enabled with a single TP (or SL only)
  // Exchange expects signed ticks: SL negative when long, TP negative when short
  if (condition.bracket?.enabled) {
    const isBuy = condition.orderSide === 'buy';
    if (condition.bracket.sl) {
      orderParams.stopLossBracket = {
        ticks: pointsToTicks(condition.bracket.sl.points, condition.contractTickSize) * (isBuy ? -1 : 1),
        type: OrderType.Stop,
      };
    }
    if (condition.bracket.tp && condition.bracket.tp.length === 1) {
      orderParams.takeProfitBrackets = [{
        ticks: pointsToTicks(condition.bracket.tp[0].points, condition.contractTickSize) * (isBuy ? 1 : -1),
        type: OrderType.Limit,
      }];
    }
  }

  const result = await adapter.orders.place(orderParams) as { success?: boolean; errorMessage?: string; orderId?: string | number };

  if (result && result.success === false) {
    throw new Error(result.errorMessage || 'Gateway returned success=false');
  }

  return result?.orderId != null ? String(result.orderId) : undefined;
}

function pointsToTicks(points: number, tickSize: number): number {
  return Math.round(points / tickSize);
}

export function checkExpired(): void {
  store.claimLegacy(); // picks up pre-accounts conditions once the owner admin has signed up
  const now = Date.now();
  for (const c of store.getArmed()) {
    if (c.expiresAt && new Date(c.expiresAt).getTime() <= now) {
      const updated = store.setStatus(c.id, 'expired');
      broadcast('expired', updated);
    }
  }
}

let expiryInterval: ReturnType<typeof setInterval> | null = null;

export function start(): void {
  // Check expiry every 60 seconds
  expiryInterval = setInterval(checkExpired, 60_000);
  console.log('[conditionEngine] Engine started (expiry check every 60s)');

  // Start the bar aggregator (polls bars for users without a live tick feed)
  barAggregator.start().catch((err) => {
    console.error('[conditionEngine] Failed to start bar aggregator:', err);
  });
}

export function stop(): void {
  barAggregator.stop();
  if (expiryInterval) {
    clearInterval(expiryInterval);
    expiryInterval = null;
  }
  store.flushSync();
  console.log('[conditionEngine] Engine stopped');
}
