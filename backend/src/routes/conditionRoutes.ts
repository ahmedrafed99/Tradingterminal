import { Router, type Request, type Response } from 'express';
import { validateBody } from '../validate';
import { CreateConditionSchema, PatchConditionSchema, type Condition } from '../types/condition';
import * as store from '../services/conditionStore';
import * as engine from '../services/conditionEngine';
import * as barAggregator from '../services/barAggregator';
import * as tickAggregator from '../services/tickAggregator';
import { userIdOf } from '../identity/session';

/**
 * Conditional orders (mounted behind requireUser). Each user sees and controls
 * only their own; a condition fires only through its owner's broker connection.
 */
const router = Router();

/** Most conditions (any status) one account may keep. */
const MAX_PER_USER = Number(process.env.CONDITION_MAX_PER_USER) || 200;

/** The caller's condition, or a 404 response. */
function findOwned(req: Request, res: Response): Condition | null {
  const condition = store.getOwned(req.params.id, userIdOf(req));
  if (!condition) {
    res.status(404).json({ success: false, errorMessage: 'Condition not found' });
    return null;
  }
  return condition;
}

// ---------------------------------------------------------------------------
// SSE — GET /conditions/events
// ---------------------------------------------------------------------------

router.get('/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.write('\n'); // flush headers
  const userId = userIdOf(req);
  engine.addSSEClient(res, userId);

  // Send current state as initial snapshot
  res.write(`event: snapshot\ndata: ${JSON.stringify(store.getForUser(userId))}\n\n`);
});

// GET /conditions
router.get('/', (req, res) => {
  res.json(store.getForUser(userIdOf(req)));
});

// GET /conditions/:id
router.get('/:id', (req, res) => {
  const condition = findOwned(req, res);
  if (condition) res.json(condition);
});

// POST /conditions
router.post('/', validateBody(CreateConditionSchema), (req, res) => {
  const userId = userIdOf(req);
  if (store.countForUser(userId) >= MAX_PER_USER) {
    res.status(400).json({ success: false, errorMessage: `You can have up to ${MAX_PER_USER} conditions. Delete one to add another.` });
    return;
  }
  const condition = store.create(req.body, userId);
  barAggregator.reschedule(); // recompute next candle boundary for the new condition
  tickAggregator.refreshBoundaryTimers(); // start boundary timer for new condition if frontend connected
  res.status(201).json(condition);
});

// PATCH /conditions/:id
router.patch('/:id', validateBody(PatchConditionSchema), (req, res) => {
  if (!findOwned(req, res)) return;
  res.json(store.update(req.params.id, req.body));
});

// POST /conditions/:id/pause
router.post('/:id/pause', (req, res) => {
  const condition = findOwned(req, res);
  if (!condition) return;
  if (condition.status !== 'armed') {
    res.status(400).json({ success: false, errorMessage: 'Only armed conditions can be paused' });
    return;
  }
  res.json(store.setStatus(req.params.id, 'paused'));
});

// POST /conditions/:id/resume
router.post('/:id/resume', (req, res) => {
  const condition = findOwned(req, res);
  if (!condition) return;
  if (condition.status !== 'paused') {
    res.status(400).json({ success: false, errorMessage: 'Only paused conditions can be resumed' });
    return;
  }
  const updated = store.setStatus(req.params.id, 'armed');
  barAggregator.reschedule();
  tickAggregator.refreshBoundaryTimers();
  res.json(updated);
});

// DELETE /conditions/:id
router.delete('/:id', (req, res) => {
  if (!findOwned(req, res)) return;
  store.remove(req.params.id);
  res.json({ success: true });
});

export default router;
