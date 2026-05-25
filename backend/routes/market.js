'use strict';

const express = require('express');
const binance = require('../services/binanceService');
const yahoo = require('../services/yahooFinanceService');
const fg = require('../services/fearGreedService');
const dominance = require('../services/btcDominance');
const { sanitizeSymbol, sanitizeInterval, bad } = require('../middleware/validation');
const { apiLimiter } = require('../middleware/rateLimit');

const router = express.Router();
router.use(apiLimiter);

router.get('/ticker', async (req, res) => {
  try {
    const symbol = req.query.symbol ? sanitizeSymbol(req.query.symbol) : null;
    if (req.query.symbol && !symbol) return bad(res, 'Invalid symbol');
    const data = await binance.getTicker24h(symbol);
    res.json(data);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

router.get('/price', async (req, res) => {
  try {
    const symbol = req.query.symbol ? sanitizeSymbol(req.query.symbol) : null;
    if (req.query.symbol && !symbol) return bad(res, 'Invalid symbol');
    const data = await binance.getPrice(symbol);
    res.json(data);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

router.get('/klines', async (req, res) => {
  try {
    const symbol = sanitizeSymbol(req.query.symbol);
    const interval = sanitizeInterval(req.query.interval || '1h');
    const limit = Math.min(1000, Math.max(50, parseInt(req.query.limit || '200', 10)));
    if (!symbol) return bad(res, 'Invalid symbol');
    if (!interval) return bad(res, 'Invalid interval');
    const data = await binance.getKlines(symbol, interval, limit);
    res.json(data);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

router.get('/depth', async (req, res) => {
  try {
    const symbol = sanitizeSymbol(req.query.symbol);
    if (!symbol) return bad(res, 'Invalid symbol');
    const limit = Math.min(500, Math.max(5, parseInt(req.query.limit || '50', 10)));
    const data = await binance.getOrderBook(symbol, limit);
    res.json(data);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

router.get('/movers', async (req, res) => {
  try {
    const limit = Math.min(50, Math.max(5, parseInt(req.query.limit || '10', 10)));
    const data = await binance.getMovers(limit);
    res.json(data);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

router.get('/volume-spikes', async (req, res) => {
  try {
    const interval = sanitizeInterval(req.query.interval || '15m');
    const threshold = Math.max(1.5, parseFloat(req.query.threshold || '2.5'));
    const pairs = (req.query.pairs ? String(req.query.pairs).split(',') : [])
      .map(sanitizeSymbol)
      .filter(Boolean);
    let scanList = pairs;
    if (!scanList.length) {
      const movers = await binance.getMovers(15);
      scanList = movers.volumeLeaders.map((m) => m.symbol);
    }
    const data = await binance.getVolumeSpikes(scanList, interval, 30, threshold);
    res.json(data);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

router.get('/whales', async (req, res) => {
  try {
    const symbol = sanitizeSymbol(req.query.symbol || 'BTCUSDT');
    const threshold = Math.max(50_000, parseFloat(req.query.threshold || '250000'));
    if (!symbol) return bad(res, 'Invalid symbol');
    const data = await binance.getWhaleTrades(symbol, threshold);
    res.json(data);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

router.get('/macro', async (_req, res) => {
  try {
    const data = await yahoo.getMacroSnapshot();
    res.json(data);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

router.get('/yahoo/quote', async (req, res) => {
  try {
    const symbol = String(req.query.symbol || '').trim();
    if (!symbol || symbol.length > 32) return bad(res, 'Invalid symbol');
    const data = await yahoo.getQuote(symbol);
    res.json(data);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

router.get('/yahoo/chart', async (req, res) => {
  try {
    const symbol = String(req.query.symbol || '').trim();
    const range = String(req.query.range || '1mo');
    const interval = String(req.query.interval || '1d');
    if (!symbol || symbol.length > 32) return bad(res, 'Invalid symbol');
    const data = await yahoo.getChart(symbol, range, interval);
    res.json(data);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

router.get('/fear-greed', async (_req, res) => {
  try {
    const data = await fg.getFearGreed();
    res.json(data);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

router.get('/dominance', async (_req, res) => {
  try {
    const data = await dominance.getBtcDominance();
    res.json(data);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

/**
 * Heatmap data for the dashboard (top USDT pairs, change %, volume).
 */
router.get('/heatmap', async (_req, res) => {
  try {
    const all = await binance.getTicker24h();
    const top = all
      .filter((t) => t.symbol.endsWith('USDT'))
      .map((t) => ({
        symbol: t.symbol,
        base: t.symbol.replace('USDT', ''),
        price: parseFloat(t.lastPrice),
        changePercent: parseFloat(t.priceChangePercent),
        volume: parseFloat(t.quoteVolume),
      }))
      .filter((t) => Number.isFinite(t.changePercent) && t.volume > 5_000_000)
      .sort((a, b) => b.volume - a.volume)
      .slice(0, 80);
    res.json(top);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

module.exports = router;
