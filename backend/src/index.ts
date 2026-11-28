import 'dotenv/config';
import * as http from 'http';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';

import { getAdapter, setAdapter, isConnected } from './adapters/registry';
import { createAdapter } from './adapters/factory';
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
import backtestRoutes from './routes/backtestRoutes';
import liveStrategyRoutes from './routes/liveStrategyRoutes';
import * as liveStrategyManager from './services/liveStrategyManager';
import WebSocket from 'ws';
import { realtimeService } from './services/realtimeService';
import * as conditionEngine from './services/conditionEngine';
import * as conditionStore from './services/conditionStore';
import * as alertEngine from './services/alertEngine';
import * as alertStore from './services/alertStore';
import * as databaseService from './services/databaseService';
import * as backfillService from './services/backfillService';
import * as tickAggregator from './services/tickAggregator';
import * as telegramBot from './services/telegramBot';
import * as eventsService from './services/eventsService';

const PORT = process.env.PORT ? Number(process.env.PORT) : 3001;
const app = express();

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------
app.use(cors({ origin: 'http://localhost:5173' }));
app.use(express.json({ limit: '50mb' }));

// Rate limiters — prevent runaway loops from burning ProjectX API quota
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

app.use('/orders', orderLimiter);
app.use('/identity', identityLimiter);
app.use('/market', apiLimiter);
app.use('/public', apiLimiter);
app.use('/positions', apiLimiter);
app.use('/trades', apiLimiter);
app.use('/accounts', apiLimiter);
app.use('/layouts', apiLimiter);
app.use('/analyses', apiLimiter);
app.use('/watchlists', apiLimiter);

// ---------------------------------------------------------------------------
// REST routes
// ---------------------------------------------------------------------------
app.use('/auth', authRoutes);
app.use('/accounts', accountRoutes);
app.use('/market', marketDataRoutes);
app.use('/public', publicMarketRoutes);
app.use('/identity', identityRoutes);
app.use('/orders', orderRoutes);
app.use('/positions', positionRoutes);
app.use('/trades', tradeRoutes);
app.use('/settings', settingsRoutes);
app.use('/layouts', layoutRoutes);
app.use('/analyses', analysisRoutes);
app.use('/watchlists', watchlistShareRoutes);
app.use('/credentials', credentialRoutes);
app.use('/news', newsRoutes);
app.use('/holidays', holidayRoutes);
app.use('/conditions', conditionRoutes);
app.use('/alerts', alertRoutes);
app.use('/database', databaseRoutes);
app.use('/drawings', drawingRoutes);
app.use('/blacklist', blacklistRoutes);
app.use('/lockout', lockoutRoutes);
app.use('/log', logRoutes);
app.use('/backtest', backtestRoutes);
app.use('/strategies', liveStrategyRoutes);

// Health check — connection status, condition engine, backfill
app.get('/health', (_req, res) => {
  const armed = conditionStore.getArmed();
  res.json({
    ok: true,
    timestamp: new Date().toISOString(),
    connected: isConnected(),
    conditions: { armed: armed.length, total: conditionStore.getAll().length },
    alerts: { active: alertStore.getActive().length, total: alertStore.getAll().length },
    backfill: { autoSyncRunning: backfillService.isAutoSyncRunning() },
  });
});

// ---------------------------------------------------------------------------
// SignalR negotiate — no longer proxied here.
// The backend realtimeService holds the sole SignalR connection.
// Frontend connects via /ws/realtime WebSocket (see upgrade handler below).
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// HTTP server + WebSocket upgrade proxy
//
// Delegates to the active exchange adapter's upgrade handler.
// ---------------------------------------------------------------------------
const server = http.createServer(app);

// WebSocket server for frontend → backend tick forwarding (condition engine)
const conditionWss = new WebSocket.Server({ noServer: true });
conditionWss.on('connection', (ws) => tickAggregator.addClient(ws));

// WebSocket server for backend → frontend event push (disconnect, etc.)
const eventsWss = new WebSocket.Server({ noServer: true });
eventsWss.on('connection', (ws) => eventsService.addClient(ws));

// WebSocket server for realtime events (SignalR → frontend forwarding)
const realtimeWss = new WebSocket.Server({ noServer: true });
realtimeWss.on('connection', (ws) => realtimeService.registerClient(ws));

