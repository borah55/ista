'use strict';

/**
 * ISTA AI Crypto Signal Generator - main server entrypoint.
 */

const path = require('path');
const http = require('http');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');

const config = require('./config/config');
const logger = require('./utils/logger');
const db = require('./config/database');
const ws = require('./wsBroadcaster');
const engineRunner = require('./engine/engineRunner');

const marketRoutes = require('./routes/market');
const signalRoutes = require('./routes/signals');
const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const journalRoutes = require('./routes/journal');
const backtestRoutes = require('./routes/backtest');

const app = express();

// ---------- Security & basics ----------
app.disable('x-powered-by');
app.set('trust proxy', 1); // for cPanel / shared hosting reverse proxies
app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          "'unsafe-inline'",
          'https://cdn.tailwindcss.com',
          'https://cdn.jsdelivr.net',
          'https://s3.tradingview.com',
          'https://www.tradingview-widget.com',
        ],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net'],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: [
          "'self'",
          'https://api.binance.com',
          'https://query1.finance.yahoo.com',
          'https://api.alternative.me',
          'https://api.coingecko.com',
          'wss://stream.binance.com:9443',
          'ws:',
          'wss:',
        ],
        frameSrc: ["'self'", 'https://www.tradingview.com', 'https://s.tradingview.com'],
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);
app.use(compression());
app.use(cors());
app.use(express.json({ limit: '256kb' }));
app.use(express.urlencoded({ extended: true, limit: '256kb' }));

// Light request logger for debug
if (config.env !== 'production') {
  app.use((req, _res, next) => {
    logger.debug(`${req.method} ${req.url}`);
    next();
  });
}

// ---------- API routes ----------
app.use('/api/market', marketRoutes);
app.use('/api/signals', signalRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/journal', journalRoutes);
app.use('/api/backtest', backtestRoutes);

// Health
app.get('/api/health', async (_req, res) => {
  const dbOk = await db.ping().catch(() => false);
  res.json({
    ok: true,
    time: Date.now(),
    db: dbOk,
    engine: engineRunner.getStatus(),
    wsClients: ws.clientCount(),
    env: config.env,
    version: '1.0.0',
  });
});

// ---------- Static frontend ----------
const frontendDir = path.join(__dirname, '..', 'frontend');
app.use(express.static(frontendDir, { extensions: ['html'] }));
app.get('/', (_req, res) => res.sendFile(path.join(frontendDir, 'index.html')));
app.get('/login', (_req, res) => res.sendFile(path.join(frontendDir, 'login.html')));
app.get('/signals', (_req, res) => res.sendFile(path.join(frontendDir, 'signals.html')));
app.get('/admin', (_req, res) => res.sendFile(path.join(frontendDir, 'admin.html')));
app.get('/analytics', (_req, res) => res.sendFile(path.join(frontendDir, 'analytics.html')));
app.get('/backtest', (_req, res) => res.sendFile(path.join(frontendDir, 'backtest.html')));
app.get('/journal', (_req, res) => res.sendFile(path.join(frontendDir, 'journal.html')));

// 404
app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'Not found' });
  }
  res.status(404).sendFile(path.join(frontendDir, 'index.html'));
});

// Error handler
app.use((err, _req, res, _next) => {
  logger.error('Unhandled error:', err.message);
  res.status(500).json({ error: 'Internal server error' });
});

// ---------- Bootstrap ----------
const server = http.createServer(app);
ws.init(server);
engineRunner.setBroadcaster((msg) => ws.broadcast(msg));

server.listen(config.port, config.host, () => {
  logger.info(`==============================================`);
  logger.info(`  ISTA AI Crypto Signal Generator`);
  logger.info(`  Listening on http://${config.host}:${config.port}`);
  logger.info(`  Environment: ${config.env}`);
  logger.info(`==============================================`);

  // Start engine after server is up
  if (config.env !== 'test') {
    setTimeout(() => engineRunner.start(), 5000);
  }
});

// Graceful shutdown
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

function shutdown() {
  logger.info('Shutting down...');
  engineRunner.stop();
  server.close(() => {
    db.close().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

module.exports = { app, server };
