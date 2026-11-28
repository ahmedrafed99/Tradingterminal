import { Router, Response } from 'express';
import crypto from 'crypto';
import { userIdOf } from '../identity/session';

/**
 * Remote drawing / order commands pushed to the signed-in user's own open charts
 * (mounted behind requireUser). Commands never reach another user's browser.
 */
const router = Router();

// Open SSE streams → the user each belongs to
const sseClients = new Map<Response, number>();

function sendToUser(userId: number, drawing: Record<string, unknown>): void {
  const payload = `data: ${JSON.stringify(drawing)}\n\n`;
  for (const [client, uid] of sseClients) {
    if (uid === userId) client.write(payload);
  }
}

// GET /drawings/events — SSE stream for real-time drawing push
router.get('/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.write('\n');
  sseClients.set(res, userIdOf(req));
  const cleanup = () => sseClients.delete(res);
  res.on('close', cleanup);
  res.on('error', cleanup);
});

// POST /drawings/add — push a drawing to the caller's open charts
router.post('/add', (req, res) => {
  const drawing = req.body;
  if (!drawing || typeof drawing !== 'object' || !drawing.type) {
    res.status(400).json({ success: false, errorMessage: 'Missing drawing type' });
    return;
  }
  if (!drawing.id) drawing.id = crypto.randomUUID();
  sendToUser(userIdOf(req), drawing);
  res.json({ success: true, id: drawing.id });
});

// DELETE /drawings/remove/:id — remove a specific drawing by id
router.delete('/remove/:id', (req, res) => {
  sendToUser(userIdOf(req), { _command: 'remove', id: req.params.id });
  res.json({ success: true });
});

// POST /drawings/clear-chart — clear the caller's charts
router.post('/clear-chart', (req, res) => {
  sendToUser(userIdOf(req), { _command: 'clearAll' });
  res.json({ success: true });
});

// POST /drawings/place-order — ask the caller's own open chart to place an order
router.post('/place-order', (req, res) => {
  const order = req.body;
  if (!order || !order.contractId || !order.accountId) {
    res.status(400).json({ success: false, errorMessage: 'Missing accountId or contractId' });
    return;
  }
  sendToUser(userIdOf(req), { ...order, _command: 'placeOrder' });
  res.json({ success: true });
});

export default router;
