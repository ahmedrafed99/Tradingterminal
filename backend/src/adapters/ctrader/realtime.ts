import WebSocket, { WebSocketServer } from 'ws';
import type * as http from 'http';
import type { Duplex } from 'stream';
import type { NativeWsRealtime } from '../types';
import { acceptBrowser } from '../shared/browserSocket';
import { accountDown, accountUp } from '../shared/privateStream';
import { PT, PRICE_SCALE, POSITION_STATUS, ORDER_TYPE } from './protocol';
import { protectionLegs, openPositions } from './protection';
import { makeContractId, parseContractId, type CtSession, type CtSymbol } from './session';
import { mapOrder, mapPosition } from './trading';

/**
 * Browser-facing WebSocket for one connected cTrader user. Translates Open API
 * spot / execution events into the same JSON the app's other realtime adapters use:
 *   { event: 'GatewayQuote', contractId, data }
 *   { event: 'GatewayUserOrder' | 'GatewayUserPosition', data, action }
 *   { event: 'hubState', hub, state }
 */
export function createRealtime(session: CtSession): NativeWsRealtime {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const clients = new Set<WebSocket>();
  /** contractId → refcount of subscribers (one upstream subscription per symbol). */
  const quoteSubs = new Map<string, Set<WebSocket>>();
  const lastQuote = new Map<string, { bid: number; ask: number; open: number }>();
  let unlisten: (() => void) | null = null;
  let unlistenDown: (() => void) | null = null;
  let unlistenUp: (() => void) | null = null;

  const send = (ws: WebSocket, payload: unknown) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload)); };
  const broadcast = (payload: unknown) => { for (const ws of clients) send(ws, payload); };

  /** Sends a position's stop / target as order updates, and removals for what it no longer has. */
  function broadcastProtection(accountId: number, position: Record<string, unknown>, sym: CtSymbol, closed: boolean) {
    for (const leg of protectionLegs(accountId, position, sym)) {
      const open = !closed && leg.order;
      broadcast({ event: 'GatewayUserOrder', data: open || { ...leg.base, status: 3 }, action: open ? 1 : 2 });
    }
  }

  async function subscribe(ws: WebSocket, contractId: string) {
    const set = quoteSubs.get(contractId) ?? new Set<WebSocket>();
    const first = set.size === 0;
    set.add(ws);
    quoteSubs.set(contractId, set);
    if (!first) return;
    const { accountId, symbolId } = parseContractId(contractId);
    await session.request(accountId, PT.SUBSCRIBE_SPOTS_REQ, { symbolId: [symbolId] });
  }

  async function unsubscribe(ws: WebSocket, contractId: string) {
    const set = quoteSubs.get(contractId);
    if (!set) return;
    set.delete(ws);
    if (set.size > 0) return;
    quoteSubs.delete(contractId);
    lastQuote.delete(contractId);
    const { accountId, symbolId } = parseContractId(contractId);
    await session.request(accountId, PT.UNSUBSCRIBE_SPOTS_REQ, { symbolId: [symbolId] }).catch(() => {});
  }

  function startListening() {
    if (unlisten) return;
    unlistenDown = session.onDown((reason) => broadcast(accountDown('ctrader', reason)));
    unlistenUp = session.onUp(() => broadcast(accountUp('ctrader')));
    unlisten = session.onAccountEvent(async (accountId, pt, p) => {
      try {
        if (pt === PT.SPOT_EVENT) {
          const symbolId = Number(p['symbolId']);
          const contractId = makeContractId(accountId, symbolId);
          if (!quoteSubs.has(contractId)) return;
          const sym = await session.symbol(accountId, symbolId);
          const prev = lastQuote.get(contractId) ?? { bid: 0, ask: 0, open: 0 };
          // A spot event may carry only the side that changed
          const bid = p['bid'] !== undefined ? Number(p['bid']) / PRICE_SCALE : prev.bid;
          const ask = p['ask'] !== undefined ? Number(p['ask']) / PRICE_SCALE : prev.ask;
          const mid = bid && ask ? (bid + ask) / 2 : bid || ask;
          const open = prev.open || mid;
          lastQuote.set(contractId, { bid, ask, open });
          const now = new Date().toISOString();
          const data = {
            symbol: contractId, symbolName: sym.name,
            lastPrice: Number(mid.toFixed(sym.digits)), bestBid: bid, bestAsk: ask,
            change: mid - open, changePercent: open ? ((mid - open) / open) * 100 : 0,
            open, high: mid, low: mid, volume: 0, lastUpdated: now, timestamp: now,
          };
          for (const ws of quoteSubs.get(contractId) ?? []) send(ws, { event: 'GatewayQuote', contractId, data });
        } else if (pt === PT.EXECUTION_EVENT) {
          const order = p['order'] as Record<string, unknown> | undefined;
          const position = p['position'] as Record<string, unknown> | undefined;
          const execType = Number(p['executionType']);
          // The stop / target "order" is skipped: the position below carries both legs
          if (order && Number(order['orderType']) !== ORDER_TYPE.STOP_LOSS_TAKE_PROFIT) {
            const td = (order['tradeData'] ?? {}) as Record<string, unknown>;
            const sym = await session.symbol(accountId, Number(td['symbolId']));
            const mapped = mapOrder(accountId, order, sym);
            // ORDER_FILLED=3, CANCELLED=5, EXPIRED=6, REJECTED=7: no longer open
            const done = [3, 5, 6, 7].includes(execType);
            broadcast({ event: 'GatewayUserOrder', data: { ...mapped, status: done ? (execType === 3 ? 2 : 3) : 1 }, action: done ? 2 : 1 });
          }
          // A pending order comes with an empty placeholder position, which isn't one
          if (position && Number(position['positionStatus']) !== POSITION_STATUS.CREATED) {
            const td = (position['tradeData'] ?? {}) as Record<string, unknown>;
            const sym = await session.symbol(accountId, Number(td['symbolId']));
            const mapped = mapPosition(accountId, position, sym);
            const closed = Number(position['positionStatus']) === POSITION_STATUS.CLOSED;
            broadcast({ event: 'GatewayUserPosition', data: { ...mapped, size: closed ? 0 : mapped.size }, action: closed ? 2 : 1 });
            broadcastProtection(accountId, position, sym, closed);
          }
        } else if (pt === PT.TRAILING_SL_CHANGED_EVENT) {
          // cTrader moved a trailing stop: re-read the position it belongs to
          const position = (await openPositions(session, accountId))
            .find((x) => Number(x['positionId']) === Number(p['positionId']));
          if (position) {
            const symbolId = Number(((position['tradeData'] ?? {}) as Record<string, unknown>)['symbolId']);
            broadcastProtection(accountId, position, await session.symbol(accountId, symbolId), false);
          }
        } else if (pt === PT.ACCOUNTS_TOKEN_INVALIDATED_EVENT) {
          broadcast({ event: 'hubState', hub: 'user', state: 'disconnected' });
          broadcast(accountDown('ctrader', 'Authentication failed'));
        }
      } catch (err) {
        console.warn('[cTrader WS] event error:', err instanceof Error ? err.message : err);
      }
    });
  }

  return {
    kind: 'ws' as const,
    wsPath: '/ws/ct',

    handleUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer) {
      acceptBrowser(wss, req, socket, head, (ws) => {
        clients.add(ws);
        startListening();
        send(ws, { event: 'hubState', hub: 'market', state: 'connected' });
        send(ws, { event: 'hubState', hub: 'user', state: 'connected' });

        ws.on('message', (data) => {
          let msg: { action?: string; contractId?: string; accountId?: string };
          try { msg = JSON.parse(data.toString()); } catch { return; }
          const run = async () => {
            if (msg.action === 'subscribeQuotes' && msg.contractId) await subscribe(ws, msg.contractId);
            else if (msg.action === 'unsubscribeQuotes' && msg.contractId) await unsubscribe(ws, msg.contractId);
            else if (msg.action === 'subscribeUser' && msg.accountId) await session.ensureAccount(msg.accountId);
          };
          run().catch((err) => send(ws, { event: 'error', message: err instanceof Error ? err.message : String(err) }));
        });

        ws.on('close', () => {
          clients.delete(ws);
          for (const id of [...quoteSubs.keys()]) unsubscribe(ws, id).catch(() => {});
          if (clients.size === 0) { unlisten?.(); unlisten = null; unlistenDown?.(); unlistenDown = null; unlistenUp?.(); unlistenUp = null; }
        });
        ws.on('error', () => clients.delete(ws));
      });
    },
  };
}
