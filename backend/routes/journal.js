'use strict';

const express = require('express');
const { Journal } = require('../database/models');
const { requireAuth } = require('../middleware/auth');
const { apiLimiter } = require('../middleware/rateLimit');
const { sanitizeSymbol, bad } = require('../middleware/validation');

const router = express.Router();
router.use(apiLimiter, requireAuth);

router.get('/', async (req, res) => {
  const limit = Math.min(500, parseInt(req.query.limit || '100', 10));
  const trades = await Journal.listForUser(req.user.id, limit);
  res.json(trades);
});

router.post('/', async (req, res) => {
  const t = req.body || {};
  const symbol = sanitizeSymbol(t.symbol);
  if (!symbol) return bad(res, 'Invalid symbol');
  if (!['BUY', 'SELL'].includes(t.side)) return bad(res, 'Invalid side');
  const entry = parseFloat(t.entry_price);
  if (!Number.isFinite(entry) || entry <= 0) return bad(res, 'Invalid entry price');

  const id = await Journal.create(req.user.id, {
    signal_id: t.signal_id ? parseInt(t.signal_id, 10) : null,
    symbol,
    side: t.side,
    entry_price: entry,
    exit_price: t.exit_price !== undefined ? parseFloat(t.exit_price) : null,
    size: t.size !== undefined ? parseFloat(t.size) : null,
    stop_loss: t.stop_loss !== undefined ? parseFloat(t.stop_loss) : null,
    take_profit: t.take_profit !== undefined ? parseFloat(t.take_profit) : null,
    outcome: ['open', 'win', 'loss', 'breakeven', 'cancelled'].includes(t.outcome) ? t.outcome : 'open',
    pnl: t.pnl !== undefined ? parseFloat(t.pnl) : null,
    pnl_pct: t.pnl_pct !== undefined ? parseFloat(t.pnl_pct) : null,
    notes: t.notes ? String(t.notes).slice(0, 2000) : null,
  });
  res.json({ ok: true, id });
});

router.put('/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id)) return bad(res, 'Invalid id');
  const t = req.body || {};
  const fields = {};
  ['exit_price', 'size', 'stop_loss', 'take_profit', 'pnl', 'pnl_pct'].forEach((k) => {
    if (t[k] !== undefined) fields[k] = parseFloat(t[k]);
  });
  if (t.outcome && ['open', 'win', 'loss', 'breakeven', 'cancelled'].includes(t.outcome)) {
    fields.outcome = t.outcome;
  }
  if (t.notes !== undefined) fields.notes = t.notes ? String(t.notes).slice(0, 2000) : null;
  await Journal.update(id, req.user.id, fields);
  res.json({ ok: true });
});

router.delete('/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id)) return bad(res, 'Invalid id');
  await Journal.remove(id, req.user.id);
  res.json({ ok: true });
});

module.exports = router;
