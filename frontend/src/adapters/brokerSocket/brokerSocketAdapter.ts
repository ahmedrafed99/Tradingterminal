import { reportConnectionDown, type DownReport } from '../../utils/connectionDownReports';
import type {
  RealtimeAdapter, Quote, RealtimeOrder, RealtimePosition, RealtimeAccount, RealtimeTrade, MarketTick,
  QuoteHandler, DepthHandler, OrderHandler, PositionHandler, AccountHandler, TradeHandler,
  MarketTickHandler, HubStateHandler, HubState, HubStates,
} from '../types';

const BACKOFF_START_MS = 1_000;
const BACKOFF_MAX_MS = 15_000;
const PING_TIMEOUT_MS = 5_000;

export interface BrokerSocketOptions {
  /** Server path of this broker's socket, e.g. /ws/ct. */
  path: string;
  /** For brokers with no trade feed: every quote also counts as one tick. */
  ticksFromQuotes?: boolean;
  /** For brokers with several connections: each account's events come over its own socket. */
  socketPerAccount?: boolean;
}

/**
 * Live prices and account events for a broker served through its own backend socket.
 * The socket opens on first use. Subscriptions are ref-counted and re-sent after a reconnect.
 */
export class BrokerSocketAdapter implements RealtimeAdapter {
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private backoff = BACKOFF_START_MS;
  private closedByUs = false;
  private wasReconnecting = false;
  private subCounts = new Map<string, number>();
  private userAccounts = new Set<string>();
  private accountSockets = new Map<string, BrokerSocketAdapter>();
  private pings = new Map<string, () => void>();
  private pingCount = 0;
  /** What the server last said about its link to the broker. */
  private reported: Partial<HubStates> = {};

  private quoteH = new Set<QuoteHandler>();
  private tickH = new Set<MarketTickHandler>();
  private orderH = new Set<OrderHandler>();
  private positionH = new Set<PositionHandler>();
  private accountH = new Set<AccountHandler>();
  private tradeH = new Set<TradeHandler>();
  private marketReconH = new Set<() => void>();
  private userReconH = new Set<() => void>();
  private marketHubH = new Set<HubStateHandler>();
  private userHubH = new Set<HubStateHandler>();

  private options: BrokerSocketOptions;

  constructor(options: BrokerSocketOptions) {
    this.options = options;
  }

