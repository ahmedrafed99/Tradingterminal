import type {
  RealtimeAdapter, QuoteHandler, DepthHandler, OrderHandler, PositionHandler,
  AccountHandler, TradeHandler, MarketTickHandler, HubStateHandler,
} from './types';
import { isViewOnlyId } from '../utils/viewOnly';

/**
 * Routes per-instrument calls to the right gateway and fans event handlers out
 * to both: the broker adapter (Topstep) owns everything with an account, the
 * view-only adapter owns public-exchange prices. Consumers keep talking to one
 * `realtimeService` and never need to know which is which.
 */
export function createCompositeAdapter(broker: RealtimeAdapter, viewOnly: RealtimeAdapter): RealtimeAdapter {
  const pick = (contractId: string) => (isViewOnlyId(contractId) ? viewOnly : broker);
  const both = <T>(fn: (a: RealtimeAdapter) => T): void => { fn(broker); fn(viewOnly); };

  return {
    // Connection state is the broker's: view-only feeds need no connect step.
    connect: () => broker.connect(),
    disconnect: async () => { await broker.disconnect(); },
    isConnected: () => broker.isConnected(),

    subscribeQuotes: (id) => pick(id).subscribeQuotes(id),
    unsubscribeQuotes: (id) => pick(id).unsubscribeQuotes(id),
    subscribeDepth: (id) => pick(id).subscribeDepth(id),
    unsubscribeDepth: (id) => pick(id).unsubscribeDepth(id),
    subscribeUserEvents: (id) => broker.subscribeUserEvents(id),

    onQuote: (h: QuoteHandler) => both((a) => a.onQuote(h)),
    offQuote: (h: QuoteHandler) => both((a) => a.offQuote(h)),
    onDepth: (h: DepthHandler) => both((a) => a.onDepth(h)),
    offDepth: (h: DepthHandler) => both((a) => a.offDepth(h)),
    onMarketTick: (h: MarketTickHandler) => both((a) => a.onMarketTick(h)),
    offMarketTick: (h: MarketTickHandler) => both((a) => a.offMarketTick(h)),
    onMarketReconnect: (h: () => void) => both((a) => a.onMarketReconnect(h)),
    offMarketReconnect: (h: () => void) => both((a) => a.offMarketReconnect(h)),

    // Account-side streams only exist on the broker.
    onOrder: (h: OrderHandler) => broker.onOrder(h),
    offOrder: (h: OrderHandler) => broker.offOrder(h),
    onPosition: (h: PositionHandler) => broker.onPosition(h),
    offPosition: (h: PositionHandler) => broker.offPosition(h),
    onAccount: (h: AccountHandler) => broker.onAccount(h),
    offAccount: (h: AccountHandler) => broker.offAccount(h),
    onTrade: (h: TradeHandler) => broker.onTrade(h),
    offTrade: (h: TradeHandler) => broker.offTrade(h),
    onUserReconnect: (h: () => void) => broker.onUserReconnect(h),
    offUserReconnect: (h: () => void) => broker.offUserReconnect(h),

    onMarketHubState: (h: HubStateHandler) => both((a) => a.onMarketHubState(h)),
    offMarketHubState: (h: HubStateHandler) => both((a) => a.offMarketHubState(h)),
    onUserHubState: (h: HubStateHandler) => broker.onUserHubState(h),
    offUserHubState: (h: HubStateHandler) => broker.offUserHubState(h),

    ping: () => broker.ping(),
    pingUserHub: () => broker.pingUserHub(),
  };
}
