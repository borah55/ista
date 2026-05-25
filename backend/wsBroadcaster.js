'use strict';

/**
 * WebSocket broadcaster for live signal updates and price tickers.
 *
 * Uses the `ws` library on top of the existing HTTP server.
 * Frontend should connect to /ws and listen for messages of types:
 *   - "welcome"
 *   - "signal"        (new tradable signal)
 *   - "signal_update" (status changed: tp1_hit, sl_hit, etc)
 *   - "ticker"        (price tick - only when broadcast manually)
 */

const WebSocket = require('ws');
const logger = require('./utils/logger');

let wss = null;
const clients = new Set();

function init(httpServer) {
  wss = new WebSocket.Server({ server: httpServer, path: '/ws' });
  wss.on('connection', (ws, req) => {
    clients.add(ws);
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString();
    logger.info(`WS client connected: ${ip} (total: ${clients.size})`);
    safeSend(ws, { type: 'welcome', payload: { time: Date.now(), msg: 'ISTA realtime channel' } });

    ws.on('close', () => {
      clients.delete(ws);
      logger.info(`WS client disconnected (total: ${clients.size})`);
    });
    ws.on('error', () => {
      clients.delete(ws);
    });

    ws.on('message', (data) => {
      // Currently we only support keep-alive pings from clients
      try {
        const msg = JSON.parse(String(data));
        if (msg.type === 'ping') {
          safeSend(ws, { type: 'pong', t: Date.now() });
        }
      } catch (_) { /* ignore */ }
    });
  });
  return wss;
}

function safeSend(ws, msg) {
  if (ws.readyState !== WebSocket.OPEN) return;
  try { ws.send(JSON.stringify(msg)); } catch (_) {}
}

/**
 * Broadcast to every connected client.
 */
function broadcast(message) {
  if (!wss) return;
  const json = JSON.stringify(message);
  for (const ws of clients) {
    if (ws.readyState === WebSocket.OPEN) {
      try { ws.send(json); } catch (_) {}
    }
  }
}

function clientCount() {
  return clients.size;
}

module.exports = { init, broadcast, clientCount };