  async connect(): Promise<void> {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    this.closedByUs = false;
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${location.host}${this.options.path}`);
    this.ws = ws;
    ws.onopen = () => {
      this.backoff = BACKOFF_START_MS;
      this.reported = {};
      for (const id of this.subCounts.keys()) this.send({ action: 'subscribeQuotes', contractId: id });
      for (const id of this.userAccounts) this.send({ action: 'subscribeUser', accountId: id });
      if (this.wasReconnecting) {
        this.wasReconnecting = false;
        this.marketReconH.forEach((h) => h());
        this.userReconH.forEach((h) => h());
      }
    };
    ws.onmessage = (e) => { try { this.dispatch(JSON.parse(e.data as string)); } catch { /* ignore malformed */ } };
    ws.onclose = () => {
      if (this.ws !== ws) return; // already replaced or closed by us
      this.ws = null;
      if (this.closedByUs) return;
      this.wasReconnecting = true;
      this.emitState('reconnecting');
      this.reconnectTimer = setTimeout(() => { this.connect().catch(() => {}); }, this.backoff);
      this.backoff = Math.min(this.backoff * 2, BACKOFF_MAX_MS);
    };
    ws.onerror = () => { /* onclose handles the retry */ };
  }

  async disconnect(): Promise<void> {
    this.accountSockets.forEach((s) => { s.disconnect().catch(() => {}); });
    this.closedByUs = true;
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    const open = this.ws;
    this.ws = null;
    open?.close();
    if (open) this.emitState('disconnected');
  }

  /** Reopens the socket if anything is still waiting on it (the broker was connected again). */
  resume(): void {
    this.accountSockets.forEach((s) => s.resume());
    if (this.subCounts.size > 0 || this.userAccounts.size > 0) this.connect().catch(() => {});
  }

  isConnected(): boolean { return this.ws?.readyState === WebSocket.OPEN; }

  private send(msg: Record<string, unknown>): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private emitState(state: HubState): void {
    this.marketHubH.forEach((h) => h(state));
    this.userHubH.forEach((h) => h(state));
  }

  private dispatch(msg: { event: string; contractId?: string; data?: unknown; action?: number; state?: HubState; hub?: string; id?: string }): void {
    const action = msg.action ?? 0;
    switch (msg.event) {
      case 'GatewayQuote': {
        const q = msg.data as Quote;
        this.quoteH.forEach((h) => h(msg.contractId!, q));
        if (this.options.ticksFromQuotes) {
          this.tickH.forEach((h) => h(msg.contractId!, [{ price: q.lastPrice, size: 1, timestampMs: Date.now() }]));
        }
        break;
      }
      case 'GatewayTrade':
        this.tickH.forEach((h) => h(msg.contractId!, msg.data as MarketTick[]));
        break;
      case 'GatewayUserOrder':
        this.orderH.forEach((h) => h(msg.data as RealtimeOrder, action));
        break;
      case 'GatewayUserPosition':
        this.positionH.forEach((h) => h(msg.data as RealtimePosition, action));
        break;
      case 'GatewayUserAccount':
        this.accountH.forEach((h) => h(msg.data as RealtimeAccount, action));
        break;
      case 'GatewayUserTrade':
        this.tradeH.forEach((h) => h(msg.data as RealtimeTrade, action));
        break;
      case 'hubState':
        if (!msg.state) break;
        this.reported[msg.hub === 'user' ? 'user' : 'market'] = msg.state;
        (msg.hub === 'user' ? this.userHubH : this.marketHubH).forEach((h) => h(msg.state!));
        break;
      case 'accountDown':
      case 'accountUp':
        reportConnectionDown({ ...(msg as DownReport), up: msg.event === 'accountUp' });
        break;
      case 'pong':
        this.pings.get(msg.id ?? '')?.();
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
    if (this.options.socketPerAccount) { this.accountSocket(accountId).subscribeUserEvents(accountId); return; }
    this.userAccounts.add(accountId);
    this.connect().catch(() => {});
    this.send({ action: 'subscribeUser', accountId });
  }
  /** Forgets the accounts being followed (the broker was disconnected). */
  clearUserEvents(): void {
    this.releaseAccounts([...this.accountSockets.keys()]);
    this.userAccounts.clear();
  }

  /** Stops following these accounts (their connection was disconnected). */
  releaseAccounts(accountIds: string[]): void {
    for (const id of accountIds) {
      const socket = this.accountSockets.get(id);
      if (socket) {
        socket.userHubH = new Set(); // letting one account go is not the broker going offline
        socket.disconnect().catch(() => {});
      }
      this.accountSockets.delete(id);
      this.userAccounts.delete(id);
    }
  }

  private accountSocket(accountId: string): BrokerSocketAdapter {
    let socket = this.accountSockets.get(accountId);
    if (!socket) {
      socket = new BrokerSocketAdapter({ path: `${this.options.path}?account=${encodeURIComponent(accountId)}` });
      // Account events reach whoever listens here; prices stay on this adapter's own socket
      socket.orderH = this.orderH;
      socket.positionH = this.positionH;
      socket.accountH = this.accountH;
      socket.tradeH = this.tradeH;
      socket.userReconH = this.userReconH;
      socket.userHubH = this.userHubH;
      this.accountSockets.set(accountId, socket);
    }
    return socket;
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
  onAccount(h: AccountHandler): void { this.accountH.add(h); }
  offAccount(h: AccountHandler): void { this.accountH.delete(h); }
  onTrade(h: TradeHandler): void { this.tradeH.add(h); }
  offTrade(h: TradeHandler): void { this.tradeH.delete(h); }
  onMarketReconnect(h: () => void): void { this.marketReconH.add(h); }
  offMarketReconnect(h: () => void): void { this.marketReconH.delete(h); }
  onUserReconnect(h: () => void): void { this.userReconH.add(h); }
  offUserReconnect(h: () => void): void { this.userReconH.delete(h); }
  onMarketHubState(h: HubStateHandler): void { this.marketHubH.add(h); }
  offMarketHubState(h: HubStateHandler): void { this.marketHubH.delete(h); }
  onUserHubState(h: HubStateHandler): void { this.userHubH.add(h); }
  offUserHubState(h: HubStateHandler): void { this.userHubH.delete(h); }

  // No depth feed.
  onDepth(_h: DepthHandler): void {}
  offDepth(_h: DepthHandler): void {}

  /** Round trip to the server in ms, over whichever of this broker's sockets is open; -1 when none is. */
  async ping(): Promise<number> {
    if (!this.isConnected()) {
      const open = [...this.accountSockets.values()].find((s) => s.isConnected());
      return open ? open.ping() : -1;
    }
    return new Promise((resolve) => {
      const id = String(++this.pingCount);
      const start = performance.now();
      const done = (ms: number) => {
        clearTimeout(timeout);
        this.pings.delete(id);
        resolve(ms);
      };
      const timeout = setTimeout(() => done(-1), PING_TIMEOUT_MS);
      this.pings.set(id, () => done(Math.round(performance.now() - start)));
      this.send({ action: 'ping', id });
    });
  }
  pingUserHub(): Promise<number> { return this.ping(); }

  private stateOf(hub: keyof HubStates): HubState {
    if (this.isConnected()) return this.reported[hub] ?? 'connected';
    return this.wasReconnecting ? 'reconnecting' : 'disconnected';
  }

  hubStates(): HubStates {
    const accounts = [...this.accountSockets.values()];
    // Account events may come over their own sockets; prices may not have been asked for yet
    const user = accounts.length ? accounts[0].stateOf('user') : this.stateOf('user');
    const market = this.ws || this.wasReconnecting ? this.stateOf('market') : user;
    return { market, user };
  }
}
