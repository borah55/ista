'use strict';

/**
 * Yahoo Finance Free API integration (no key).
 * Used for macro/global market context: SPX, DXY, Gold, BTC dominance via TradingView, etc.
 */

const axios = require('axios');
const config = require('../config/config');
const logger = require('../utils/logger');

const http = axios.create({
  baseURL: config.yahoo.base,
  timeout: 15000,
  headers: {
    'User-Agent':
      'Mozilla/5.0 (compatible; ISTA-Bot/1.0; +https://example.com)',
    Accept: 'application/json',
  },
});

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

async function safeGet(path, params = {}, ttlMs = 30_000) {
  const key = path + ':' + JSON.stringify(params);
  const cached = getCache(key);
  if (cached) return cached;
  try {
    const { data } = await http.get(path, { params });
    setCache(key, data, ttlMs);
    return data;
  } catch (err) {
    logger.warn(`Yahoo ${path} failed: ${err.message}`);
    throw err;
  }
}

/**
 * Quote for a Yahoo symbol (e.g. ^GSPC, DX-Y.NYB, GC=F, BTC-USD)
 */
async function getQuote(symbol) {
  const data = await safeGet('/v7/finance/quote', { symbols: symbol }, 30_000);
  const r = data?.quoteResponse?.result?.[0];
  if (!r) return null;
  return {
    symbol: r.symbol,
    name: r.shortName || r.longName || r.symbol,
    price: r.regularMarketPrice,
    change: r.regularMarketChange,
    changePercent: r.regularMarketChangePercent,
    high: r.regularMarketDayHigh,
    low: r.regularMarketDayLow,
    volume: r.regularMarketVolume,
    marketState: r.marketState,
  };
}

/**
 * Historical chart for Yahoo symbol.
 */
async function getChart(symbol, range = '1mo', interval = '1d') {
  const data = await safeGet(
    `/v8/finance/chart/${encodeURIComponent(symbol)}`,
    { range, interval, includePrePost: false },
    60_000
  );
  const r = data?.chart?.result?.[0];
  if (!r) return [];
  const ts = r.timestamp || [];
  const q = r.indicators?.quote?.[0] || {};
  return ts.map((t, i) => ({
    time: t * 1000,
    open: q.open?.[i],
    high: q.high?.[i],
    low: q.low?.[i],
    close: q.close?.[i],
    volume: q.volume?.[i],
  }));
}

/**
 * Get the macro snapshot - one call returns the most relevant global indicators.
 */
async function getMacroSnapshot() {
  const symbols = [
    { id: 'spx', symbol: '^GSPC', label: 'S&P 500' },
    { id: 'ndx', symbol: '^IXIC', label: 'NASDAQ' },
    { id: 'dxy', symbol: 'DX-Y.NYB', label: 'US Dollar Index' },
    { id: 'gold', symbol: 'GC=F', label: 'Gold Futures' },
    { id: 'oil', symbol: 'CL=F', label: 'Crude Oil' },
    { id: 'vix', symbol: '^VIX', label: 'Volatility Index' },
    { id: 'btc', symbol: 'BTC-USD', label: 'Bitcoin' },
    { id: 'eth', symbol: 'ETH-USD', label: 'Ethereum' },
  ];
  const results = {};
  await Promise.all(
    symbols.map(async (s) => {
      try {
        const q = await getQuote(s.symbol);
        results[s.id] = { ...s, ...q };
      } catch (e) {
        results[s.id] = { ...s, error: e.message };
      }
    })
  );
  return results;
}

module.exports = {
  getQuote,
  getChart,
  getMacroSnapshot,
};
