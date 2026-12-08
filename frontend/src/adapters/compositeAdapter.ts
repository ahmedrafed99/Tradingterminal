import type {
  RealtimeAdapter, QuoteHandler, DepthHandler, OrderHandler, PositionHandler,
  AccountHandler, TradeHandler, MarketTickHandler, HubStateHandler,
} from './types';
import { isViewOnlyId } from '../utils/viewOnly';
import { brokerOfContract } from '../constants/brokers';

export interface CompositeParts {
  /** The default broker: owns every instrument nobody else claims. */
  broker: RealtimeAdapter;
  viewOnly: RealtimeAdapter;
  /** Brokers with their own contract ids, by broker id (constants/brokers). */
  own: Record<string, RealtimeAdapter>;
  /** Broker id an account belongs to. */
  brokerOfAccount: (accountId: string) => string | undefined;
  /** The account in use: speed and feed health are reported for its broker. */
  activeAccountId?: () => string | null;
  /** The instrument on screen: its feed is reported while no account is in use. */
  activeContractId?: () => string | null;
}

/**
 * Routes per-instrument and per-account calls to the right gateway and fans event handlers
 * out to all of them. Consumers keep talking to one `realtimeService` and never need to
 * know which is which.
 */
export function createCompositeAdapter({ broker, viewOnly, own, brokerOfAccount, activeAccountId, activeContractId }: CompositeParts): RealtimeAdapter {
  /** Adapters that have accounts (everything except view-only). */
  const trading = [broker, ...Object.values(own)];
  const pick = (contractId: string) =>
    isViewOnlyId(contractId) ? viewOnly : own[brokerOfContract(contractId)?.id ?? ''] ?? broker;
  const all = <T>(fn: (a: RealtimeAdapter) => T): void => { [...trading, viewOnly].forEach(fn); };
  const accounts = <T>(fn: (a: RealtimeAdapter) => T): void => { trading.forEach(fn); };
  const ofAccount = (accountId: string) => own[brokerOfAccount(accountId) ?? ''] ?? broker;
  const active = () => {
    const id = activeAccountId?.();
    if (id) return ofAccount(id);
    const contractId = activeContractId?.();
    return contractId ? pick(contractId) : broker;
  };

  return {
    // Connection state is the default broker's: the other sockets open on first use.
    connect: () => broker.connect(),
    disconnect: async () => { await Promise.all(trading.map((a) => a.disconnect())); },
    isConnected: () => broker.isConnected(),

    subscribeQuotes: (id) => pick(id).subscribeQuotes(id),
    unsubscribeQuotes: (id) => pick(id).unsubscribeQuotes(id),
    subscribeDepth: (id) => pick(id).subscribeDepth(id),
    unsubscribeDepth: (id) => pick(id).unsubscribeDepth(id),
    subscribeUserEvents: (id) => ofAccount(id).subscribeUserEvents(id),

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

    ping: () => active().ping(),
    pingUserHub: () => active().pingUserHub(),
    hubStates: () => active().hubStates(),
  };
}
