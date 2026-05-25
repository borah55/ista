'use strict';

const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const { apiLimiter } = require('../middleware/rateLimit');
const { Settings, Users, Pairs, Signals } = require('../database/models');
const engineRunner = require('../engine/engineRunner');
const { sanitizeSymbol, sanitizeProfile, bad } = require('../middleware/validation');

const router = express.Router();
router.use(apiLimiter, requireAuth, requireRole('admin'));

// ----------------- Settings ------------------
router.get('/settings', async (_req, res) => {
  const all = await Settings.getAll();
  res.json(all);
});

router.put('/settings', async (req, res) => {
  const updates = req.body || {};
  const allowed = [
    'engine_enabled',
    'engine_min_confidence',
    'engine_min_rr',
    'engine_auto_broadcast',
    'engine_require_approval',
    'risk_per_trade_pct',
    'telegram_enabled',
    'default_profile',
  ];
  for (const k of allowed) {
    if (updates[k] !== undefined) {
      await Settings.set(k, String(updates[k]));
    }
  }
  res.json({ ok: true, settings: await Settings.getAll() });
});

// ----------------- Users ------------------
router.get('/users', async (req, res) => {
  const limit = Math.min(500, parseInt(req.query.limit || '100', 10));
  const offset = Math.max(0, parseInt(req.query.offset || '0', 10));
  const users = await Users.list({ limit, offset });
  res.json(users);
});

router.put('/users/:id/role', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const { role } = req.body || {};
  if (!['admin', 'user', 'viewer'].includes(role)) return bad(res, 'Invalid role');
  if (id === req.user.id && role !== 'admin') {
    return bad(res, 'You cannot demote yourself.');
  }
  await Users.setRole(id, role);
  res.json({ ok: true });
});

router.put('/users/:id/status', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const { status } = req.body || {};
  if (!['active', 'suspended', 'pending'].includes(status)) return bad(res, 'Invalid status');
  if (id === req.user.id && status !== 'active') {
    return bad(res, 'You cannot suspend yourself.');
  }
  await Users.setStatus(id, status);
  res.json({ ok: true });
});

// ----------------- Trading pairs ------------------
router.get('/pairs', async (_req, res) => {
  const pairs = await Pairs.listAll();
  res.json(pairs);
});

router.post('/pairs', async (req, res) => {
  const symbol = sanitizeSymbol(req.body?.symbol);
  if (!symbol) return bad(res, 'Invalid symbol');
  const profile = sanitizeProfile(req.body?.profile || 'intraday');
  const enabled = req.body?.enabled !== false;
  const priority = Math.max(1, Math.min(10, parseInt(req.body?.priority || '5', 10)));
  const base = (req.body?.base || symbol.replace(/USDT$|USDC$|BUSD$|BTC$|ETH$|EUR$/i, '')).toUpperCase();
  const quote = (req.body?.quote || symbol.slice(base.length)).toUpperCase();
  await Pairs.upsert({ symbol, base, quote, enabled: enabled ? 1 : 0, profile, priority });
  res.json({ ok: true });
});

router.put('/pairs/:symbol/toggle', async (req, res) => {
  const symbol = sanitizeSymbol(req.params.symbol);
  if (!symbol) return bad(res, 'Invalid symbol');
  await Pairs.setEnabled(symbol, !!req.body?.enabled);
  res.json({ ok: true });
});

router.delete('/pairs/:symbol', async (req, res) => {
  const symbol = sanitizeSymbol(req.params.symbol);
  if (!symbol) return bad(res, 'Invalid symbol');
  await Pairs.remove(symbol);
  res.json({ ok: true });
});

// ----------------- Engine controls ------------------
router.get('/engine/status', (_req, res) => {
  res.json(engineRunner.getStatus());
});

router.post('/engine/run', async (_req, res) => {
  // Fire and forget
  engineRunner.runOnce().catch(() => {});
  res.json({ ok: true, message: 'Engine cycle triggered.' });
});

router.post('/engine/start', (_req, res) => {
  engineRunner.start();
  res.json({ ok: true });
});

router.post('/engine/stop', (_req, res) => {
  engineRunner.stop();
  res.json({ ok: true });
});

// ----------------- Analytics dashboard ------------------
router.get('/analytics', async (req, res) => {
  const days = Math.min(365, parseInt(req.query.days || '30', 10));
  const stats = await Signals.stats({ days });
  res.json(stats);
});

module.exports = router;
