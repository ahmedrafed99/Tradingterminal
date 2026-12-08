import WebSocket, { WebSocketServer } from 'ws';
import type * as http from 'http';
import type { Duplex } from 'stream';
import type { NativeWsRealtime } from '../types';
import { acceptBrowser } from '../shared/browserSocket';
import { accountDown, accountUp, downTracker, dropWhenSilent, HANDSHAKE_TIMEOUT_MS } from '../shared/privateStream';
import type { HlClient, HlState } from './client';
import { readAccount } from './accounts';
import { openOrders, STATUS, normalizeOrder, type AppOrder, type HlOpenOrder } from './orders';
import { openPositions, positionChanged, type AppPosition } from './positions';
import { mapFill, type HlFill } from './trades';
import { coinOf, isPerpCoin, type HlIds } from './ids';
import type { DeferredTargets } from './deferredTargets';

/** Waits before reading again after a failed read. */
const REFRESH_RETRY_MS = [2_000, 5_000, 15_000];
const REFRESH_DEBOUNCE_MS = 200;
const BACKOFF_START_MS = 2_000;
const BACKOFF_MAX_MS = 60_000;
/** The trades feed opens with recent history; older prints than this are not live. */
const TRADE_MAX_AGE_MS = 5_000;

const MARKET_FEEDS = ['bbo', 'trades', 'activeAssetCtx'];
const ACCOUNT_FEEDS = ['orderUpdates', 'userFills'];

interface QuoteState { bid: number; ask: number; last: number; open: number; volume: number }
interface OrderUpdate { order: HlOpenOrder; status: string }
interface Snapshot { orders: Map<string, AppOrder>; positions: Map<string, AppPosition>; balance: number }

export interface HlRealtime extends NativeWsRealtime {
  dispose(): void;
}

/**
 * Browser-facing WebSocket for one connected Hyperliquid user. Translates the exchange
 * feeds into the same JSON the app's other broker sockets use:
 *   { event: 'GatewayQuote' | 'GatewayTrade', contractId, data }
 *   { event: 'GatewayUserOrder' | 'GatewayUserPosition' | 'GatewayUserAccount' | 'GatewayUserTrade', data, action }
 *   { event: 'hubState', hub, state }
 */
