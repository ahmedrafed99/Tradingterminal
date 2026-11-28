import { Router } from 'express';
import { withConnection } from '../middleware/withConnection';
import { listConnected, getAdapter } from '../adapters/registry';
import { userIdOf } from '../identity/session';

const router = Router();

// GET /accounts — aggregate accounts from the signed-in user's connected adapters
router.get('/', withConnection(async (req, res) => {
  const userId = userIdOf(req);
  const results = await Promise.allSettled(
    listConnected(userId).map((id) => getAdapter(userId, id).accounts.list() as Promise<{ accounts?: unknown[] }>),
  );
  const allAccounts = results.flatMap((r) =>
    r.status === 'fulfilled' ? (r.value.accounts ?? []) : [],
  );
  res.json({ success: true, accounts: allAccounts });
}));

// GET /accounts/eligibility — aggregate eligibility from the signed-in user's connected adapters
router.get('/eligibility', withConnection(async (req, res) => {
  const userId = userIdOf(req);
  const results = await Promise.allSettled(
    listConnected(userId).map(async (id) => {
      const accts = getAdapter(userId, id).accounts;
      if (!accts.eligibility) return [];
      return accts.eligibility() as Promise<unknown[]>;
    }),
  );
  const allEligibility = results.flatMap((r) =>
    r.status === 'fulfilled' ? r.value : [],
  );
  res.json(allEligibility);
}));

export default router;
