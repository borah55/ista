'use strict';

const express = require('express');
const backtest = require('../engine/backtest');
const { Backtests } = require('../database/models');
const { requireAuth } = require('../middleware/auth');
const { heavyLimiter, apiLimiter } = require('../middleware/rateLimit');
const { sanitizeSymbol, sanitizeInterval, bad } = require('../middleware/validation');

const router = express.Router();

router.post('/run', heavyLimiter, requireAuth, async (req, res) => {
  try {
    const symbol = sanitizeSymbol(req.body?.symbol);
    const interval = sanitizeInterval(req.body?.interval || '1h');
    const limit = Math.min(1500, Math.max(200, parseInt(req.body?.limit || '1000', 10)));
    const minConf = Math.max(40, Math.min(95, parseInt(req.body?.minConfidence || '70', 10)));
    const minRR = Math.max(1, Math.min(10, parseFloat(req.body?.minRR || '1.5')));
    if (!symbol) return bad(res, 'Invalid symbol');
    if (!interval) return bad(res, 'Invalid interval');

    const result = await backtest.run({ symbol, interval, limit, minConfidence: minConf, minRR });
    if (result.error) return res.status(400).json(result);

    let id = null;
    try {
      id = await Backtests.create(req.user.id, {
        symbol: result.symbol,
        interval: result.interval,
        candlesUsed: result.candlesUsed,
        totalSignals: result.totalSignals,
        wins: result.wins,
        losses: result.losses,
        breakevens: result.breakevens,
        winRate: result.winRate,
        avgRR: result.avgRR,
        netPnlPct: result.netPnlPct,
        details: { trades: result.trades.slice(-100) }, // cap stored detail
      });
    } catch (_) {}
    res.json({ id, ...result });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.get('/history', apiLimiter, requireAuth, async (req, res) => {
  const list = await Backtests.listForUser(req.user.id, 50);
  res.json(list);
});

router.get('/:id', apiLimiter, requireAuth, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const b = await Backtests.findById(id, req.user.id);
  if (!b) return res.status(404).json({ error: 'Not found' });
  let details = {};
  try { details = JSON.parse(b.details_json || '{}'); } catch (_) {}
  res.json({ ...b, details });
});

module.exports = router;
