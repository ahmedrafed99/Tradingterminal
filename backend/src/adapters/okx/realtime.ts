import WebSocket, { WebSocketServer } from 'ws';
import type * as http from 'http';
import type { Duplex } from 'stream';
import type { NativeWsRealtime } from '../types';
import { acceptBrowser } from '../shared/browserSocket';
import { accountChanges, type AccountSnapshot } from '../shared/accountChanges';
import { accountDown, accountUp } from '../shared/privateStream';
import type { OkxClient, OkxState } from './client';
import { instIdOf, orderId, type OkxIds } from './ids';
import { toCoins, type OkxInstruments } from './instruments';
import { wsUrl, type OkxNetwork } from './networks';
import { createSocket, type OkxChannel } from './socket';
import { readAccount } from './accounts';
import { openOrders, STATUS, type AppOrder } from './orders';
import { openPositions, positionChanged, type AppPosition } from './positions';
import { mapFill, type OkxFill } from './trades';

/** Waits before reading again after a failed read. */
const REFRESH_RETRY_MS = [2_000, 5_000, 15_000];
const REFRESH_DEBOUNCE_MS = 200;
const MARKET_CHANNELS = ['tickers', 'trades'];
/** The trades feed can open with older prints than this; they are not live. */
const TRADE_MAX_AGE_MS = 5_000;

interface Ticker { instId: string; last: string; bidPx: string; askPx: string; open24h: string; high24h: string; low24h: string; volCcy24h: string; ts: string }
interface Print { instId: string; px: string; sz: string; ts: string }
interface OrderPush extends OkxFill { state: string; algoId?: string }
interface AlgoPush { instId: string; algoId: string; state: string }

export interface OkxRealtime extends NativeWsRealtime {
  dispose(): void;
}

/**
 * Browser-facing WebSocket for one connected OKX user. Translates the exchange feeds into
 * the same JSON the app's other broker sockets use.
 */