export function createRealtime(client: HlClient, state: HlState, ids: HlIds, held: DeferredTargets, wsPath: string): HlRealtime {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const clients = new Set<WebSocket>();
  /** Sockets that follow the account: one that only watches prices gets no account events. */
  const accountClients = new Set<WebSocket>();
  /** coin → browser sockets watching it (one upstream subscription per coin). */
  const watchers = new Map<string, Set<WebSocket>>();
  const quotes = new Map<string, QuoteState>();
  /** App order id → how the exchange says it ended, until a refresh reports it. */
  const ended = new Map<string, { status: number; order: AppOrder }>();
  const fillPrices = new Map<string, number>();
  let accountWatched = false;
  let snapshot: Snapshot | null = null;
  let upstream: WebSocket | null = null;
  let backoff = BACKOFF_START_MS;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let stopPing: (() => void) | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let refreshing: Promise<void> | null = null;
  let refreshAgain = false;
  let retries = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const send = (ws: WebSocket, payload: unknown) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload)); };
  const broadcast = (payload: unknown) => { for (const ws of clients) send(ws, payload); };
  const toAccount = (payload: unknown) => { for (const ws of accountClients) send(ws, payload); };
  const toWatchers = (coin: string, payload: unknown) => { for (const ws of watchers.get(coin) ?? []) send(ws, payload); };
  const hubState = (hubStateValue: string) => {
    for (const hub of ['market', 'user']) broadcast({ event: 'hubState', hub, state: hubStateValue });
  };

  const exchange = () => (state.isTestnet ? 'hyperliquid-testnet' : 'hyperliquid');
  const down = downTracker(
    (reason) => toAccount(accountDown(exchange(), reason, { accountId: client.getAccountId() })),
    () => toAccount(accountUp(exchange(), { accountId: client.getAccountId() })),
  );

  function sendUpstream(method: string, subscription?: Record<string, unknown>): void {
    if (upstream?.readyState === WebSocket.OPEN) upstream.send(JSON.stringify({ method, ...(subscription ? { subscription } : {}) }));
  }

  const watchCoin = (method: 'subscribe' | 'unsubscribe', coin: string) => {
    for (const type of MARKET_FEEDS) sendUpstream(method, { type, coin });
  };
  const watchAccount = () => {
    for (const type of ACCOUNT_FEEDS) sendUpstream('subscribe', { type, user: client.getWalletAddress() });
  };

  // ── Account refresh: read the account and report what changed ──
  async function readSnapshot(): Promise<Snapshot> {
    const [orders, positions, account] = await Promise.all([
      openOrders(client, ids, held), openPositions(client, ids), readAccount(client, state),
    ]);
    return {
      orders: new Map(orders.map((o) => [o.id, o])),
      positions: new Map(positions.map((p) => [p.contractId, p])),
      balance: account.balance,
    };
  }

  async function reportChanges(): Promise<void> {
    const next = await readSnapshot();
    const prev = snapshot;
    snapshot = next;
    const account = await readAccount(client, state);
    if (!prev) {
      toAccount({ event: 'GatewayUserAccount', data: account, action: 1 });
    }

    const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);

    // Orders first: when an entry fills, its stop and target must already be known
    if (prev) {
      for (const [id, order] of next.orders) {
        if (differs(prev.orders.get(id), order)) toAccount({ event: 'GatewayUserOrder', data: order, action: 1 });
      }
    }
    const gone = new Map<string, AppOrder>();
    for (const [id, order] of prev?.orders ?? []) if (!next.orders.has(id)) gone.set(id, order);
    for (const [id, end] of ended) if (!next.orders.has(id) && !gone.has(id)) gone.set(id, end.order);
    for (const [id, order] of gone) {
      const status = ended.get(id)?.status ?? (fillPrices.has(id) ? STATUS.filled : STATUS.cancelled);
      toAccount({ event: 'GatewayUserOrder', data: { ...order, status, filledPrice: fillPrices.get(id) }, action: 2 });
    }
    ended.clear();

    if (!prev) return;
    for (const [id, position] of next.positions) {
      const before = prev.positions.get(id);
      if (!before || positionChanged(before, position)) {
        toAccount({ event: 'GatewayUserPosition', data: position, action: 1 });
      }
    }
    for (const [id, position] of prev.positions) {
      if (!next.positions.has(id)) toAccount({ event: 'GatewayUserPosition', data: { ...position, size: 0 }, action: 2 });
    }
    if (prev.balance !== next.balance) toAccount({ event: 'GatewayUserAccount', data: account, action: 1 });
  }

  /** Runs one refresh at a time; a request arriving meanwhile runs one more afterwards. */
  function refresh(): void {
    if (!accountWatched) return;
    if (refreshing) { refreshAgain = true; return; }
    refreshing = reportChanges()
      .then(() => { retries = 0; })
      .catch((err) => {
        console.warn('[HL WS] account refresh failed:', err instanceof Error ? err.message : err);
        // Nothing reads on a timer, so a change just reported by the stream is tried again
        const delay = REFRESH_RETRY_MS[retries++];
        if (delay) retryTimer = setTimeout(refresh, delay);
      })
      .finally(() => {
        refreshing = null;
        if (refreshAgain) { refreshAgain = false; refresh(); }
      });
  }

  function refreshSoon(): void {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(refresh, REFRESH_DEBOUNCE_MS);
  }

  // ── Upstream messages ──
  function emitQuote(coin: string): void {
    const q = quotes.get(coin)!;
    const last = q.last || (q.bid && q.ask ? (q.bid + q.ask) / 2 : 0);
    if (!last) return;
    const now = new Date().toISOString();
    const contractId = ids.contract(coin);
    toWatchers(coin, {
      event: 'GatewayQuote',
      contractId,
      data: {
        symbol: contractId, symbolName: coin,
        lastPrice: last, bestBid: q.bid || last, bestAsk: q.ask || last,
        change: q.open ? last - q.open : 0, changePercent: q.open ? ((last - q.open) / q.open) * 100 : 0,
        open: q.open, high: last, low: last, volume: q.volume, lastUpdated: now, timestamp: now,
      },
    });
  }

  function quoteOf(coin: string): QuoteState {
    let q = quotes.get(coin);
    if (!q) quotes.set(coin, q = { bid: 0, ask: 0, last: 0, open: 0, volume: 0 });
    return q;
  }

  function onUpstream(channel: string, data: unknown): void {
    if (channel === 'bbo') {
      const { coin, bbo } = data as { coin: string; bbo: ({ px: string } | null)[] };
      const q = quoteOf(coin);
      if (bbo[0]) q.bid = parseFloat(bbo[0].px);
      if (bbo[1]) q.ask = parseFloat(bbo[1].px);
      emitQuote(coin);
    } else if (channel === 'activeAssetCtx') {
      const { coin, ctx } = data as { coin: string; ctx: { prevDayPx: string; dayBaseVlm?: string } };
      const q = quoteOf(coin);
      q.open = parseFloat(ctx.prevDayPx);
      q.volume = parseFloat(ctx.dayBaseVlm ?? '0');
      emitQuote(coin);
    } else if (channel === 'trades') {
      const live = (data as { coin: string; px: string; sz: string; time: number }[])
        .filter((t) => Date.now() - t.time < TRADE_MAX_AGE_MS);
      if (live.length === 0) return;
      const { coin, px } = live[live.length - 1];
      toWatchers(coin, {
        event: 'GatewayTrade',
        contractId: ids.contract(coin),
        data: live.map((t) => ({ price: parseFloat(t.px), size: parseFloat(t.sz), timestampMs: t.time })),
      });
      quoteOf(coin).last = parseFloat(px);
      emitQuote(coin);
    } else if (channel === 'orderUpdates') {
      for (const { order, status } of data as OrderUpdate[]) {
        if (!isPerpCoin(order.coin) || status === 'open' || status === 'triggered') continue;
        const mapped = normalizeOrder({ ...order, orderType: order.orderType ?? 'Limit' }, client.getAccountId(), ids);
        const known = snapshot?.orders.get(mapped.id);
        ended.set(mapped.id, { status: status === 'filled' ? STATUS.filled : STATUS.cancelled, order: known ?? mapped });
      }
      refreshSoon();
    } else if (channel === 'userFills') {
      const { isSnapshot, fills } = data as { isSnapshot?: boolean; fills: HlFill[] };
      if (isSnapshot) return;
      for (const fill of fills.filter((f) => isPerpCoin(f.coin))) {
        const trade = mapFill(fill, client.getAccountId(), ids);
        fillPrices.set(trade.orderId, trade.price);
        toAccount({ event: 'GatewayUserTrade', data: trade, action: 1 });
      }
      refreshSoon();
    }
  }

  // ── Upstream connection ──
  function connectUpstream(): void {
    if (upstream && (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING)) return;
    const socket = new WebSocket(state.apiUrl.replace(/^http/, 'ws') + '/ws', { handshakeTimeout: HANDSHAKE_TIMEOUT_MS });
    upstream = socket;

    socket.on('open', () => {
      backoff = BACKOFF_START_MS;
      for (const coin of watchers.keys()) watchCoin('subscribe', coin);
      if (accountWatched) { watchAccount(); refresh(); }
      hubState('connected');
      down.up();
      stopPing = dropWhenSilent(socket, () => sendUpstream('ping'));
    });

    socket.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { channel: string; data: unknown };
        onUpstream(msg.channel, msg.data);
      } catch (err) {
        console.warn('[HL WS] event error:', err instanceof Error ? err.message : err);
      }
    });

    socket.on('close', () => {
      stopPing?.();
      stopPing = null;
      upstream = null;
      if (clients.size === 0) return;
      hubState('reconnecting');
      if (accountWatched) down.lost('Hyperliquid could not be reached');
      reconnectTimer = setTimeout(connectUpstream, backoff);
      backoff = Math.min(backoff * 2, BACKOFF_MAX_MS);
    });

    socket.on('error', (err) => console.error('[HL WS] upstream error:', err.message));
  }

  function stop(): void {
    for (const timer of [reconnectTimer, debounceTimer, retryTimer]) if (timer) clearTimeout(timer);
    reconnectTimer = debounceTimer = retryTimer = null;
    stopPing?.();
    stopPing = null;
    retries = 0;
    down.reset();
    upstream?.removeAllListeners();
    upstream?.on('error', () => {});
    upstream?.close();
    upstream = null;
    accountWatched = false;
    snapshot = null;
    watchers.clear();
    quotes.clear();
    ended.clear();
    fillPrices.clear();
    backoff = BACKOFF_START_MS;
  }

  // ── Browser messages ──
  function handle(ws: WebSocket, msg: { action?: string; contractId?: string }): void {
    if (msg.action === 'subscribeQuotes' && msg.contractId) {
      const coin = coinOf(msg.contractId);
      const set = watchers.get(coin) ?? new Set<WebSocket>();
      const first = set.size === 0;
      set.add(ws);
      watchers.set(coin, set);
      if (first) watchCoin('subscribe', coin);
      else emitQuote(coin);
    } else if (msg.action === 'unsubscribeQuotes' && msg.contractId) {
      unwatch(ws, coinOf(msg.contractId));
    } else if (msg.action === 'subscribeUser') {
      accountClients.add(ws);
      if (accountWatched) return;
      accountWatched = true;
      watchAccount();
      refresh();
    }
  }

  function unwatch(ws: WebSocket, coin: string): void {
    const set = watchers.get(coin);
    if (!set?.delete(ws) || set.size > 0) return;
    watchers.delete(coin);
    quotes.delete(coin);
    watchCoin('unsubscribe', coin);
  }

  return {
    kind: 'ws' as const,
    wsPath,

    handleUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer) {
      acceptBrowser(wss, req, socket, head, (ws) => {
        clients.add(ws);
        connectUpstream();
        if (upstream?.readyState === WebSocket.OPEN) hubState('connected');

        ws.on('message', (data) => {
          try { handle(ws, JSON.parse(data.toString())); }
          catch (err) { send(ws, { event: 'error', message: err instanceof Error ? err.message : String(err) }); }
        });
        ws.on('close', () => {
          clients.delete(ws);
          accountClients.delete(ws);
          for (const coin of [...watchers.keys()]) unwatch(ws, coin);
          if (clients.size === 0) stop();
        });
        ws.on('error', () => clients.delete(ws));
      });
    },

    dispose() {
      for (const ws of clients) ws.close();
      clients.clear();
      accountClients.clear();
      stop();
    },
  };
}
