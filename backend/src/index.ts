import 'dotenv/config';
import * as http from 'http';
import type { Duplex } from 'stream';
import cors from 'cors';
import express, { type Request, type Response, type NextFunction } from 'express';
import rateLimit from 'express-rate-limit';

import { findConnection } from './adapters/registry';
import { HL_NETWORKS } from './adapters/hyperliquid/networks';
import { OKX_NETWORKS } from './adapters/okx/networks';
import authRoutes from './routes/authRoutes';
import accountRoutes from './routes/accountRoutes';
import marketDataRoutes from './routes/marketDataRoutes';
import publicMarketRoutes from './routes/publicMarketRoutes';
import identityRoutes from './routes/identityRoutes';
import orderRoutes from './routes/orderRoutes';
import positionRoutes from './routes/positionRoutes';
import tradeRoutes from './routes/tradeRoutes';
import settingsRoutes from './routes/settingsRoutes';
import layoutRoutes from './routes/layoutRoutes';
import analysisRoutes from './routes/analysisRoutes';
import watchlistShareRoutes from './routes/watchlistShareRoutes';
import credentialRoutes from './routes/credentialRoutes';
import newsRoutes from './routes/newsRoutes';
import holidayRoutes from './routes/holidayRoutes';
import conditionRoutes from './routes/conditionRoutes';
import alertRoutes from './routes/alertRoutes';
import databaseRoutes from './routes/databaseRoutes';
import drawingRoutes from './routes/drawingRoutes';
import blacklistRoutes from './routes/blacklistRoutes';
import lockoutRoutes from './routes/lockoutRoutes';
import logRoutes from './routes/logRoutes';
import partnerRoutes from './routes/partnerRoutes';
import backtestRoutes from './routes/backtestRoutes';
import liveStrategyRoutes from './routes/liveStrategyRoutes';
import * as liveStrategyManager from './services/liveStrategyManager';
import WebSocket from 'ws';
import { realtimeService } from './services/realtimeService';
import { publicAdapter } from './adapters/publicData';
import * as conditionEngine from './services/conditionEngine';
import * as alertEngine from './services/alertEngine';
import * as databaseService from './services/databaseService';
import * as backfillService from './services/backfillService';
import * as tickAggregator from './services/tickAggregator';
import * as telegramBot from './services/telegramBot';
import * as eventsService from './services/eventsService';
import { connectBroker, resumeHeldTargets, resumeBrackets } from './services/brokerConnections';
import { requireUser, requireAdmin, userFromRequest } from './identity/session';
import { getOwnerUserId } from './identity/admin';
import { assertSecretKeyConfigured } from './identity/secretBox';

const PORT = process.env.PORT ? Number(process.env.PORT) : 3001;
const IS_PROD = process.env.NODE_ENV === 'production';

// Refuse to start in production without the key that protects saved broker logins
assertSecretKeyConfigured();

const app = express();
app.disable('x-powered-by');

// Behind a reverse proxy / load balancer, set TRUST_PROXY (e.g. 1) so rate limits
// see each visitor's real IP instead of lumping everyone under the proxy's address.
if (process.env.TRUST_PROXY) {
  const v = process.env.TRUST_PROXY;
  app.set('trust proxy', /^\d+$/.test(v) ? Number(v) : v === 'true' ? true : v);
}

// ---------------------------------------------------------------------------
// Allowed browser origins: CORS_ORIGINS (comma-separated) + APP_URL.
// Used for CORS and to reject cross-site requests / WebSocket connections.
// ---------------------------------------------------------------------------
function originOf(url: string | undefined): string | null {
  if (!url) return null;
  try { return new URL(url).origin; } catch { return null; }
}

const ALLOWED_ORIGINS = new Set<string>(
  [
    ...(process.env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    originOf(process.env.APP_URL),
    originOf(process.env.WEBSITE_URL),
    IS_PROD ? null : 'http://localhost:5173',
    IS_PROD ? null : 'http://localhost:8080', // public website (website/) served locally
  ].filter((o): o is string => !!o),
);

/** No Origin header (same-origin GETs, scripts) is fine — they still need the session cookie. */
function originAllowed(origin: string | undefined): boolean {
  return !origin || ALLOWED_ORIGINS.has(origin);
}

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (IS_PROD) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

app.use(cors({
  origin: (origin, cb) => cb(null, originAllowed(origin)),
  credentials: true,
}));

// Cross-site request guard: state-changing requests must come from an allowed origin
app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (originAllowed(req.headers.origin)) return next();
  res.status(403).json({ success: false, errorMessage: 'Request origin not allowed' });
});

// Large bodies only where users save big documents (layouts, drawings, settings) or admins import data
app.use(['/settings', '/layouts', '/analyses', '/watchlists', '/backtest', '/database'], express.json({ limit: '50mb' }));
app.use(express.json({ limit: '1mb' }));

