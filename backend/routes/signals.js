'use strict';

const express = require('express');
const signalEngine = require('../analysis/signalEngine');
const { Signals, SignalUpdates, Alerts } = require('../database/models');
const { requireAuth, requireRole, optionalAuth } = require('../middleware/auth');
const { sanitizeSymbol, sanitizeProfile, bad } = require('../middleware/validation');
const { apiLimiter, heavyLimiter } = require('../middleware/rateLimit');
const engineRunner = require('../engine/engineRunner');
const telegram = require('../services/telegramService');

const router = express.Router();

/**
 * GET /api/signals/active - active signals (DB)
 */
router.get('/active', apiLimiter, optionalAuth, async (req, res) => {
  try {
    const limit = Math.min(200, parseInt(req.query.limit || '50', 10));
    const rows = await Signals.listActive(limit);
    res.json(rows.map(normalizeRow));
  } catch (e) {
    // graceful fallback for engine in-memory results
    const fallback = engineRunner.getLastResults().filter((r) => r.tradable);
    res.json(fallback);
  }
});

/**
 * GET /api/signals/recent - last 100 signals (any status)
 */
router.get('/recent', apiLimiter, optionalAuth, async (req, res) => {
  try {
    const limit = Math.min(200, parseInt(req.query.limit || '100', 10));
    const rows = await Signals.listRecent(limit);
    res.json(rows.map(normalizeRow));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /api/signals/symbol/:symbol
 */
router.get('/symbol/:symbol', apiLimiter, async (req, res) => {
  const symbol = sanitizeSymbol(req.params.symbol);
  if (!symbol) return bad(res, 'Invalid symbol');
  try {
    const rows = await Signals.listBySymbol(symbol, 30);
    res.json(rows.map(normalizeRow));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * POST /api/signals/analyze - run analysis on demand for one symbol.
 */
router.post('/analyze', heavyLimiter, async (req, res) => {
  try {
    const symbol = sanitizeSymbol(req.body?.symbol);
    const profile = sanitizeProfile(req.body?.profile || 'intraday');
    if (!symbol) return bad(res, 'Invalid symbol');
    const result = await signalEngine.analyzePair(symbol, { profile });
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /api/signals/:id
 */
router.get('/:id', apiLimiter, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0) return bad(res, 'Invalid id');
  try {
    const sig = await Signals.findById(id);
    if (!sig) return res.status(404).json({ error: 'Not found' });
    const updates = await SignalUpdates.list(id);
    res.json({ signal: normalizeRow(sig), updates });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * POST /api/signals/:id/approve  (admin)
 */
router.post('/:id/approve', requireAuth, requireRole('admin'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0) return bad(res, 'Invalid id');
  try {
    await Signals.approve(id, req.user.id);
    const sig = await Signals.findById(id);
    if (sig && telegram.isEnabled()) {
      const enriched = mapDbToSignal(sig);
      const r = await telegram.sendSignal(enriched);
      await Alerts.log(id, 'telegram', null, r.ok ? 'sent' : 'failed', 'Manual approval', r.error || null);
      if (r.ok) await Signals.markBroadcasted(id);
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * POST /api/signals/:id/reject (admin)
 */
router.post('/:id/reject', requireAuth, requireRole('admin'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  try {
    await Signals.setStatus(id, 'rejected', { outcome: 'cancelled' });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /api/signals/stats/summary - aggregate stats
 */
router.get('/stats/summary', apiLimiter, async (req, res) => {
  try {
    const days = Math.min(365, Math.max(1, parseInt(req.query.days || '30', 10)));
    const stats = await Signals.stats({ days });
    res.json(stats);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

function normalizeRow(r) {
  let factors = [];
  let analysis = {};
  try { factors = JSON.parse(r.factors_json || '[]'); } catch (_) {}
  try { analysis = JSON.parse(r.analysis_json || '{}'); } catch (_) {}
  return {
    id: r.id,
    symbol: r.symbol,
    side: r.side,
    profile: r.profile,
    entryPrice: parseFloat(r.entry_price),
    stopLoss: parseFloat(r.stop_loss),
    takeProfit: { tp1: parseFloat(r.tp1), tp2: parseFloat(r.tp2), tp3: parseFloat(r.tp3) },
    riskReward: parseFloat(r.risk_reward),
    confidence: r.confidence,
    strength: r.strength,
    agreementPct: parseFloat(r.agreement_pct),
    marketCondition: r.market_cond,
    status: r.status,
    outcome: r.outcome,
    pnlPct: r.pnl_pct,
    approved: !!r.approved,
    broadcasted: !!r.broadcasted,
    factors,
    analysis,
    generatedAt: r.generated_at,
    closedAt: r.closed_at,
  };
}

function mapDbToSignal(r) {
  const n = normalizeRow(r);
  return {
    id: n.id,
    symbol: n.symbol,
    side: n.side,
    profile: n.profile,
    entryPrice: n.entryPrice,
    stopLoss: n.stopLoss,
    takeProfit: n.takeProfit,
    riskReward: n.riskReward,
    confidence: n.confidence,
    strength: n.strength,
    agreementPct: n.agreementPct,
    factors: n.factors,
    condition: { condition: n.marketCondition },
  };
}

module.exports = router;
