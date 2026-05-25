'use strict';

/**
 * Engine runner.
 *
 * Periodically scans every enabled trading pair, generates signals,
 * persists qualifying ones, broadcasts them over WebSocket and Telegram,
 * and tracks open signals against live price to update SL/TP outcomes.
 */

const config = require('../config/config');
const logger = require('../utils/logger');
const signalEngine = require('../analysis/signalEngine');
const binance = require('../services/binanceService');
const telegram = require('../services/telegramService');
const { Pairs, Settings, Signals, SignalUpdates, Alerts } = require('../database/models');

let timer = null;
let trackerTimer = null;
let running = false;
let lastRun = null;
let lastResults = [];
let broadcaster = null;

function setBroadcaster(fn) {
  broadcaster = fn;
}

async function getEffectiveSettings() {
  let dbSettings = {};
  try {
    dbSettings = await Settings.getAll();
  } catch (e) {
    // DB might not be ready yet - fall back to env config
  }
  return {
    enabled: (dbSettings.engine_enabled ?? 'true') === 'true',
    minConfidence: parseInt(dbSettings.engine_min_confidence ?? config.engine.minConfidence, 10),
    minRR: parseFloat(dbSettings.engine_min_rr ?? config.risk.minRR),
    autoBroadcast: (dbSettings.engine_auto_broadcast ?? String(config.engine.autoBroadcast)) === 'true',
    requireApproval: (dbSettings.engine_require_approval ?? 'false') === 'true',
    defaultProfile: dbSettings.default_profile || 'intraday',
  };
}

async function getPairsToScan() {
  try {
    const rows = await Pairs.listEnabled();
    if (rows.length) return rows;
  } catch (e) {
    // DB not ready - use env defaults
  }
  return config.engine.pairs.map((symbol) => ({
    symbol,
    scan_profile: 'intraday',
  }));
}

/**
 * Run a single scan cycle.
 */
async function runOnce() {
  if (running) {
    logger.warn('Engine cycle still running, skipping.');
    return;
  }
  running = true;
  const t0 = Date.now();
  try {
    const settings = await getEffectiveSettings();
    if (!settings.enabled) {
      logger.info('Engine disabled in settings, skipping cycle.');
      return;
    }
    const pairs = await getPairsToScan();
    logger.info(`Engine scanning ${pairs.length} pairs (min conf ${settings.minConfidence}, min RR ${settings.minRR})`);

    const results = [];
    for (const p of pairs) {
      try {
        const signal = await signalEngine.analyzePair(p.symbol, {
          profile: p.scan_profile || settings.defaultProfile,
          minConfidence: settings.minConfidence,
          minRR: settings.minRR,
        });
        results.push(signal);
        if (signal.tradable) {
          await persistAndBroadcast(signal, settings);
        }
      } catch (e) {
        logger.warn(`Scan ${p.symbol} failed: ${e.message}`);
      }
    }
    lastResults = results;
    lastRun = Date.now();
    const tradable = results.filter((r) => r.tradable).length;
    logger.info(`Engine cycle complete in ${Date.now() - t0}ms. Tradable signals: ${tradable}/${results.length}`);
  } catch (e) {
    logger.error('Engine cycle error:', e.message);
  } finally {
    running = false;
  }
}

/**
 * Persist a tradable signal to MySQL, push it via WebSocket and (optionally) Telegram.
 */
async function persistAndBroadcast(signal, settings) {
  let signalId = null;
  try {
    signalId = await Signals.create({
      ...signal,
      approved: !settings.requireApproval,
      broadcasted: false,
    });
  } catch (e) {
    logger.warn(`Persist signal ${signal.symbol} failed: ${e.message}`);
  }
  const enriched = { ...signal, id: signalId };

  if (broadcaster) {
    try {
      broadcaster({ type: 'signal', payload: enriched });
    } catch (e) {
      logger.warn('Broadcaster error: ' + e.message);
    }
  }

  if (settings.autoBroadcast && (!settings.requireApproval || enriched.approved)) {
    if (telegram.isEnabled()) {
      const r = await telegram.sendSignal(enriched);
      if (signalId) {
        try {
          await Alerts.log(
            signalId,
            'telegram',
            config.telegram.channelId,
            r.ok ? 'sent' : 'failed',
            'Signal broadcast',
            r.error || null
          );
          if (r.ok) await Signals.markBroadcasted(signalId);
        } catch (_) {}
      }
    }
  }
}