server.on('upgrade', (req, socket, head) => {
  const url = req.url ?? '';

  // Condition tick feed — no auth needed (local only)
  if (url.startsWith('/ws/condition-quotes')) {
    conditionWss.handleUpgrade(req, socket, head, (ws) => {
      conditionWss.emit('connection', ws, req);
    });
    return;
  }

  // Backend → frontend event push
  if (url.startsWith('/ws/events')) {
    eventsWss.handleUpgrade(req, socket, head, (ws) => {
      eventsWss.emit('connection', ws, req);
    });
    return;
  }

  // Realtime SignalR forwarding — frontend connects here instead of /hubs/*
  if (url.startsWith('/ws/realtime')) {
    realtimeWss.handleUpgrade(req, socket, head, (ws) => {
      realtimeWss.emit('connection', ws, req);
    });
    return;
  }

  // Hyperliquid native WebSocket — route to HL adapter regardless of default
  if (url.startsWith('/ws/hl')) {
    if (!isConnected('hyperliquid')) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    const { realtime } = getAdapter('hyperliquid');
    if (realtime?.handleUpgrade) {
      realtime.handleUpgrade(req, socket, head);
    } else {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
    }
    return;
  }

  // Unrecognised WebSocket path
  socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
  socket.destroy();
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Auto-connect from env vars (for headless / remote deployment)
// ---------------------------------------------------------------------------

async function autoConnect(): Promise<void> {
  // Generic: AUTO_CONNECT_EXCHANGE + AUTO_CONNECT_CREDENTIALS (JSON)
  // Legacy: TOPSTEP_USERNAME + TOPSTEP_PASSWORD → projectx
  const exchange = process.env.AUTO_CONNECT_EXCHANGE ?? (process.env.TOPSTEP_USERNAME ? 'projectx' : '');
  if (!exchange) return;

  let credentials: Record<string, string>;
  if (process.env.AUTO_CONNECT_CREDENTIALS) {
    try {
      credentials = JSON.parse(process.env.AUTO_CONNECT_CREDENTIALS);
    } catch {
      console.error('[auto-connect] AUTO_CONNECT_CREDENTIALS is not valid JSON');
      return;
    }
  } else {
    // Legacy env vars
    const username = process.env.TOPSTEP_USERNAME;
    const apiKey = process.env.TOPSTEP_PASSWORD;
    if (!username || !apiKey) return;
    credentials = { username, apiKey };
  }

  console.log(`[auto-connect] Connecting to ${exchange}...`);
  try {
    const adapter = createAdapter(exchange);
    await adapter.auth.connect({ exchange, credentials });
    const connectionId = exchange === 'projectx'
      ? (credentials['username'] ?? exchange)
      : exchange;
    setAdapter(connectionId, adapter);
    console.log(`[auto-connect] Connected to ${exchange} as "${connectionId}" successfully`);
    if (exchange === 'projectx') {
      const rtCreds = adapter.auth.getRealtimeCredentials?.();
      if (rtCreds) {
        try {
          const accountsData = await adapter.accounts.list() as { accounts?: { id: number | string }[] };
          const accountIds = (accountsData.accounts ?? []).map((a) => String(a.id));
          realtimeService.registerConnectionAccounts(connectionId, accountIds);
        } catch { /* non-fatal */ }
        realtimeService.connect(connectionId, rtCreds.token, rtCreds.rtcBaseUrl).catch((err) => {
          console.error('[auto-connect] realtimeService connect failed:', err instanceof Error ? err.message : err);
        });
      }
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    console.error('[auto-connect] Failed:', msg);
  }
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

server.listen(PORT, async () => {
  console.log(`✓ Proxy running  →  http://localhost:${PORT}`);
  console.log(`  GET  /health`);
  console.log(`  GET  /auth/status`);
  console.log(`  POST /auth/connect`);
  console.log(`  GET  /accounts`);
  console.log(`  GET  /market/contracts/search?q=`);
  console.log(`  POST /market/bars`);
  console.log(`  GET  /orders/open?accountId=`);
  console.log(`  GET  /positions/open?accountId=`);
  console.log(`  POST /positions/close`);
  console.log(`  GET  /trades/search?accountId=&startTimestamp=`);
  console.log(`  GET  /news/economic`);
  console.log(`  *    /conditions/*`);
  console.log(`  *    /database/*`);

  databaseService.init();
  databaseService.startAutoBackup();
  await autoConnect();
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
