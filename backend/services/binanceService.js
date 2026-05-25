'use strict';

/**
 * Binance Free Public API integration.
 * Uses no auth (public endpoints) by default.
 * Docs: https://binance-docs.github.io/apidocs/spot/en/
 */

const axios = require('axios');
const config = require('../config/config');
const logger = require('../utils/logger');

const http = axios.create({
  baseURL: config.binance.base,
  timeout: 15000,
  headers: { 'User-Agent': 'ISTA-Signal-Bot/1.0' },
});

// Simple in-memory cache to avoid hammering the API
const cache = new Map();
function setCache(key, value, ttlMs) {
  cache.set(key, { value, expires: Date.now() + ttlMs });
}
function getCache(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expires) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

async function safeGet(path, params = {}, ttlMs = 0) {
  const key = path + ':' + JSON.stringify(params);
  if (ttlMs > 0) {
    const cached = getCache(key);
    if (cached) return cached;
  }
  try {
    const { data } = await http.get(path, { params });
    if (ttlMs > 0) setCache(key, data, ttlMs);
    return data;
  } catch (err) {
    const status = err.response?.status;
    const msg = err.response?.data?.msg || err.message;
    logger.warn(`Binance ${path} failed (${status}): ${msg}`);
    throw new Error(`Binance API error: ${msg}`);
  }
}

/**
 * Server time - useful for sync checks
 */
async function getServerTime() {
  return safeGet('/api/v3/time', {}, 5000);
}

/**
 * Exchange info - tradable symbols
 */
async function getExchangeInfo() {
  return safeGet('/api/v3/exchangeInfo', {}, 60_000);
}

/**
 * 24h ticker for a symbol or all
 */
async function getTicker24h(symbol) {
  const params = symbol ? { symbol } : {};
  return safeGet('/api/v3/ticker/24hr', params, 5000);
}

/**
 * Latest price for a symbol or all
 */
async function getPrice(symbol) {
  const params = symbol ? { symbol } : {};
  return safeGet('/api/v3/ticker/price', params, 2000);
}

/**
 * Order book depth
 */
async function getOrderBook(symbol, limit = 100) {
  return safeGet('/api/v3/depth', { symbol, limit }, 1500);
}

/**
 * Recent trades
 */
async function getRecentTrades(symbol, limit = 500) {
  return safeGet('/api/v3/trades', { symbol, limit }, 1500);
}

/**
 * Klines / Candlesticks.
 * Returns array of objects: { openTime, open, high, low, close, volume,
 *   closeTime, quoteVolume, trades, takerBuyBase, takerBuyQuote }
 */
async function getKlines(symbol, interval = '1h', limit = 200) {
  const raw = await safeGet(
    '/api/v3/klines',
    { symbol, interval, limit },
    Math.min(30_000, intervalToMs(interval) || 30_000)
  );
  return raw.map((c) => ({
    openTime: c[0],
    open: parseFloat(c[1]),
    high: parseFloat(c[2]),
    low: parseFloat(c[3]),
    close: parseFloat(c[4]),
    volume: parseFloat(c[5]),
    closeTime: c[6],
    quoteVolume: parseFloat(c[7]),
    trades: parseInt(c[8], 10),
    takerBuyBase: parseFloat(c[9]),
    takerBuyQuote: parseFloat(c[10]),
  }));
}

function intervalToMs(interval) {
  const m = /^(\d+)([mhdw])$/.exec(interval);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  const unit = m[2];
  const map = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
  return n * (map[unit] || 0);
}

/**
 * Top gainers/losers across all USDT pairs
 */
async function getMovers(limit = 10, quote = 'USDT') {
  const all = await getTicker24h();
  const filtered = all
    .filter((t) => t.symbol.endsWith(quote))
    .map((t) => ({
      symbol: t.symbol,
      price: parseFloat(t.lastPrice),
      change: parseFloat(t.priceChange),
      changePercent: parseFloat(t.priceChangePercent),
      volume: parseFloat(t.quoteVolume),
      high: parseFloat(t.highPrice),
      low: parseFloat(t.lowPrice),
    }))
    .filter((t) => Number.isFinite(t.changePercent) && t.volume > 1_000_000);

  const gainers = [...filtered]
    .sort((a, b) => b.changePercent - a.changePercent)
    .slice(0, limit);
  const losers = [...filtered]
    .sort((a, b) => a.changePercent - b.changePercent)
    .slice(0, limit);
  const volumeLeaders = [...filtered]
    .sort((a, b) => b.volume - a.volume)
    .slice(0, limit);

  return { gainers, losers, volumeLeaders };
}

/**
 * Volume spike scanner.
 * Compares last candle volume against the rolling average of the last N.
 */
async function getVolumeSpikes(pairs, interval = '15m', lookback = 30, threshold = 2.5) {
  const results = [];
  for (const symbol of pairs) {
    try {
      const k = await getKlines(symbol, interval, lookback + 1);
      if (k.length < lookback + 1) continue;
      const last = k[k.length - 1];
      const prev = k.slice(0, -1);
      const avgVol = prev.reduce((s, c) => s + c.volume, 0) / prev.length;
      if (avgVol <= 0) continue;
      const ratio = last.volume / avgVol;
      if (ratio >= threshold) {
        results.push({
          symbol,
          ratio: +ratio.toFixed(2),
          lastVolume: last.volume,
          avgVolume: +avgVol.toFixed(4),
          price: last.close,
          direction: last.close >= last.open ? 'BUY' : 'SELL',
        });
      }
    } catch (e) {
      // ignore individual errors
    }
  }
  return results.sort((a, b) => b.ratio - a.ratio);
}

/**
 * Whale movement tracker - looks for large trades in recent trades.
 * thresholdQuote = USDT-equivalent value above which we consider it "whale".
 */
async function getWhaleTrades(symbol, thresholdQuote = 250_000, limit = 500) {
  const trades = await getRecentTrades(symbol, limit);
  return trades
    .map((t) => {
      const price = parseFloat(t.price);
      const qty = parseFloat(t.qty);
      const quoteValue = price * qty;
      return {
        id: t.id,
        time: t.time,
        price,
        qty,
        quoteValue,
        side: t.isBuyerMaker ? 'SELL' : 'BUY',
      };
    })
    .filter((t) => t.quoteValue >= thresholdQuote)
    .sort((a, b) => b.quoteValue - a.quoteValue);
}

module.exports = {
  getServerTime,
  getExchangeInfo,
  getTicker24h,
  getPrice,
  getOrderBook,
  getRecentTrades,
  getKlines,
  getMovers,
  getVolumeSpikes,
  getWhaleTrades,
};