/**
 * Tracker - check active signals against live prices to update outcomes.
 */
async function trackOpenSignals() {
  let active = [];
  try {
    active = await Signals.listActive(200);
  } catch (e) {
    return;
  }
  if (!active.length) return;

  // Group by symbol to minimize price requests
  const bySymbol = new Map();
  for (const s of active) {
    if (!bySymbol.has(s.symbol)) bySymbol.set(s.symbol, []);
    bySymbol.get(s.symbol).push(s);
  }

  for (const [symbol, sigs] of bySymbol.entries()) {
    let price;
    try {
      const t = await binance.getPrice(symbol);
      price = parseFloat(t.price);
    } catch (e) {
      continue;
    }
    if (!Number.isFinite(price)) continue;

    for (const s of sigs) {
      const entry = parseFloat(s.entry_price);
      const sl = parseFloat(s.stop_loss);
      const tp1 = parseFloat(s.tp1);
      const tp2 = parseFloat(s.tp2);
      const tp3 = parseFloat(s.tp3);
      let newStatus = null;
      let pnlPct = null;
      let outcome = null;

      if (s.side === 'BUY') {
        if (price <= sl) {
          newStatus = 'sl_hit';
          outcome = 'loss';
          pnlPct = ((sl - entry) / entry) * 100;
        } else if (price >= tp3) {
          newStatus = 'tp3_hit';
          outcome = 'win';
          pnlPct = ((tp3 - entry) / entry) * 100;
        } else if (price >= tp2 && s.status !== 'tp2_hit' && s.status !== 'tp3_hit') {
          newStatus = 'tp2_hit';
        } else if (price >= tp1 && s.status === 'active') {
          newStatus = 'tp1_hit';
        }
      } else {
        // SELL
        if (price >= sl) {
          newStatus = 'sl_hit';
          outcome = 'loss';
          pnlPct = ((entry - sl) / entry) * 100;
        } else if (price <= tp3) {
          newStatus = 'tp3_hit';
          outcome = 'win';
          pnlPct = ((entry - tp3) / entry) * 100;
        } else if (price <= tp2 && s.status !== 'tp2_hit' && s.status !== 'tp3_hit') {
          newStatus = 'tp2_hit';
        } else if (price <= tp1 && s.status === 'active') {
          newStatus = 'tp1_hit';
        }
      }

      if (newStatus && newStatus !== s.status) {
        try {
          const extra = {};
          if (outcome) extra.outcome = outcome;
          if (pnlPct != null) extra.pnlPct = +pnlPct.toFixed(4);
          await Signals.setStatus(s.id, newStatus, extra);
          await SignalUpdates.add(s.id, newStatus, price);
          if (broadcaster) {
            broadcaster({
              type: 'signal_update',
              payload: { id: s.id, symbol, status: newStatus, price, outcome },
            });
          }
        } catch (e) {
          logger.warn('Tracker update failed: ' + e.message);
        }
      }
    }
  }
}

function start() {
  if (timer) return;
  logger.info(`Starting signal engine, interval=${config.engine.intervalMs}ms`);
  // Run once at startup, then on schedule
  runOnce().catch((e) => logger.error('Initial run error:', e.message));
  timer = setInterval(() => {
    runOnce().catch((e) => logger.error('Scheduled run error:', e.message));
  }, config.engine.intervalMs);
  trackerTimer = setInterval(() => {
    trackOpenSignals().catch((e) => logger.warn('Tracker error: ' + e.message));
  }, 30_000);
}

function stop() {
  if (timer) clearInterval(timer);
  if (trackerTimer) clearInterval(trackerTimer);
  timer = null;
  trackerTimer = null;
}

function getStatus() {
  return {
    running,
    lastRun,
    intervalMs: config.engine.intervalMs,
    lastResultsCount: lastResults.length,
    tradableLast: lastResults.filter((r) => r.tradable).length,
  };
}

function getLastResults() {
  return lastResults;
}

module.exports = {
  start,
  stop,
  runOnce,
  trackOpenSignals,
  getStatus,
  getLastResults,
  setBroadcaster,
};
