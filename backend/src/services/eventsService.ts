import WebSocket from 'ws';

/** Backend → browser push (e.g. remote disconnect). Each socket belongs to one signed-in user. */
const clients = new Map<WebSocket, number>();

/** Events that must be seen, kept until the user next opens the app. */
const held = new Map<number, Record<string, unknown>[]>();
const MAX_HELD = 20;

export function addClient(ws: WebSocket, userId: number): void {
  clients.set(ws, userId);
  ws.on('close', () => clients.delete(ws));
  const waiting = held.get(userId);
  if (!waiting) return;
  held.delete(userId);
  for (const event of waiting) sendToUser(userId, event);
}

/** Send an event to one user's open tabs only. Returns how many got it. */
export function sendToUser(userId: number, event: Record<string, unknown>): number {
  const payload = JSON.stringify(event);
  let sent = 0;
  for (const [ws, uid] of clients) {
    if (uid === userId && ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
      sent++;
    }
  }
  return sent;
}

/** Send now, or when the user next opens the app. */
export function sendOrHold(userId: number, event: Record<string, unknown>): void {
  if (sendToUser(userId, event) > 0) return;
  held.set(userId, [...(held.get(userId) ?? []), event].slice(-MAX_HELD));
}