// Rate limiters — per visitor IP (see TRUST_PROXY)
const orderLimiter = rateLimit({
  windowMs: 1_000,       // 1-second window
  max: 10,               // max 10 order actions/sec
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, errorMessage: 'Order rate limit exceeded (10/sec)' },
});

const apiLimiter = rateLimit({
  windowMs: 1_000,
  max: 30,               // max 30 general API calls/sec
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, errorMessage: 'API rate limit exceeded (30/sec)' },
});

// Sign-in endpoints get a much tighter limit: slows password guessing and email spam.
const identityLimiter = rateLimit({
  windowMs: 60_000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, errorMessage: 'Too many attempts. Please wait a minute and try again.' },
});

// Broker logins: slows guessing API keys through this server
const brokerConnectLimiter = rateLimit({
  windowMs: 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, errorMessage: 'Too many connection attempts. Please wait a minute.' },
});

app.use('/orders', orderLimiter);
app.use('/identity', identityLimiter);
app.use('/auth/connect', brokerConnectLimiter);
for (const p of [
  '/auth', '/market', '/public', '/positions', '/trades', '/accounts', '/layouts', '/analyses',
  '/watchlists', '/credentials', '/conditions', '/alerts', '/drawings', '/blacklist', '/lockout',
  '/settings', '/news', '/holidays', '/database', '/backtest', '/strategies',
]) app.use(p, apiLimiter);

// ---------------------------------------------------------------------------
// REST routes
//
// Open to guests:     /identity (sign-in), /public (view-only exchange data), /news, /holidays,
//                     /partners (public website's "list your exchange" form)
// Signed-in users:    everything about their own broker connections and data
// Admins only:        server-wide tools (candle database, backtests, live strategies)
// ---------------------------------------------------------------------------
app.use('/identity', identityRoutes);
app.use('/public', publicMarketRoutes);
app.use('/news', newsRoutes);
app.use('/holidays', holidayRoutes);
app.use('/partners', partnerRoutes);

app.use('/auth', requireUser, authRoutes);
app.use('/accounts', requireUser, accountRoutes);
app.use('/market', requireUser, marketDataRoutes);
app.use('/orders', requireUser, orderRoutes);
app.use('/positions', requireUser, positionRoutes);
app.use('/trades', requireUser, tradeRoutes);
app.use('/credentials', requireUser, credentialRoutes);
app.use('/conditions', requireUser, conditionRoutes);
app.use('/drawings', requireUser, drawingRoutes);
app.use('/blacklist', requireUser, blacklistRoutes);
app.use('/lockout', requireUser, lockoutRoutes);
// These check sign-in themselves (some parts are open to guests, e.g. shared links)
app.use('/settings', settingsRoutes);
app.use('/layouts', layoutRoutes);
app.use('/analyses', analysisRoutes);
app.use('/watchlists', watchlistShareRoutes);
app.use('/alerts', alertRoutes);

app.use('/database', requireAdmin, databaseRoutes);
app.use('/backtest', requireAdmin, backtestRoutes);
app.use('/strategies', requireAdmin, liveStrategyRoutes);

// Debug log sink writes to the server's disk — development only
if (!IS_PROD) app.use('/log', logRoutes);

// Health check — liveness only; reveals nothing about users or connections
app.get('/health', (_req, res) => {
  res.json({ ok: true, timestamp: new Date().toISOString() });
});

// ---------------------------------------------------------------------------
// HTTP server + WebSocket upgrades
//
// Every socket needs a signed-in session (cookie) and an allowed Origin, and is
// tied to that user: it only ever receives that user's account events.
// ---------------------------------------------------------------------------
const server = http.createServer(app);

// Frontend → backend tick forwarding (condition engine)
const conditionWss = new WebSocket.Server({ noServer: true, maxPayload: 64 * 1024 });
// Backend → frontend event push (disconnect, etc.)
const eventsWss = new WebSocket.Server({ noServer: true, maxPayload: 64 * 1024 });
// Realtime events (SignalR → frontend forwarding)
const realtimeWss = new WebSocket.Server({ noServer: true, maxPayload: 64 * 1024 });

function reject(socket: Duplex, status: string): void {
  socket.write(`HTTP/1.1 ${status}\r\n\r\n`);
  socket.destroy();
}

/** Socket path → the broker connection that serves it. */
const BROKER_SOCKETS = new Map<string, string>([
  ...[...HL_NETWORKS, ...OKX_NETWORKS].map((n) => [n.wsPath, n.id] as [string, string]),
  ['/ws/ct', 'ctrader'],
]);

