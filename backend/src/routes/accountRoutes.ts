import { Router } from 'express';
import { withConnection, resolveAdapter } from '../middleware/withConnection';
import { listConnected, getAdapter } from '../adapters/registry';
import { userIdOf } from '../identity/session';

const router = Router();

// GET /accounts — aggregate accounts from the signed-in user's connected adapters
router.get('/', withConnection(async (req, res) => {
  const userId = userIdOf(req);
  const results = await Promise.allSettled(
    listConnected(userId).map(async (id) => {
      const adapter = getAdapter(userId, id);
      const data = await adapter.accounts.list() as { accounts?: object[] };
      // Tag each account with its broker so the app can tell them apart
      return { accounts: (data.accounts ?? []).map((a) => ({ ...a, exchange: adapter.name, connectionId: id })) };
    }),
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

// GET /accounts/balance-history?accountId=... — balance over time and deposits/withdrawals (brokers that report it)
router.get('/balance-history', withConnection(async (req, res) => {
  const accountId = String(req.query['accountId'] ?? '');
  const accounts = resolveAdapter(req).accounts;
  if (!accountId || !accounts.balanceHistory) {
    res.json({ success: true, supported: false, transfers: [] });
    return;
  }
  res.json(await accounts.balanceHistory({ accountId }));
}));

export default router;
