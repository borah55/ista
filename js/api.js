/**
 * API layer - Binance public API + Fear & Greed + BTC dominance + Telegram.
 * All endpoints used here support CORS, so the browser can talk to them directly.
 *
 * Tiny in-memory cache keeps the live UI snappy without hammering the APIs.
 */
(function () {
  const API = {};

  // ---------- Helpers ----------
  const cache = new Map();
  function getCached(key) {
    const hit = cache.get(key);
    if (!hit) return null;
    if (Date.now() > hit.expires) { cache.delete(key); return null; }
    return hit.value;
  }
  function setCached(key, value, ttlMs) {
    cache.set(key, { value, expires: Date.now() + ttlMs });
  }

  async function fetchJson(url, ttlMs = 0) {
    if (ttlMs > 0) {
      const c = getCached(url);
      if (c) return c;
    }
    const r = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
    const data = await r.json();
    if (ttlMs > 0) setCached(url, data, ttlMs);
    return data;
  }

  // ---------- Binance public API ----------
  // CORS: api.binance.com sends Access-Control-Allow-Origin: * for public endpoints.

  const BASE = 'https://api.binance.com';

  API.getServerTime = () => fetchJson(`${BASE}/api/v3/time`, 5000);

  API.getTicker24h = (symbol) =>
    fetchJson(`${BASE}/api/v3/ticker/24hr` + (symbol ? `?symbol=${symbol}` : ''), 5000);

  API.getPrice = (symbol) =>
    fetchJson(`${BASE}/api/v3/ticker/price` + (symbol ? `?symbol=${symbol}` : ''), 1500);

  API.getOrderBook = (symbol, limit = 100) =>
    fetchJson(`${BASE}/api/v3/depth?symbol=${symbol}&limit=${limit}`, 1500);

  API.getRecentTrades = (symbol, limit = 500) =>
    fetchJson(`${BASE}/api/v3/trades?symbol=${symbol}&limit=${limit}`, 1500);

  // Klines parsed into structured candles
  API.getKlines = async function (symbol, interval = '1h', limit = 200) {
    const url = `${BASE}/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`;
    const ttl = intervalToMs(interval) || 30_000;
    const raw = await fetchJson(url, Math.min(ttl, 30_000));
    return raw.map((c) => ({
      openTime: c[0],
      open: parseFloat(c[1]),
      high: parseFloat(c[2]),
      low:  parseFloat(c[3]),
      close: parseFloat(c[4]),
      volume: parseFloat(c[5]),
      closeTime: c[6],
      quoteVolume: parseFloat(c[7]),
      trades: parseInt(c[8], 10),
      takerBuyBase: parseFloat(c[9]),
      takerBuyQuote: parseFloat(c[10]),
    }));
  };

  function intervalToMs(interval) {
    const m = /^(\d+)([mhdw])$/.exec(interval);
    if (!m) return null;
    const n = parseInt(m[1], 10);
    const unit = m[2];
    const map = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
    return n * (map[unit] || 0);
  }

  // Top gainers / losers / volume leaders across USDT pairs
  API.getMovers = async function (limit = 10, quote = 'USDT') {
    const all = await API.getTicker24h();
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
      .filter((t) => isFinite(t.changePercent) && t.volume > 1_000_000);
    return {
      gainers: [...filtered].sort((a, b) => b.changePercent - a.changePercent).slice(0, limit),
      losers:  [...filtered].sort((a, b) => a.changePercent - b.changePercent).slice(0, limit),
      volumeLeaders: [...filtered].sort((a, b) => b.volume - a.volume).slice(0, limit),
    };
  };

  // Volume-spike scanner
  API.getVolumeSpikes = async function (pairs, interval = '15m', lookback = 30, threshold = 2.5) {
    const out = [];
    for (const symbol of pairs) {
      try {
        const k = await API.getKlines(symbol, interval, lookback + 1);
        if (k.length < lookback + 1) continue;
        const last = k[k.length - 1];
        const prev = k.slice(0, -1);
        const avg = prev.reduce((s, c) => s + c.volume, 0) / prev.length;
        if (avg <= 0) continue;
        const ratio = last.volume / avg;
        if (ratio >= threshold) {
          out.push({
            symbol,
            ratio: +ratio.toFixed(2),
            lastVolume: last.volume,
            avgVolume: +avg.toFixed(4),
            price: last.close,
            direction: last.close >= last.open ? 'BUY' : 'SELL',
          });
        }
      } catch (_) {}
    }
    return out.sort((a, b) => b.ratio - a.ratio);
  };

  // Whale tracker - large recent trades
  API.getWhaleTrades = async function (symbol, thresholdQuote = 250_000, limit = 500) {
    const trades = await API.getRecentTrades(symbol, limit);
    return trades
      .map((t) => {
        const price = parseFloat(t.price);
        const qty = parseFloat(t.qty);
        const quoteValue = price * qty;
        return {
          id: t.id,
          time: t.time,
          price, qty, quoteValue,
          side: t.isBuyerMaker ? 'SELL' : 'BUY',
        };
      })
      .filter((t) => t.quoteValue >= thresholdQuote)
      .sort((a, b) => b.quoteValue - a.quoteValue);
  };

  // Heatmap
  API.getHeatmap = async function () {
    const all = await API.getTicker24h();
    return all
      .filter((t) => t.symbol.endsWith('USDT'))
      .map((t) => ({
        symbol: t.symbol,
        base: t.symbol.replace('USDT', ''),
        price: parseFloat(t.lastPrice),
        changePercent: parseFloat(t.priceChangePercent),
        volume: parseFloat(t.quoteVolume),
      }))
      .filter((t) => isFinite(t.changePercent) && t.volume > 5_000_000)
      .sort((a, b) => b.volume - a.volume)
      .slice(0, 80);
  };

  // ---------- Fear & Greed (alternative.me) ----------
  API.getFearGreed = async function (limit = 7) {
    try {
      const data = await fetchJson(
        `https://api.alternative.me/fng/?limit=${limit}&format=json`,
        5 * 60_000
      );
      const list = (data?.data || []).map((d) => ({
        value: parseInt(d.value, 10),
        classification: d.value_classification,
        timestamp: parseInt(d.timestamp, 10) * 1000,
      }));
      return { current: list[0] || null, history: list, fetchedAt: Date.now() };
    } catch (e) {
      return { current: null, history: [], error: e.message };
    }
  };

  // ---------- BTC Dominance via CoinGecko global ----------
  API.getDominance = async function () {
    try {
      const data = await fetchJson(
        'https://api.coingecko.com/api/v3/global',
        5 * 60_000
      );
      const d = data?.data || {};
      return {
        btc: d.market_cap_percentage?.btc ?? null,
        eth: d.market_cap_percentage?.eth ?? null,
        totalMarketCapUsd: d.total_market_cap?.usd ?? null,
        totalVolumeUsd: d.total_volume?.usd ?? null,
        marketCapChange24hPct: d.market_cap_change_percentage_24h_usd ?? null,
        activeCryptos: d.active_cryptocurrencies ?? null,
      };
    } catch (e) {
      return { btc: null, eth: null, error: e.message };
    }
  };

  // ---------- Telegram (optional, browser-direct) ----------
  // Yes, sending from the browser exposes the bot token. This is a personal
  // tool, so the user sets their own bot token in Settings and it stays in
  // their localStorage. For production / multi-user, use a backend.
  API.sendTelegram = async function (token, chatId, text) {
    if (!token || !chatId) throw new Error('Telegram not configured');
    const url = `https://api.telegram.org/bot${token}/sendMessage`;
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'Markdown',
        disable_web_page_preview: true,
      }),
    });
    const data = await r.json();
    if (!data.ok) throw new Error(data.description || 'Telegram error');
    return data;
  };

  API.formatSignalForTelegram = function (s) {
    return [
      `*ISTA SIGNAL* - ${s.symbol} (${s.profile})`,
      `*Direction:* ${s.side}`,
      `*Strength:* ${s.strength}  *Confidence:* ${s.confidence}%`,
      `*Entry:* \`${s.entryPrice}\``,
      `*Stop Loss:* \`${s.stopLoss}\``,
      `*TP1:* \`${s.takeProfit.tp1}\``,
      `*TP2:* \`${s.takeProfit.tp2}\``,
      `*TP3:* \`${s.takeProfit.tp3}\``,
      `*RR:* ${s.riskReward}`,
      `*Market:* ${s.condition?.condition || 'n/a'}`,
      s.factors?.length ? `*Confluence:* ${s.factors.slice(0, 5).join(', ')}` : '',
      '',
      '_Educational use only. Not financial advice._',
    ].filter(Boolean).join('\n');
  };

  window.API = API;
})();
