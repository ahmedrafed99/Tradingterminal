import { Router } from 'express';
import { z } from 'zod';
import { validateBody } from '../validate';
import { getBlacklist, saveBlacklist } from '../services/blacklistService';
import { userIdOf } from '../identity/session';

/** The signed-in user's blacklisted symbols (mounted behind requireUser). */
const router = Router();

// GET /blacklist
router.get('/', async (req, res) => {
  try {
    const data = await getBlacklist(userIdOf(req));
    res.json({ success: true, ...data });
  } catch (err: unknown) {
    console.error('[blacklist] read failed:', err instanceof Error ? err.message : err);
    res.status(500).json({ success: false, errorMessage: 'Could not load the blacklist' });
  }
});

// POST /blacklist/sync — replace full structure (sent by frontend on every change)
const Symbol = z.string().max(40);
const SyncSchema = z.object({
  global: z.array(Symbol).max(500),
  accounts: z.record(z.string().max(100), z.array(Symbol).max(500)),
});

router.post('/sync', validateBody(SyncSchema), async (req, res) => {
  try {
    await saveBlacklist(userIdOf(req), req.body);
    res.json({ success: true });
  } catch (err: unknown) {
    console.error('[blacklist] save failed:', err instanceof Error ? err.message : err);
    res.status(500).json({ success: false, errorMessage: 'Could not save the blacklist' });
  }
});

export default router;
