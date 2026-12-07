import { Router } from 'express';
import { z } from 'zod';
import axios from 'axios';
import { validateBody } from '../validate';
import { withConnection, resolveAdapter } from '../middleware/withConnection';
import { userIdOf } from '../identity/session';
import { addLockout, hasOwnLockout, lockoutExpiry } from '../services/lockoutService';

const router = Router();

const AddLockoutSchema = z.object({
  tradingAccountId: z.union([z.string(), z.number()]).transform((v) => String(v)),
  expiresAt: z.string().datetime(),
});

// GET /lockout/active/:accountId — fetch active personal lockouts for an account
router.get('/active/:accountId', withConnection(async (req, res) => {
  const accountId = req.params['accountId'];
  // Route via accountId so multi-account works correctly
  req.body = { ...(req.body ?? {}), accountId };
  const adapter = resolveAdapter(req);
  if (!hasOwnLockout(adapter)) {
    res.json({ success: true, expiryMs: lockoutExpiry(userIdOf(req), String(accountId)) });
    return;
  }
  const auth = adapter.auth;
  const token = auth.getRealtimeCredentials?.()?.token;
  if (!token) { res.status(401).json({ success: false, errorMessage: 'Not connected' }); return; }

  const userApiBase = auth.getUserApiBaseUrl?.();
  if (!userApiBase) { res.status(500).json({ success: false, errorMessage: 'userApiBase unavailable' }); return; }

  const response = await axios.get(
    `${userApiBase}/PersonalLockout/active/${accountId}`,
    { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' } },
  );

  const lockouts: { expiresAt: string }[] = Array.isArray(response.data) ? response.data : [];
  const active = lockouts
    .map((l) => ({ expiresAt: l.expiresAt, expiryMs: new Date(l.expiresAt).getTime() }))
    .filter((l) => l.expiryMs > Date.now())
    .sort((a, b) => b.expiryMs - a.expiryMs)[0] ?? null;

  res.json({ success: true, expiryMs: active?.expiryMs ?? null });
}));

router.post('/add', withConnection(async (req, res) => {
  const parsed = AddLockoutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, errorMessage: parsed.error.issues[0]?.message ?? 'Invalid body' });
    return;
  }

  // tradingAccountId is used to route to the correct connection
  const { tradingAccountId, expiresAt } = parsed.data;
  req.body = { ...req.body, accountId: tradingAccountId };
  const adapter = resolveAdapter(req);
  if (!hasOwnLockout(adapter)) {
    addLockout(userIdOf(req), tradingAccountId, Date.parse(expiresAt));
    res.json({ success: true });
    return;
  }
  const auth = adapter.auth;
  const token = auth.getRealtimeCredentials?.()?.token;
  if (!token) {
    res.status(401).json({ success: false, errorMessage: 'Not connected to ProjectX' });
    return;
  }

  const userId = auth.getUserId?.();
  if (!userId) {
    res.status(500).json({ success: false, errorMessage: 'userId not available — reconnect and try again' });
    return;
  }

  const now = new Date().toISOString();

  const payload = [{
    tradingAccountId: Number(tradingAccountId),
    userId,
    createdAt: now,
    startsAt: now,
    expiresAt,
  }];

  const userApiBase = auth.getUserApiBaseUrl?.();
  if (!userApiBase) {
    res.status(500).json({ success: false, errorMessage: 'userApiBase unavailable' });
    return;
  }

  const response = await axios.post(
    `${userApiBase}/PersonalLockout/add`,
    payload,
    { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' } },
  );

  res.json(response.data);
}));

export default router;
