import { Router } from 'express';
import { z } from 'zod';
import { validateBody } from '../validate';
import { getAdapter, listConnected, getDefaultExchangeId, setDefaultExchangeId } from '../adapters/registry';
import { listExchanges } from '../adapters/factory';
import { buildAuthorizeUrl } from '../adapters/ctrader';
import { connectBroker, disconnectBroker, renameConnection } from '../services/brokerConnections';
import { userIdOf } from '../identity/session';
import { connectionHealth } from '../services/connectionHealth';
import { LoginError } from '../adapters/types';

/**
 * Broker connections for the signed-in user (mounted behind requireUser).
 * Each app user has their own connections; nothing here touches anyone else's.
 */
const router = Router();

const ConnectSchema = z.object({
  exchange: z.string().min(1).default('projectx'),
  credentials: z.record(z.string(), z.string()).default({}),
  /** Which saved login to reconnect, when no credentials are sent. */
  connectionId: z.string().min(1).max(200).optional(),
  // Legacy ProjectX fields — mapped to credentials internally
  userName: z.string().min(1).optional(),
  username: z.string().min(1).optional(),
  apiKey: z.string().min(1).optional(),
  baseUrl: z.string().url().optional(),
});

// POST /auth/connect
router.post('/connect', validateBody(ConnectSchema), async (req, res) => {
  const body = req.body as z.infer<typeof ConnectSchema>;
  const exchange = body.exchange;

  // Build credentials: merge legacy fields into credentials map
  const credentials: Record<string, string> = { ...body.credentials };
  if (!credentials['username'] && (body.username || body.userName)) {
    credentials['username'] = body.username ?? body.userName!;
  }
  if (!credentials['apiKey'] && body.apiKey) credentials['apiKey'] = body.apiKey;
  if (!credentials['baseUrl'] && body.baseUrl) credentials['baseUrl'] = body.baseUrl;

  try {
    const connectionId = await connectBroker(userIdOf(req), exchange, credentials, body.connectionId);
    res.json({ success: true, exchange, connectionId });
  } catch (err: unknown) {
    console.error('[auth/connect]', err instanceof Error ? err.message : 'Unknown error');
    res.status(401).json({ success: false, errorMessage: err instanceof LoginError ? err.message : 'Authentication failed' });
  }
});

// GET /auth/ctrader/login-url — where to send the user for "Log in with cTrader"
router.get('/ctrader/login-url', (_req, res) => {
  try {
    res.json({ success: true, url: buildAuthorizeUrl() });
  } catch (err: unknown) {
    res.status(503).json({ success: false, errorMessage: err instanceof Error ? err.message : 'cTrader unavailable' });
  }
});

const RenameSchema = z.object({
  connectionId: z.string().min(1).max(200),
  name: z.string().trim().max(60),
});

// POST /auth/rename — the user's own name for a connection
router.post('/rename', validateBody(RenameSchema), (req, res) => {
  const { connectionId, name } = req.body as z.infer<typeof RenameSchema>;
  try {
    renameConnection(userIdOf(req), connectionId, name);
    res.json({ success: true });
  } catch (err: unknown) {
    console.error('[auth/rename]', err instanceof Error ? err.message : 'Unknown error');
    res.status(500).json({ success: false, errorMessage: 'Could not rename the connection' });
  }
});

// POST /auth/disconnect
router.post('/disconnect', (req, res) => {
  const body = req.body as Record<string, unknown>;
  // Accept both `exchange` (legacy) and `connectionId`; none = disconnect all of this user's connections
  const connectionId = (body?.connectionId ?? body?.exchange) as string | undefined;
  disconnectBroker(userIdOf(req), connectionId);
  res.json({ success: true });
});

// GET /auth/status
router.get('/status', (req, res) => {
  const userId = userIdOf(req);
  const connected = listConnected(userId);
  if (connected.length === 0) {
    res.json({ connected: false });
    return;
  }
  const defaultId = getDefaultExchangeId(userId);
  const statuses = Object.fromEntries(
    connected.map((id) => {
      const adapter = getAdapter(userId, id);
      return [id, { ...adapter.auth.getStatus(), exchange: adapter.name }];
    }),
  );
  res.json({
    connected: true,
    defaultExchange: defaultId,
    exchanges: statuses,
    // Legacy compat: include top-level fields from default adapter
    ...(defaultId ? getAdapter(userId, defaultId).auth.getStatus() : {}),
  });
});

// GET /auth/health — whether each live connection still answers
router.get('/health', async (req, res) => {
  res.json({ success: true, connections: await connectionHealth(userIdOf(req)) });
});

// GET /auth/exchanges — list available exchange types
router.get('/exchanges', (req, res) => {
  res.json({ exchanges: listExchanges(), connected: listConnected(userIdOf(req)) });
});

// POST /auth/default — set default exchange
router.post('/default', (req, res) => {
  const exchange = (req.body as Record<string, unknown>)?.exchange as string | undefined;
  if (!exchange) {
    res.status(400).json({ success: false, errorMessage: 'exchange is required' });
    return;
  }
  try {
    setDefaultExchangeId(userIdOf(req), exchange);
    res.json({ success: true, defaultExchange: exchange });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    res.status(400).json({ success: false, errorMessage: msg });
  }
});

export default router;
