import { Router, type Request, type Response } from 'express';
import { validateBody } from '../validate';
import { CreateAlertSchema, PatchAlertSchema, type Alert } from '../types/alert';
import * as store from '../services/alertStore';
import * as engine from '../services/alertEngine';
import { requireUser, type AuthedRequest } from '../identity/session';

/**
 * Price alerts — signed-in users only. Each user sees and controls only their own alerts.
 */
const router = Router();

/** Most live (active + paused) alerts one account may have. */
const MAX_LIVE_PER_USER = Number(process.env.ALERT_MAX_PER_USER) || 100;

router.use(requireUser);

function ownerOf(req: Request): number {
  return (req as AuthedRequest).user.id;
}

/** The caller's alert, or a 404 response. */
function findOwned(req: Request, res: Response): Alert | null {
  const alert = store.getById(req.params.id);
  if (!alert || alert.userId !== ownerOf(req)) {
    res.status(404).json({ success: false, errorMessage: 'Alert not found' });
    return null;
  }
  return alert;
}

/** Sends a 400 and returns false when the caller already has the maximum number of live alerts. */
function withinLimit(req: Request, res: Response): boolean {
  if (store.countLiveForUser(ownerOf(req)) < MAX_LIVE_PER_USER) return true;
  res.status(400).json({
    success: false,
    errorMessage: `You can have up to ${MAX_LIVE_PER_USER} active alerts. Cancel one to add another.`,
  });
  return false;
}

// GET /alerts/events — SSE: snapshot, then fired / updated / deleted
router.get('/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  const userId = ownerOf(req);
  engine.addSSEClient(res, userId);
  res.write(`event: snapshot\ndata: ${JSON.stringify(store.getForUser(userId))}\n\n`);
});

// GET /alerts
router.get('/', (req, res) => {
  res.json({ success: true, alerts: store.getForUser(ownerOf(req)) });
});

// GET /alerts/:id
router.get('/:id', (req, res) => {
  const alert = findOwned(req, res);
  if (alert) res.json({ success: true, alert });
});

// POST /alerts
router.post('/', validateBody(CreateAlertSchema), (req, res) => {
  if (!withinLimit(req, res)) return;
  const alert = store.create(req.body, ownerOf(req));
  engine.emit('updated', alert);
  res.status(201).json({ success: true, alert });
});

// PATCH /alerts/:id — edit level, condition, timeframe, label, expiry
router.patch('/:id', validateBody(PatchAlertSchema), (req, res) => {
  if (!findOwned(req, res)) return;
  const updated = store.update(req.params.id, req.body);
  if (updated) engine.emit('updated', updated);
  res.json({ success: true, alert: updated });
});

// POST /alerts/:id/pause
router.post('/:id/pause', (req, res) => {
  const alert = findOwned(req, res);
  if (!alert) return;
  if (alert.status !== 'active') {
    res.status(400).json({ success: false, errorMessage: 'Only active alerts can be paused' });
    return;
  }
  const updated = store.update(alert.id, { status: 'paused' });
  if (updated) engine.emit('updated', updated);
  res.json({ success: true, alert: updated });
});

// POST /alerts/:id/resume — also re-arms a triggered or expired alert
router.post('/:id/resume', (req, res) => {
  const alert = findOwned(req, res);
  if (!alert) return;
  if (alert.status === 'active') {
    res.status(400).json({ success: false, errorMessage: 'Alert is already active' });
    return;
  }
  // A paused alert already counts as live; re-arming a triggered / expired one adds to the count.
  if (alert.status !== 'paused' && !withinLimit(req, res)) return;
  const expired = alert.expiresAt && new Date(alert.expiresAt).getTime() <= Date.now();
  const updated = store.update(alert.id, expired ? { status: 'active', expiresAt: undefined } : { status: 'active' });
  if (updated) engine.emit('updated', updated);
  res.json({ success: true, alert: updated });
});

// DELETE /alerts/:id
router.delete('/:id', (req, res) => {
  const alert = findOwned(req, res);
  if (!alert) return;
  store.remove(alert.id);
  engine.emit('deleted', alert, { id: alert.id });
  res.json({ success: true });
});

export default router;