export function createRealtime(
  client: OkxClient, state: OkxState, ids: OkxIds, instruments: OkxInstruments, network: OkxNetwork,
): OkxRealtime {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const clients = new Set<WebSocket>();
  /** Sockets that follow the account: one that only watches prices gets no account events. */
  const accountClients = new Set<WebSocket>();
  /** instrument → browser sockets watching it (one upstream subscription each). */
  const watchers = new Map<string, Set<WebSocket>>();
  const quotes = new Map<string, Ticker>();
  const ended = new Map<string, { status: number }>();
  const fillPrices = new Map<string, number>();
  let accountWatched = false;
  let snapshot: AccountSnapshot<AppOrder, AppPosition> | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let refreshing = false;
  let refreshAgain = false;
  let retries = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const send = (ws: WebSocket, payload: unknown) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload)); };
  const toAccount = (payload: unknown) => { for (const ws of accountClients) send(ws, payload); };
  const toWatchers = (instId: string, payload: unknown) => { for (const ws of watchers.get(instId) ?? []) send(ws, payload); };
  const hubState = (hub: 'market' | 'user', value: string) => {
    for (const ws of clients) send(ws, { event: 'hubState', hub, state: value });
  };

  const reportDown = (reason: string) => toAccount(accountDown(network.id, reason, { accountId: client.accountId() }));
  // Both signed-in streams must be back
  const reportUp = () => {
    if (account.isReady() && algos.isReady()) toAccount(accountUp(network.id, { accountId: client.accountId() }));
  };
  /** Without it OKX also repeats these every few seconds, and each repeat would be read again. */
  const ON_CHANGE_ONLY = JSON.stringify({ updateInterval: '0' });

  const marketChannels = (instId: string): OkxChannel[] => MARKET_CHANNELS.map((channel) => ({ channel, instId }));

  const market = createSocket({
    url: () => wsUrl(state.region, state.isDemo, 'public'),
    channels: () => [...watchers.keys()].flatMap(marketChannels),
    onData: onMarket,
    onState: (value) => hubState('market', value),
  });

  const account = createSocket({
    url: () => wsUrl(state.region, state.isDemo, 'private'),
    login: state,
    channels: () => [
      { channel: 'orders', instType: 'SWAP' },
      { channel: 'positions', instType: 'SWAP', extraParams: ON_CHANGE_ONLY },
      { channel: 'account', extraParams: ON_CHANGE_ONLY },
    ],
    onDown: reportDown,
    onUp: reportUp,
    onData: onAccount,
    onState: (value) => { hubState('user', value); if (value === 'connected') refresh(); },
  });

  /** Stops, targets and stop entries have their own feed. */
  const algos = createSocket({
    url: () => wsUrl(state.region, state.isDemo, 'business'),
    login: state,
    channels: () => [{ channel: 'orders-algo', instType: 'SWAP' }],
    onData: onAlgo,
    onDown: reportDown,
    onUp: reportUp,
  });

  // ── Account refresh: read the account and report what changed ──
  async function reportChanges(): Promise<void> {
    const [orders, positions, info] = await Promise.all([
      openOrders(client, ids, instruments), openPositions(client, ids, instruments), readAccount(client, state),
    ]);
    const next = {
      orders: new Map(orders.map((o) => [o.id, o])),
      positions: new Map(positions.map((p) => [p.contractId, p])),
      balance: info.balance,
    };
    const events = accountChanges(snapshot, next, {
      ended, fillPrices, positionChanged, account: info, filled: STATUS.filled, cancelled: STATUS.cancelled,
    });
    snapshot = next;
    ended.clear();
    events.forEach(toAccount);
  }

  /** Runs one refresh at a time; a request arriving meanwhile runs one more afterwards. */
  function refresh(): void {
    if (!accountWatched) return;
    if (refreshing) { refreshAgain = true; return; }
    refreshing = true;
    reportChanges()
      .then(() => { retries = 0; })
      .catch((err) => {
        console.warn('[OKX WS] account refresh failed:', err instanceof Error ? err.message : err);
        // Nothing reads on a timer, so a change just reported by the stream is tried again
        const delay = REFRESH_RETRY_MS[retries++];
        if (delay) retryTimer = setTimeout(refresh, delay);
      })
      .finally(() => {
        refreshing = false;
        if (refreshAgain) { refreshAgain = false; refresh(); }
      });
  }

  function refreshSoon(): void {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(refresh, REFRESH_DEBOUNCE_MS);
  }

  // ── Upstream messages ──
  function emitQuote(instId: string): void {
    const q = quotes.get(instId);
    if (!q) return;
    const last = Number(q.last);
    const open = Number(q.open24h);
    const contractId = ids.contract(instId);
    const time = new Date(Number(q.ts)).toISOString();
    toWatchers(instId, {
      event: 'GatewayQuote',
      contractId,
      data: {
        symbol: contractId, symbolName: instId,
        lastPrice: last, bestBid: Number(q.bidPx) || last, bestAsk: Number(q.askPx) || last,
        change: open ? last - open : 0, changePercent: open ? ((last - open) / open) * 100 : 0,
        open, high: Number(q.high24h), low: Number(q.low24h), volume: Number(q.volCcy24h),
        lastUpdated: time, timestamp: time,
      },
    });
  }

  function onMarket({ channel, instId }: OkxChannel, data: unknown[]): void {
    if (!instId) return;
    if (channel === 'tickers') {
      quotes.set(instId, data[data.length - 1] as Ticker);
      emitQuote(instId);
    } else if (channel === 'trades') {
      const live = (data as Print[]).filter((t) => Date.now() - Number(t.ts) < TRADE_MAX_AGE_MS);
      if (live.length === 0) return;
      instruments.get(instId).then((instrument) => toWatchers(instId, {
        event: 'GatewayTrade',
        contractId: ids.contract(instId),
        data: live.map((t) => ({ price: Number(t.px), size: toCoins(instrument, Number(t.sz)), timestampMs: Number(t.ts) })),
      })).catch(() => {});
    }
  }

  function onAccount({ channel }: OkxChannel, data: unknown[]): void {
    if (channel === 'orders') {
      for (const push of data as OrderPush[]) {
        const id = orderId({ kind: 'order', instId: push.instId, ordId: push.ordId });
        if (push.state === 'filled') ended.set(id, { status: STATUS.filled });
        if (push.state === 'canceled') ended.set(id, { status: STATUS.cancelled });
        if (push.tradeId && Number(push.fillSz) > 0) emitFill(push, id);
      }
    }
    refreshSoon();
  }

  function emitFill(push: OrderPush, id: string): void {
    fillPrices.set(id, Number(push.fillPx));
    // A stop or target fills through an order of its own
    for (const leg of ['sl', 'tp', 'entry'] as const) {
      if (push.algoId) fillPrices.set(orderId({ kind: 'algo', instId: push.instId, algoId: push.algoId, leg }), Number(push.fillPx));
    }
    instruments.get(push.instId)
      .then((instrument) => toAccount({ event: 'GatewayUserTrade', data: mapFill(push, client.accountId(), ids, instrument), action: 1 }))
      .catch(() => {});
  }

  function onAlgo(_channel: OkxChannel, data: unknown[]): void {
    for (const push of data as AlgoPush[]) {
      if (push.state === 'live') continue;
      const status = push.state === 'effective' ? STATUS.filled : STATUS.cancelled;
      for (const leg of ['sl', 'tp', 'entry'] as const) {
        ended.set(orderId({ kind: 'algo', instId: push.instId, algoId: push.algoId, leg }), { status });
      }
    }
    refreshSoon();
  }

  function stop(): void {
    market.close();
    account.close();
    algos.close();
    if (debounceTimer) clearTimeout(debounceTimer);
    if (retryTimer) clearTimeout(retryTimer);
    debounceTimer = null;
    retryTimer = null;
    retries = 0;
    accountWatched = false;
    snapshot = null;
    watchers.clear();
    quotes.clear();
    ended.clear();
    fillPrices.clear();
  }

  // ── Browser messages ──
  function handle(ws: WebSocket, msg: { action?: string; contractId?: string }): void {
    if (msg.action === 'subscribeQuotes' && msg.contractId) {
      const instId = instIdOf(msg.contractId);
      const set = watchers.get(instId) ?? new Set<WebSocket>();
      const first = set.size === 0;
      set.add(ws);
      watchers.set(instId, set);
      market.connect();
      if (first) market.subscribe(marketChannels(instId));
      else emitQuote(instId);
    } else if (msg.action === 'unsubscribeQuotes' && msg.contractId) {
      unwatch(ws, instIdOf(msg.contractId));
    } else if (msg.action === 'subscribeUser') {
      accountClients.add(ws);
      if (accountWatched) return;
      accountWatched = true;
      account.connect();
      algos.connect();
      refresh();
    }
  }

  function unwatch(ws: WebSocket, instId: string): void {
    const set = watchers.get(instId);
    if (!set?.delete(ws) || set.size > 0) return;
    watchers.delete(instId);
    quotes.delete(instId);
    market.unsubscribe(marketChannels(instId));
  }

  return {
    kind: 'ws' as const,
    wsPath: network.wsPath,

    handleUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer) {
      acceptBrowser(wss, req, socket, head, (ws) => {
        clients.add(ws);
        if (market.isReady()) send(ws, { event: 'hubState', hub: 'market', state: 'connected' });

        ws.on('message', (data) => {
          try { handle(ws, JSON.parse(data.toString())); }
          catch (err) { send(ws, { event: 'error', message: err instanceof Error ? err.message : String(err) }); }
        });
        ws.on('close', () => {
          clients.delete(ws);
          accountClients.delete(ws);
          for (const instId of [...watchers.keys()]) unwatch(ws, instId);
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
