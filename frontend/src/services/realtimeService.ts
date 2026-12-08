// ── Re-export canonical types (backward compat for consumers) ─────────────
export type {
  Quote,
  DepthEntry,
  RealtimeOrder,
  RealtimePosition,
  RealtimeAccount,
  RealtimeTrade,
  QuoteHandler,
  DepthHandler,
  OrderHandler,
  PositionHandler,
  AccountHandler,
  TradeHandler,
  MarketTick,
  MarketTickHandler,
  RealtimeAdapter,
} from '../adapters/types';

// Backward-compat alias
import type { Quote } from '../adapters/types';
export type GatewayQuote = Quote;

// ── Initialize default adapter ────────────────────────────────────────────
import type {
  QuoteHandler as QH, DepthHandler as DH, OrderHandler as OH,
  PositionHandler as PH, AccountHandler as AH, TradeHandler as TH,
  MarketTickHandler as MTH, HubStateHandler as HSH,
} from '../adapters/types';
import { setRealtimeAdapter, getRealtimeAdapter } from '../adapters/registry';
import { createProjectXRealtimeAdapter } from '../adapters/projectx';
import { BrokerSocketAdapter } from '../adapters/brokerSocket/brokerSocketAdapter';
import { BROKERS, CTRADER_ID, brokerIdOf } from '../constants/brokers';
import { useStore } from '../store/useStore';
import { selectActiveContract } from '../store/chartSelectors';
import { PublicRealtimeAdapter } from '../adapters/public/publicRealtimeAdapter';
import { createCompositeAdapter } from '../adapters/compositeAdapter';

// Brokers served through their own backend socket
const brokerSockets: Record<string, BrokerSocketAdapter> = {
  [CTRADER_ID]: new BrokerSocketAdapter({ path: '/ws/ct', ticksFromQuotes: true }),
  ...Object.fromEntries(
    BROKERS.filter((b) => b.socketPath)
      .map((b) => [b.id, new BrokerSocketAdapter({ path: b.socketPath!, socketPerAccount: b.multipleConnections })]),
  ),
};

// Topstep (ProjectX) by default, the other brokers for their own ids, public feeds for view-only.
setRealtimeAdapter(createCompositeAdapter({
  broker: createProjectXRealtimeAdapter(),
  viewOnly: new PublicRealtimeAdapter(),
  own: brokerSockets,
  brokerOfAccount: (accountId) => {
    const account = useStore.getState().accounts.find((a) => a.id === accountId);
    return account && brokerIdOf(account);
  },
  activeAccountId: () => useStore.getState().activeAccountId,
  activeContractId: () => {
    const contract = selectActiveContract(useStore.getState());
    return contract ? String(contract.id) : null;
  },
}));

/**
 * Closes what a disconnected connection was using, so it doesn't keep retrying. With other
 * connections to the same broker still on, only its own accounts are dropped.
 */
export function releaseBrokerFeed(connectionId: string, brokerId: string): void {
  const socket = brokerSockets[brokerId];
  if (!socket) return;
  const { accounts, connections } = useStore.getState();
  socket.releaseAccounts(accounts.filter((a) => a.connectionId === connectionId).map((a) => a.id));
  if (connections.some((c) => c.id !== connectionId && c.status === 'connected' && brokerIdOf(c) === brokerId)) return;
  socket.clearUserEvents();
  socket.disconnect().catch(() => {});
}

/** Reopens a broker's socket after it is connected again, or to keep viewing its prices. */
export function resumeBrokerFeed(brokerId: string): void {
  brokerSockets[brokerId]?.resume();
}

// ── Delegating facade ─────────────────────────────────────────────────────
// Consumers continue to import `realtimeService` — it proxies every call
// to whichever RealtimeAdapter is currently registered.

function adapter() { return getRealtimeAdapter(); }

export const realtimeService = {
  connect:             ()           => adapter().connect(),
  disconnect:          ()           => adapter().disconnect(),
  isConnected:         ()           => adapter().isConnected(),
  subscribeQuotes:     (id: string) => adapter().subscribeQuotes(id),
  unsubscribeQuotes:   (id: string) => adapter().unsubscribeQuotes(id),
  subscribeDepth:      (id: string) => adapter().subscribeDepth(id),
  unsubscribeDepth:    (id: string) => adapter().unsubscribeDepth(id),
  subscribeUserEvents: (id: string) => adapter().subscribeUserEvents(id),
  onQuote:             (h: QH)      => adapter().onQuote(h),
  offQuote:            (h: QH)      => adapter().offQuote(h),
  onDepth:             (h: DH)      => adapter().onDepth(h),
  offDepth:            (h: DH)      => adapter().offDepth(h),
  onOrder:             (h: OH)      => adapter().onOrder(h),
  offOrder:            (h: OH)      => adapter().offOrder(h),
  onPosition:          (h: PH)      => adapter().onPosition(h),
  offPosition:         (h: PH)      => adapter().offPosition(h),
  onAccount:           (h: AH)      => adapter().onAccount(h),
  offAccount:          (h: AH)      => adapter().offAccount(h),
  onTrade:             (h: TH)      => adapter().onTrade(h),
  offTrade:            (h: TH)      => adapter().offTrade(h),
  onMarketTick:        (h: MTH)     => adapter().onMarketTick(h),
  offMarketTick:       (h: MTH)     => adapter().offMarketTick(h),
  onUserReconnect:     (h: () => void) => adapter().onUserReconnect(h),
  offUserReconnect:    (h: () => void) => adapter().offUserReconnect(h),
  onMarketReconnect:   (h: () => void) => adapter().onMarketReconnect(h),
  offMarketReconnect:  (h: () => void) => adapter().offMarketReconnect(h),
  onMarketHubState:    (h: HSH)        => adapter().onMarketHubState(h),
  offMarketHubState:   (h: HSH)        => adapter().offMarketHubState(h),
  onUserHubState:      (h: HSH)        => adapter().onUserHubState(h),
  offUserHubState:     (h: HSH)        => adapter().offUserHubState(h),
  ping:                ()           => adapter().ping(),
  pingUserHub:         ()           => adapter().pingUserHub(),
  hubStates:           ()           => adapter().hubStates(),
};
