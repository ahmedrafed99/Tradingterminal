import type * as http from 'http';
import type * as net from 'net';
import type { Duplex } from 'stream';
import WebSocket, { type WebSocketServer } from 'ws';

/**
 * Accepts a browser on a broker's socket. Every broker takes browsers in through here, so
 * all of them answer the app's speed check (shown in the top bar and the system monitor).
 */
export function acceptBrowser(
  wss: WebSocketServer,
  req: http.IncomingMessage,
  socket: Duplex,
  head: Buffer,
  onClient: (ws: WebSocket) => void,
): void {
  wss.handleUpgrade(req, socket as net.Socket, head, (ws) => {
    ws.on('message', (data) => answerPing(ws, data.toString()));
    onClient(ws);
  });
}

export function answerPing(ws: Pick<WebSocket, 'send' | 'readyState'>, raw: string): void {
  let msg: { action?: string; id?: string };
  try { msg = JSON.parse(raw); } catch { return; }
  if (msg?.action === 'ping' && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ event: 'pong', id: msg.id }));
}
