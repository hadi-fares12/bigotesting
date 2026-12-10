import path from 'path';
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import apiRouter from './routes/api';
import { DataStore } from './services/store';
import { LotteryScannerService } from './services/lotteryScanner';
import { LotterySyncService } from './services/lotterySync';
import { GreedyRoundEngine } from './services/greedyRoundEngine';

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3001;

// Middleware
app.use(cors());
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

// API Routes
app.use('/api', apiRouter);

// HTTP Server
const server = http.createServer(app);

// WebSocket Server
const wss = new WebSocketServer({ server });
const store = DataStore.getInstance();

wss.on('connection', (ws: WebSocket) => {
  store.log('INFO', 'WEBSOCKET', 'New client connected to real-time event stream.');

  // Send initial state snapshot
  const initialPayload = {
    type: 'INITIAL_STATE',
    data: {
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
    },
  };
  ws.send(JSON.stringify(initialPayload));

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
  const message = JSON.stringify({ type, data });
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
server.listen(PORT, () => {
  console.log(`=======================================================`);
  console.log(` BIGO LIVE Real Management Platform Backend Online   `);
  console.log(` REST API: http://localhost:${PORT}/api             `);
  console.log(` WebSocket: ws://localhost:${PORT}                   `);
  console.log(` Verification Policy: Real Server Response Contract   `);
  console.log(`=======================================================`);

  // Start automatic Fan Lottery discovery scanner across live broadcast pool
  if (process.env.NODE_ENV !== 'test') {
    LotteryScannerService.getInstance().start(60000);
    // V60: single Java->browser sync loop (WebSocket + SSE)
    LotterySyncService.getInstance().start(5000);
    // V125: Start live central Greedy server round engine
    GreedyRoundEngine.getInstance().start();

    // Auto-refresh all authenticated account sessions to preserve 7-day rolling validity
    setInterval(async () => {
      try {
        await store.autoRefreshAccountSessions();
      } catch (err: any) {
        // preserve background stability
      }
    }, 30000);
  }
});
