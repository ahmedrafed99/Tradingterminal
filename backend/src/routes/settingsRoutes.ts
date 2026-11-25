import { Router, type Request } from 'express';
import { z } from 'zod';
import { validateBody } from '../validate';
import { getIdentityDb } from '../identity/db';
import { requireUser, type AuthedRequest } from '../identity/session';

/**
 * Per-account settings (drawings, watchlist, layout, presets…) stored as one JSON document per user.
 * Guests get 401 — their settings stay in the browser only.
 */
const router = Router();
router.use(requireUser);

const userId = (req: Request) => (req as AuthedRequest).user.id;

// GET /settings — the signed-in user's saved settings ({} when none yet)
router.get('/', (req, res) => {
  const row = getIdentityDb()
    .prepare('SELECT data FROM user_settings WHERE user_id = ?')
    .get(userId(req)) as { data: string } | undefined;
  res.json({ success: true, data: row ? JSON.parse(row.data) : {} });
});

// PUT /settings — replace the signed-in user's settings
const SettingsBodySchema = z.record(z.string(), z.unknown());

router.put('/', validateBody(SettingsBodySchema), (req, res) => {
  getIdentityDb()
    .prepare(
      `INSERT INTO user_settings (user_id, data, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    )
    .run(userId(req), JSON.stringify(req.body), Date.now());
  res.json({ success: true });
});

export default router;
