import type {
  RealtimeAdapter, Quote, RealtimeOrder, RealtimePosition, QuoteHandler, DepthHandler, OrderHandler,
  PositionHandler, AccountHandler, TradeHandler, MarketTickHandler, HubStateHandler,
} from '../types';

type HubState = 'connected' | 'reconnecting' | 'disconnected';
const BACKOFF_START_MS = 1_000;
const BACKOFF_MAX_MS = 15_000;

/**
 * Live prices and account events for cTrader accounts (any broker, live or demo),
 * through the backend's /ws/ct socket. Subscriptions are ref-counted and re-sent
 * after a reconnect.
 */
export class CTraderRealtimeAdapter implements RealtimeAdapter {
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private backoff = BACKOFF_START_MS;
  private closedByUs = false;
  private wasReconnecting = false;
  private subCounts = new Map<string, number>();
  private userAccounts = new Set<string>();

  private quoteH = new Set<QuoteHandler>();
  private tickH = new Set<MarketTickHandler>();
  private orderH = new Set<OrderHandler>();
  private positionH = new Set<PositionHandler>();
  private marketReconH = new Set<() => void>();
  private marketHubH = new Set<HubStateHandler>();
  private userHubH = new Set<HubStateHandler>();

  async connect(): Promise<void> {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    this.closedByUs = false;
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${location.host}/ws/ct`);
    this.ws = ws;
    ws.onopen = () => {
      this.backoff = BACKOFF_START_MS;
      for (const id of this.subCounts.keys()) this.send({ action: 'subscribeQuotes', contractId: id });
      for (const id of this.userAccounts) this.send({ action: 'subscribeUser', accountId: id });
      if (this.wasReconnecting) { this.wasReconnecting = false; this.marketReconH.forEach((h) => h()); }
    };
    ws.onmessage = (e) => { try { this.dispatch(JSON.parse(e.data as string)); } catch { /* ignore malformed */ } };
    ws.onclose = () => {
      this.ws = null;
      if (this.closedByUs) { this.emitState('disconnected'); return; }
      this.wasReconnecting = true;
      this.emitState('reconnecting');
      this.reconnectTimer = setTimeout(() => { this.connect().catch(() => {}); }, this.backoff);
      this.backoff = Math.min(this.backoff * 2, BACKOFF_MAX_MS);
    };
    ws.onerror = () => { /* onclose handles the retry */ };
  }

  async disconnect(): Promise<void> {
    this.closedByUs = true;
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    this.ws?.close();
    this.ws = null;
  }

  isConnected(): boolean { return this.ws?.readyState === WebSocket.OPEN; }

  private send(msg: Record<string, unknown>): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private emitState(state: HubState): void {
    this.marketHubH.forEach((h) => h(state));
    this.userHubH.forEach((h) => h(state));
  }

  private dispatch(msg: { event: string; contractId?: string; data?: unknown; action?: number; state?: HubState; hub?: string }): void {
    switch (msg.event) {
      case 'GatewayQuote': {
        const q = msg.data as Quote;
        this.quoteH.forEach((h) => h(msg.contractId!, q));
        this.tickH.forEach((h) => h(msg.contractId!, [{ price: q.lastPrice, size: 1, timestampMs: Date.now() }]));
        break;
      }
      case 'GatewayUserOrder':
        this.orderH.forEach((h) => h(msg.data as RealtimeOrder, msg.action ?? 0));
        break;
      case 'GatewayUserPosition':
        this.positionH.forEach((h) => h(msg.data as RealtimePosition, msg.action ?? 0));
        break;
      case 'hubState':
        if (msg.state) (msg.hub === 'user' ? this.userHubH : this.marketHubH).forEach((h) => h(msg.state!));
        break;
    }
  }

  // ── Market subscriptions (ref-counted: chart and watchlist can share a symbol) ──
  subscribeQuotes(contractId: string): void {
    const n = this.subCounts.get(contractId) ?? 0;
    this.subCounts.set(contractId, n + 1);
    if (n === 0) {
      this.connect().catch(() => {});
      this.send({ action: 'subscribeQuotes', contractId });
    }
  }
  unsubscribeQuotes(contractId: string): void {
    const n = (this.subCounts.get(contractId) ?? 1) - 1;
    if (n > 0) { this.subCounts.set(contractId, n); return; }
    this.subCounts.delete(contractId);
    this.send({ action: 'unsubscribeQuotes', contractId });
  }
  subscribeDepth(_id: string): void {}
  unsubscribeDepth(_id: string): void {}
  subscribeUserEvents(accountId: string): void {
    this.userAccounts.add(accountId);
    this.connect().catch(() => {});
    this.send({ action: 'subscribeUser', accountId });
  }

  // ── Handlers ──
  onQuote(h: QuoteHandler): void { this.quoteH.add(h); }
  offQuote(h: QuoteHandler): void { this.quoteH.delete(h); }
  onMarketTick(h: MarketTickHandler): void { this.tickH.add(h); }
  offMarketTick(h: MarketTickHandler): void { this.tickH.delete(h); }
  onOrder(h: OrderHandler): void { this.orderH.add(h); }
  offOrder(h: OrderHandler): void { this.orderH.delete(h); }
  onPosition(h: PositionHandler): void { this.positionH.add(h); }
  offPosition(h: PositionHandler): void { this.positionH.delete(h); }
  onMarketReconnect(h: () => void): void { this.marketReconH.add(h); }
  offMarketReconnect(h: () => void): void { this.marketReconH.delete(h); }
  onMarketHubState(h: HubStateHandler): void { this.marketHubH.add(h); }
  offMarketHubState(h: HubStateHandler): void { this.marketHubH.delete(h); }
  onUserHubState(h: HubStateHandler): void { this.userHubH.add(h); }
  offUserHubState(h: HubStateHandler): void { this.userHubH.delete(h); }
  onUserReconnect(h: () => void): void { this.marketReconH.add(h); }
  offUserReconnect(h: () => void): void { this.marketReconH.delete(h); }

  // No depth, account-balance or trade streams from cTrader yet.
  onDepth(_h: DepthHandler): void {}
  offDepth(_h: DepthHandler): void {}
  onAccount(_h: AccountHandler): void {}
  offAccount(_h: AccountHandler): void {}
  onTrade(_h: TradeHandler): void {}
  offTrade(_h: TradeHandler): void {}

  async ping(): Promise<number> { return -1; }
  async pingUserHub(): Promise<number> { return -1; }
}
