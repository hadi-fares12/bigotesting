import path from 'path';
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import apiRouter from './routes/api';
import adminAuthRouter, { requireAdminAuth, isAdminTokenValid } from './routes/admin-auth';
import { DataStore } from './services/store';
import { LotteryScannerService } from './services/lotteryScanner';
import { LotterySyncService } from './services/lotterySync';
import { MariaDbSyncService } from './services/mariadbSync';
import { AutoReloginService } from './services/autoRelogin';
import { NtfyNotifier } from './services/ntfyNotifier';
import { createApiAuthGate, configuredInternalSecret } from './services/internalAuth';
import { serializeInitialState, serializeBroadcast, stripSecrets } from './services/wsSnapshot';


const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3001;

// Middleware
// CORS: restrict to an explicit origin allow-list instead of reflecting any origin.
// Configure via CORS_ALLOWED_ORIGINS (comma-separated) in the environment; falls back
// to the known production origin if unset. Requests with no Origin header (same-origin
// page loads, curl, server-to-server) are allowed through unchanged.
const corsAllowedOrigins = (process.env.CORS_ALLOWED_ORIGINS || 'https://example.invalid')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);
app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (corsAllowedOrigins.includes(origin)) return callback(null, true);
    console.warn(`[CORS] Rejected request from disallowed origin: ${origin}`);
    return callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
}));
app.use(express.json());

// Serve Built Frontend Assets with UTF-8 Content-Type and Strict Cache Controls
const distPath = path.resolve(__dirname, '../../frontend/dist');
app.use(express.static(distPath, {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    } else if (filePath.endsWith('.js')) {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (filePath.endsWith('.css')) {
      res.setHeader('Content-Type', 'text/css; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (filePath.endsWith('.json')) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
  }
}));

app.set('json replacer', stripSecrets);

// Release 8B (defect 4): loopback is no longer trusted. Internal callers send X-Internal-Api-Secret
// (INTERNAL_API_SECRET, constant-time compare, loopback only); everyone else needs an admin session.
// /api/system/health answers unauthenticated callers with liveness only ({status:'ok'}).
if (!configuredInternalSecret()) {
  console.log('[auth] INTERNAL_API_SECRET not set (or < 32 chars): internal /api access is disabled; admin session required for all /api routes.');
}
app.use('/api', createApiAuthGate(requireAdminAuth, isAdminTokenValid));

// API Routes
app.use('/api', apiRouter);
app.use('/api/admin', adminAuthRouter);

// HTTP Server
const server = http.createServer(app);

// WebSocket Server
const wss = new WebSocketServer({
  server,
  verifyClient: (info: { req: http.IncomingMessage }) =>
    isAdminTokenValid(info.req.headers.cookie, info.req.headers.authorization),
});
const store = DataStore.getInstance();

wss.on('connection', (ws: WebSocket) => {
  store.log('INFO', 'WEBSOCKET', 'New client connected to real-time event stream.');

  // Send initial state snapshot (Release 8B: phones masked, accounts paginated; see services/wsSnapshot.ts)
  ws.send(serializeInitialState({
    accounts: Array.from(store.accounts.values()),
    rooms: Array.from(store.rooms.values()),
    treasureBoxes: Array.from(store.treasureBoxes.values()).filter(b => b.status !== 'EXPIRED' && (b.remainingSeconds ?? 0) > 0),
    balances: Array.from(store.walletBalances.values()),
    currentRound: store.currentGreedyRound,
    analytics: {
      choices: store.getChoicesAnalytics(),
      recommendation: store.getRecommendation(),
    },
    logs: store.logs.slice(0, 20),
  }));

  ws.on('message', (message: string) => {
    try {
      const parsed = JSON.parse(message.toString());
      if (parsed.type === 'PING') {
        ws.send(JSON.stringify({ type: 'PONG', timestamp: Date.now() }));
      }
    } catch (e) {
      // ignore
    }
  });

  ws.on('close', () => {
    store.log('INFO', 'WEBSOCKET', 'Client disconnected.');
  });
});

// Register Store broadcast listener
store.registerBroadcast((type: string, data: any) => {
  const message = serializeBroadcast(type, data);
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
});

// Catch-all route to serve React Single-Page Application with cache-busting
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  // Do NOT return HTML for missing script/style assets; return clean 404 instead
  if (req.path.startsWith('/assets/') || req.path.endsWith('.js') || req.path.endsWith('.css') || req.path.endsWith('.map')) {
    return res.status(404).type('text/plain').send('Asset not found');
  }
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.sendFile(path.join(distPath, 'index.html'));
});

// Process safety: prevent unhandled promise rejections from crashing the server
process.on('uncaughtException', (err: any) => {
  console.error('[Backend Process] Uncaught exception safely handled:', err?.message || err);
});
process.on('unhandledRejection', (reason: any) => {
  console.error('[Backend Process] Unhandled rejection safely handled:', reason?.message || reason);
});

// Start Server
const BIND_HOST = process.env.BIND_HOST || (process.env.NODE_ENV === 'production' ? '127.0.0.1' : '0.0.0.0');
server.listen(PORT, BIND_HOST, () => {
  console.log(`=======================================================`);
  console.log(` BIGO LIVE Real Management Platform Backend Online   `);
  console.log(` REST API: http://localhost:${PORT}/api             `);
  console.log(` WebSocket: ws://localhost:${PORT}                   `);
  console.log(` Verification Policy: Real Server Response Contract   `);
  console.log(`=======================================================`);

  // Start automatic Fan Lottery discovery scanner across live broadcast pool
  if (process.env.NODE_ENV !== 'test') {
    LotteryScannerService.getInstance().startOnBoot(60000);
    // V60: single Java->browser sync loop (WebSocket + SSE)
    LotterySyncService.getInstance().start(5000);

    // Auto-refresh all authenticated account sessions to preserve 7-day rolling validity
    setInterval(async () => {
      try {
        await store.autoRefreshAccountSessions();
      } catch (err: any) {
        // preserve background stability
      }
    }, 30000);

    // Auto-refresh live wallet balances every 2 minutes across all accounts
    setInterval(async () => {
      try {
        await store.refreshLiveBalances();
      } catch (err: any) {
        // preserve background stability
      }
    }, 120000);

    // Mirror all platform data into MariaDB every 60s (no-op if DB_HOST not configured)
    MariaDbSyncService.getInstance().start(30000);
    AutoReloginService.getInstance().start();
  }
});