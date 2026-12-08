import type {
  RealtimeAdapter, Quote, QuoteHandler, DepthHandler, OrderHandler, PositionHandler,
  AccountHandler, TradeHandler, MarketTickHandler, HubStateHandler,
} from '../types';
import { parseViewOnlyId, type ViewOnlyMarket } from '../../utils/viewOnly';
import { WsFeed, type FeedTrade } from './WsFeed';
import { FEED_SPECS } from './feedSpecs';

type Handlers<T> = Set<T>;
type HubState = 'connected' | 'reconnecting' | 'disconnected';

/**
 * Live prices for view-only instruments, straight from each exchange's public
 * websocket. There is no account, order, position or trade stream — this adapter
 * only ever produces quotes and market ticks.
 */
export class PublicRealtimeAdapter implements RealtimeAdapter {
  private feeds = new Map<string, WsFeed>();
  private unsubs = new Map<string, () => void>();
  private subCounts = new Map<string, number>();
  private quoteH: Handlers<QuoteHandler> = new Set();
  private tickH: Handlers<MarketTickHandler> = new Set();
  private marketReconH: Handlers<() => void> = new Set();
  private marketHubH: Handlers<HubStateHandler> = new Set();
  /** Running session stats per instrument, used to fill the Quote fields a trade stream doesn't carry. */
  private stats = new Map<string, { open: number; high: number; low: number; volume: number }>();
  private wasReconnecting = new Set<string>();

  // ── Connection: nothing to connect up front — sockets open on first subscribe ──
  async connect(): Promise<void> {}
  async disconnect(): Promise<void> {
    this.unsubs.forEach((u) => u());
    this.unsubs.clear();
    this.subCounts.clear();
  }
  isConnected(): boolean { return true; }

  // ── Market subscriptions ──
  /** Ref-counted: the chart and the watchlist panel can both watch the same instrument. */
  subscribeQuotes(contractId: string): void {
    const count = this.subCounts.get(contractId) ?? 0;
    this.subCounts.set(contractId, count + 1);
    if (this.unsubs.has(contractId)) return;
    const ref = parseViewOnlyId(contractId);
    if (!ref) return;
    const feed = this.feedFor(ref.exchange, ref.market);
    if (!feed) return;
    this.unsubs.set(contractId, feed.subscribe(ref.symbol, (t) => this.handleFeedTrade(contractId, t)));
  }

  unsubscribeQuotes(contractId: string): void {
    const count = (this.subCounts.get(contractId) ?? 1) - 1;
    if (count > 0) { this.subCounts.set(contractId, count); return; }
    this.subCounts.delete(contractId);
    this.unsubs.get(contractId)?.();
    this.unsubs.delete(contractId);
    this.stats.delete(contractId);
  }

  // Order-book depth isn't streamed for view-only instruments yet.
  subscribeDepth(_contractId: string): void {}
  unsubscribeDepth(_contractId: string): void {}
  subscribeUserEvents(_accountId: string): void {}

  private feedFor(exchange: string, market: ViewOnlyMarket): WsFeed | null {
    const key = `${exchange}:${market}`;
    const existing = this.feeds.get(key);
    if (existing) return existing;
    const spec = FEED_SPECS[exchange];
    if (!spec) return null;
    const feed = new WsFeed(spec, market);
    feed.onState((state) => this.onFeedState(key, state));
    this.feeds.set(key, feed);
    return feed;
  }

  private onFeedState(feedKey: string, state: HubState): void {
    this.marketHubH.forEach((h) => h(state));
    if (state === 'reconnecting') {
      this.wasReconnecting.add(feedKey);
    } else if (state === 'connected' && this.wasReconnecting.delete(feedKey)) {
      // Candles formed while the socket was down are missing — make charts reload history.
      this.marketReconH.forEach((h) => h());
    }
  }

  private handleFeedTrade(contractId: string, t: FeedTrade): void {
    if (!isFinite(t.price) || t.price <= 0) return;

    let s = this.stats.get(contractId);
    if (!s) {
      s = { open: t.price, high: t.price, low: t.price, volume: 0 };
      this.stats.set(contractId, s);
    }
    if (t.price > s.high) s.high = t.price;
    if (t.price < s.low) s.low = t.price;
    s.volume += t.size;

    const iso = new Date(t.timestampMs).toISOString();
    const quote: Quote = {
      symbol: contractId,
      symbolName: contractId,
      lastPrice: t.price,
      // A trade stream has no book — bid/ask follow the last price.
      bestBid: t.price,
      bestAsk: t.price,
      change: t.price - s.open,
      changePercent: s.open ? ((t.price - s.open) / s.open) * 100 : 0,
      open: s.open,
      high: s.high,
      low: s.low,
      volume: s.volume,
      lastUpdated: iso,
      timestamp: iso,
    };
    this.quoteH.forEach((h) => h(contractId, quote));
    this.tickH.forEach((h) => h(contractId, [{ price: t.price, size: t.size, timestampMs: t.timestampMs }]));
  }

  // ── Event registration ──
  onQuote(h: QuoteHandler): void { this.quoteH.add(h); }
  offQuote(h: QuoteHandler): void { this.quoteH.delete(h); }
  onMarketTick(h: MarketTickHandler): void { this.tickH.add(h); }
  offMarketTick(h: MarketTickHandler): void { this.tickH.delete(h); }
  onMarketReconnect(h: () => void): void { this.marketReconH.add(h); }
  offMarketReconnect(h: () => void): void { this.marketReconH.delete(h); }
  onMarketHubState(h: HubStateHandler): void { this.marketHubH.add(h); }
  offMarketHubState(h: HubStateHandler): void { this.marketHubH.delete(h); }

  // No account-side streams exist for view-only instruments.
  onDepth(_h: DepthHandler): void {}
  offDepth(_h: DepthHandler): void {}
  onOrder(_h: OrderHandler): void {}
  offOrder(_h: OrderHandler): void {}
  onPosition(_h: PositionHandler): void {}
  offPosition(_h: PositionHandler): void {}
  onAccount(_h: AccountHandler): void {}
  offAccount(_h: AccountHandler): void {}
  onTrade(_h: TradeHandler): void {}
  offTrade(_h: TradeHandler): void {}
  onUserReconnect(_h: () => void): void {}
  offUserReconnect(_h: () => void): void {}
  onUserHubState(_h: HubStateHandler): void {}
  offUserHubState(_h: HubStateHandler): void {}

  hubStates() { return { market: 'disconnected' as const, user: 'disconnected' as const }; }
  async ping(): Promise<number> { return -1; }
  async pingUserHub(): Promise<number> { return -1; }
}
