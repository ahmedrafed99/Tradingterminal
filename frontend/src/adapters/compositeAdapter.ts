import type {
  RealtimeAdapter, QuoteHandler, DepthHandler, OrderHandler, PositionHandler,
  AccountHandler, TradeHandler, MarketTickHandler, HubStateHandler,
} from './types';
import { isViewOnlyId } from '../utils/viewOnly';
import { isCTraderId } from '../utils/ctrader';

/**
 * Routes per-instrument calls to the right gateway and fans event handlers out
 * to all of them: the Topstep adapter owns futures, the cTrader adapter owns CFDs
 * on any cTrader broker, the view-only adapter owns public-exchange prices.
 * Consumers keep talking to one `realtimeService` and never need to know which is which.
 */
export function createCompositeAdapter(
  broker: RealtimeAdapter,
  viewOnly: RealtimeAdapter,
  ctrader: RealtimeAdapter,
): RealtimeAdapter {
  const pick = (contractId: string) =>
    isViewOnlyId(contractId) ? viewOnly : isCTraderId(contractId) ? ctrader : broker;
  const all = <T>(fn: (a: RealtimeAdapter) => T): void => { fn(broker); fn(viewOnly); fn(ctrader); };
  /** Adapters that have accounts (everything except view-only). */
  const accounts = <T>(fn: (a: RealtimeAdapter) => T): void => { fn(broker); fn(ctrader); };

  return {
    // Connection state is the broker's: view-only and cTrader sockets open on first use.
    connect: () => broker.connect(),
    disconnect: async () => { await Promise.all([broker.disconnect(), ctrader.disconnect()]); },
    isConnected: () => broker.isConnected(),

    subscribeQuotes: (id) => pick(id).subscribeQuotes(id),
    unsubscribeQuotes: (id) => pick(id).unsubscribeQuotes(id),
    subscribeDepth: (id) => pick(id).subscribeDepth(id),
    unsubscribeDepth: (id) => pick(id).unsubscribeDepth(id),
    subscribeUserEvents: (id) => accounts((a) => a.subscribeUserEvents(id)),

    onQuote: (h: QuoteHandler) => all((a) => a.onQuote(h)),
    offQuote: (h: QuoteHandler) => all((a) => a.offQuote(h)),
    onDepth: (h: DepthHandler) => all((a) => a.onDepth(h)),
    offDepth: (h: DepthHandler) => all((a) => a.offDepth(h)),
    onMarketTick: (h: MarketTickHandler) => all((a) => a.onMarketTick(h)),
    offMarketTick: (h: MarketTickHandler) => all((a) => a.offMarketTick(h)),
    onMarketReconnect: (h: () => void) => all((a) => a.onMarketReconnect(h)),
    offMarketReconnect: (h: () => void) => all((a) => a.offMarketReconnect(h)),

    // Account-side streams exist on the brokers only.
    onOrder: (h: OrderHandler) => accounts((a) => a.onOrder(h)),
    offOrder: (h: OrderHandler) => accounts((a) => a.offOrder(h)),
    onPosition: (h: PositionHandler) => accounts((a) => a.onPosition(h)),
    offPosition: (h: PositionHandler) => accounts((a) => a.offPosition(h)),
    onAccount: (h: AccountHandler) => accounts((a) => a.onAccount(h)),
    offAccount: (h: AccountHandler) => accounts((a) => a.offAccount(h)),
    onTrade: (h: TradeHandler) => accounts((a) => a.onTrade(h)),
    offTrade: (h: TradeHandler) => accounts((a) => a.offTrade(h)),
    onUserReconnect: (h: () => void) => accounts((a) => a.onUserReconnect(h)),
    offUserReconnect: (h: () => void) => accounts((a) => a.offUserReconnect(h)),

    onMarketHubState: (h: HubStateHandler) => all((a) => a.onMarketHubState(h)),
    offMarketHubState: (h: HubStateHandler) => all((a) => a.offMarketHubState(h)),
    onUserHubState: (h: HubStateHandler) => accounts((a) => a.onUserHubState(h)),
    offUserHubState: (h: HubStateHandler) => accounts((a) => a.offUserHubState(h)),

    ping: () => broker.ping(),
    pingUserHub: () => broker.pingUserHub(),
  };
}
