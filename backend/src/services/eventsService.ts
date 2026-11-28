import WebSocket from 'ws';

/** Backend → browser push (e.g. remote disconnect). Each socket belongs to one signed-in user. */
const clients = new Map<WebSocket, number>();

export function addClient(ws: WebSocket, userId: number): void {
  clients.set(ws, userId);
  ws.on('close', () => clients.delete(ws));
}

/** Send an event to one user's open tabs only. */
export function sendToUser(userId: number, event: Record<string, unknown>): void {
  const payload = JSON.stringify(event);
  for (const [ws, uid] of clients) {
    if (uid === userId && ws.readyState === WebSocket.OPEN) ws.send(payload);
  }
}