server.on('upgrade', (req, socket, head) => {
  const url = req.url ?? '';

  if (!originAllowed(req.headers.origin)) return reject(socket, '403 Forbidden');
  const user = userFromRequest(req);
  if (!user) return reject(socket, '401 Unauthorized');
  const userId = user.id;

  if (url.startsWith('/ws/condition-quotes')) {
    conditionWss.handleUpgrade(req, socket, head, (ws) => tickAggregator.addClient(ws, userId));
    return;
  }

  if (url.startsWith('/ws/events')) {
    eventsWss.handleUpgrade(req, socket, head, (ws) => eventsService.addClient(ws, userId));
    return;
  }

  // Realtime SignalR forwarding — frontend connects here instead of /hubs/*
  if (url.startsWith('/ws/realtime')) {
    realtimeWss.handleUpgrade(req, socket, head, (ws) => realtimeService.registerClient(ws, userId));
    return;
  }

  // A broker's native WebSocket — this user's own connection to it. `?account=` picks the
  // connection holding that account; without it any of them serves (prices).
  const { pathname, searchParams } = new URL(url, 'http://localhost');
  const broker = BROKER_SOCKETS.get(pathname);
  if (broker) {
    const account = searchParams.get('account') ?? undefined;
    // Prices of a public exchange need no login; account events always do
    const connection = findConnection(userId, broker, account) ?? (account ? null : publicAdapter(broker));
    if (!connection) return reject(socket, '401 Unauthorized');
    const { realtime } = connection;
    if (realtime?.handleUpgrade) {
      realtime.handleUpgrade(req, socket, head);
    } else {
      reject(socket, '404 Not Found');
    }
    return;
  }

  reject(socket, '404 Not Found');
});

// ---------------------------------------------------------------------------
// Auto-connect from env vars (for headless / remote deployment).
// The connection belongs to the owner admin (first verified ADMIN_EMAILS account).
// ---------------------------------------------------------------------------

async function autoConnect(): Promise<void> {
  // Generic: AUTO_CONNECT_EXCHANGE + AUTO_CONNECT_CREDENTIALS (JSON)
  // Legacy: TOPSTEP_USERNAME + TOPSTEP_PASSWORD → projectx
  const exchange = process.env.AUTO_CONNECT_EXCHANGE ?? (process.env.TOPSTEP_USERNAME ? 'projectx' : '');
  if (!exchange) return;

  const owner = getOwnerUserId();
  if (owner == null) {
    console.warn('[auto-connect] skipped — no verified ADMIN_EMAILS account exists to own the connection');
    return;
  }

  let credentials: Record<string, string>;
  if (process.env.AUTO_CONNECT_CREDENTIALS) {
    try {
      credentials = JSON.parse(process.env.AUTO_CONNECT_CREDENTIALS);
    } catch {
      console.error('[auto-connect] AUTO_CONNECT_CREDENTIALS is not valid JSON');
      return;
    }
  } else {
    const username = process.env.TOPSTEP_USERNAME;
    const apiKey = process.env.TOPSTEP_PASSWORD;
    if (!username || !apiKey) return;
    credentials = { username, apiKey };
  }

  console.log(`[auto-connect] Connecting to ${exchange}...`);
  try {
    const connectionId = await connectBroker(owner, exchange, credentials);
    console.log(`[auto-connect] Connected to ${exchange} as "${connectionId}" for the owner account`);
  } catch (err: unknown) {
    console.error('[auto-connect] Failed:', err instanceof Error ? err.message : 'Unknown error');
  }
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

server.listen(PORT, async () => {
  console.log(`✓ Server running  →  http://localhost:${PORT}`);
  if (ALLOWED_ORIGINS.size === 0) {
    console.warn('[security] No allowed browser origins — set APP_URL (and CORS_ORIGINS if the app is served from elsewhere)');
  }
  if (IS_PROD && !(process.env.APP_URL ?? '').startsWith('https://')) {
    console.warn('[security] APP_URL is not https — sign-in cookies and broker keys need HTTPS in production');
  }

  databaseService.init();
  databaseService.startAutoBackup();
  await autoConnect();
  resumeHeldTargets().catch((err) => console.error('[broker] resume failed:', err instanceof Error ? err.message : err));
  resumeBrackets().catch((err) => console.error('[broker] bracket resume failed:', err instanceof Error ? err.message : err));
  conditionEngine.start();
  alertEngine.start();
  backfillService.startAutoSync();
  telegramBot.start();
  liveStrategyManager.init();
});

// Graceful shutdown
function shutdown(): void {
  telegramBot.stop();
  backfillService.stopAutoSync();
  conditionEngine.stop();
  alertEngine.stop();
  liveStrategyManager.shutdown();
  realtimeService.disconnect().catch(() => {});
  databaseService.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
