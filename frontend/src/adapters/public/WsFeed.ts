import type { ViewOnlyMarket } from '../../utils/viewOnly';

/** One executed trade from an exchange's public trade stream. */
export interface FeedTrade {
  price: number;
  size: number;
  timestampMs: number;
}

export interface ParsedTrade {
  /** Same key that was used to subscribe (see FeedSpec.subscribeKey). */
  key: string;
  trade: FeedTrade;
}

/** Everything that differs between exchanges' public trade websockets. */
export interface FeedSpec {
  url(market: ViewOnlyMarket): string;
  /** Key identifying an instrument in this exchange's messages. Defaults to the native symbol. */
  subscribeKey?(nativeSymbol: string): string;
  subscribeMessage(key: string, market: ViewOnlyMarket): unknown;
  unsubscribeMessage?(key: string, market: ViewOnlyMarket): unknown;
  /** Turn one raw frame into trades. Return [] for acks, heartbeats and anything else. */
  parse(raw: string): ParsedTrade[];
  heartbeat?: { intervalMs: number; message: () => unknown };
}

type TradeHandler = (trade: FeedTrade) => void;
type StateListener = (state: 'connected' | 'reconnecting' | 'disconnected') => void;

const BACKOFF_START_MS = 1_000;
const BACKOFF_MAX_MS = 15_000;
/** How long a socket with no subscriptions stays open before it is closed. */
const IDLE_CLOSE_MS = 3_000;

/**
 * One reconnecting websocket per (exchange, market), shared by every chart that
 * watches an instrument on it. Subscriptions are reference-counted and are
 * re-sent automatically after a reconnect.
 */
export class WsFeed {
  private ws: WebSocket | null = null;
  private subs = new Map<string, Set<TradeHandler>>();
  private stateListeners = new Set<StateListener>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private backoff = BACKOFF_START_MS;
  private closedByUs = false;
  private readonly spec: FeedSpec;
  private readonly market: ViewOnlyMarket;

  constructor(spec: FeedSpec, market: ViewOnlyMarket) {
    this.spec = spec;
    this.market = market;
  }

  subscribe(nativeSymbol: string, handler: TradeHandler): () => void {
    const key = this.spec.subscribeKey?.(nativeSymbol) ?? nativeSymbol;
    this.cancelIdleClose();
    let handlers = this.subs.get(key);
    if (!handlers) {
      handlers = new Set();
      this.subs.set(key, handlers);
      this.send(this.spec.subscribeMessage(key, this.market));
    }
    handlers.add(handler);
    this.ensureOpen();

    return () => {
      const set = this.subs.get(key);
      if (!set) return;
      set.delete(handler);
      if (set.size === 0) {
        this.subs.delete(key);
        if (this.spec.unsubscribeMessage) this.send(this.spec.unsubscribeMessage(key, this.market));
        if (this.subs.size === 0) this.scheduleIdleClose();
      }
    };
  }

  /**
   * Close the socket only after it has had no subscriptions for IDLE_CLOSE_MS.
   * Switching a chart's symbol or layout unsubscribes and resubscribes within
   * the same moment; closing right away would tear down a socket that is often
   * still connecting ("closed before the connection is established") and open a new one.
   */
  private scheduleIdleClose(): void {
    this.cancelIdleClose();
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.subs.size === 0) this.close();
    }, IDLE_CLOSE_MS);
  }

  private cancelIdleClose(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  onState(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    return () => { this.stateListeners.delete(listener); };
  }

  isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  private emitState(state: 'connected' | 'reconnecting' | 'disconnected'): void {
    this.stateListeners.forEach((l) => l(state));
  }

  private send(msg: unknown): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return; // queued implicitly: onopen re-sends all subs
    this.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }

  private ensureOpen(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    if (this.reconnectTimer) return;
    this.open();
  }

  private open(): void {
    this.closedByUs = false;
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.spec.url(this.market));
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    // Every handler ignores a socket that is no longer current. Without this, a
    // socket closed by us (last unsubscribe) whose close event lands after a quick
    // re-subscribe opened a new one would look like a dropped connection: it would
    // null out the new socket, schedule a reconnect and make every chart reload.
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.backoff = BACKOFF_START_MS;
      for (const key of this.subs.keys()) this.send(this.spec.subscribeMessage(key, this.market));
      const hb = this.spec.heartbeat;
      if (hb) {
        this.heartbeatTimer = setInterval(() => this.send(hb.message()), hb.intervalMs);
      }
      this.emitState('connected');
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      if (typeof ev.data !== 'string') return;
      let parsed: ParsedTrade[];
      try {
        parsed = this.spec.parse(ev.data);
      } catch {
        return; // malformed frame — never let one bad message kill the feed
      }
      for (const { key, trade } of parsed) {
        const handlers = this.subs.get(key);
        if (!handlers) continue;
        handlers.forEach((h) => h(trade));
      }
    };

    ws.onclose = () => {
      if (this.ws !== ws) return; // stale socket — close() already reported it
      this.stopHeartbeat();
      this.ws = null;
      if (this.closedByUs || this.subs.size === 0) {
        this.emitState('disconnected');
        return;
      }
      this.emitState('reconnecting');
      this.scheduleReconnect();
    };

    ws.onerror = () => { /* onclose follows and handles the retry */ };
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.subs.size > 0) this.open();
    }, this.backoff);
    this.backoff = Math.min(this.backoff * 2, BACKOFF_MAX_MS);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  private close(): void {
    this.closedByUs = true;
    this.cancelIdleClose();
    this.stopHeartbeat();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const wasOpen = this.ws !== null;
    this.ws?.close();
    this.ws = null; // its onclose now sees a stale socket and does nothing
    if (wasOpen) this.emitState('disconnected');
  }
}
