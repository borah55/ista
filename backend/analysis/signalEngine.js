'use strict';

/**
 * AI Signal Engine.
 *
 * Combines:
 *  - SMC analysis (BOS / CHoCH / OB / FVG / Sweeps)
 *  - Technical indicators (RSI, MACD, EMA, ATR)
 *  - Volume confirmation
 *  - Multi-timeframe confirmation (1m / 5m / 15m / 1H / 4H / 1D)
 *  - Market condition filter (no trade in sideways / low-volume)
 *  - Fake breakout detection
 *
 * Outputs only high-probability institutional setups.
 */

const { scoreTimeframe } = require('./scorer');
const binance = require('../services/binanceService');
const logger = require('../utils/logger');

const TIMEFRAMES = {
  scalp: ['1m', '5m', '15m'],
  intraday: ['15m', '1h', '4h'],
  swing: ['1h', '4h', '1d'],
};

/**
 * Multi-timeframe confirmation.
 * Pulls candles for several timeframes, scores each, and only emits a signal
 * when the higher timeframes agree with the entry timeframe.
 */
async function analyzePair(symbol, opts = {}) {
  const profile = opts.profile || 'intraday';
  const timeframes = TIMEFRAMES[profile] || TIMEFRAMES.intraday;
  const limit = opts.limit || 200;

  const tfData = {};
  await Promise.all(
    timeframes.map(async (tf) => {
      try {
        const candles = await binance.getKlines(symbol, tf, limit);
        if (candles.length >= 50) {
          tfData[tf] = scoreTimeframe(candles);
          tfData[tf].candles = candles;
        }
      } catch (e) {
        logger.warn(`MTF ${symbol}@${tf} error: ${e.message}`);
      }
    })
  );

  const tfsAvailable = Object.keys(tfData);
  if (tfsAvailable.length === 0) {
    return { symbol, error: 'No timeframe data available', tradable: false };
  }

  const entryTf = timeframes[0];
  const htfTf = timeframes[timeframes.length - 1];
  const midTf = timeframes[1] || entryTf;

  const entry = tfData[entryTf];
  const htf = tfData[htfTf];
  const mid = tfData[midTf];

  if (htf && !htf.condition.tradable) {
    return {
      symbol,
      profile,
      timeframes,
      side: null,
      tradable: false,
      condition: htf.condition,
      reason: htf.condition.reason,
      lastPrice: entry?.lastPrice,
      details: stripCandles({ entry, mid, htf }),
      generatedAt: Date.now(),
    };
  }

  if (!entry || !entry.side) {
    return {
      symbol,
      profile,
      timeframes,
      side: null,
      tradable: false,
      reason: 'No clear setup on the entry timeframe.',
      condition: entry?.condition || htf?.condition,
      lastPrice: entry?.lastPrice,
      details: stripCandles({ entry, mid, htf }),
      generatedAt: Date.now(),
    };
  }

  const sides = [entry, mid, htf].filter(Boolean).map((t) => t.side);
  const agreeCount = sides.filter((s) => s === entry.side).length;
  const agreementPct = (agreeCount / sides.length) * 100;

  const blend =
    entry.score * 0.3 + (mid?.score || entry.score) * 0.3 + (htf?.score || entry.score) * 0.4;
  const confidence = Math.round(blend * 0.7 + agreementPct * 0.3);

  if (
    htf &&
    ((entry.side === 'BUY' && htf.condition.direction === 'BEARISH') ||
      (entry.side === 'SELL' && htf.condition.direction === 'BULLISH'))
  ) {
    return {
      symbol,
      profile,
      timeframes,
      side: null,
      tradable: false,
      reason: `Counter-trend setup vs HTF (${htf.condition.condition}). Filtered out as likely fake.`,
      confidence: 0,
      lastPrice: entry.lastPrice,
      details: stripCandles({ entry, mid, htf }),
      generatedAt: Date.now(),
    };
  }

  const lastCandle = entry.candles[entry.candles.length - 1];
  const atr = entry.indicators.atr || lastCandle.high - lastCandle.low;
  const entryPrice = lastCandle.close;

  let stopLoss;
  let tp1;
  let tp2;
  let tp3;
  if (entry.side === 'BUY') {
    const protectiveLow = Math.min(...entry.candles.slice(-10).map((c) => c.low));
    stopLoss = Math.min(protectiveLow, entryPrice - atr * 1.5);
    const risk = entryPrice - stopLoss;
    tp1 = entryPrice + risk * 1.5;
    tp2 = entryPrice + risk * 2.5;
    tp3 = entryPrice + risk * 4;
  } else {
    const protectiveHigh = Math.max(...entry.candles.slice(-10).map((c) => c.high));
    stopLoss = Math.max(protectiveHigh, entryPrice + atr * 1.5);
    const risk = stopLoss - entryPrice;
    tp1 = entryPrice - risk * 1.5;
    tp2 = entryPrice - risk * 2.5;
    tp3 = entryPrice - risk * 4;
  }

  const risk = Math.abs(entryPrice - stopLoss);
  const reward = Math.abs(tp2 - entryPrice);
  const rr = +(reward / risk).toFixed(2);

  let strengthLabel = 'WEAK';
  if (confidence >= 85) strengthLabel = 'EXTREME';
  else if (confidence >= 75) strengthLabel = 'STRONG';
  else if (confidence >= 65) strengthLabel = 'MODERATE';

  const factorList = [...new Set(entry.factors.map((f) => f.name))];

  return {
    symbol,
    profile,
    timeframes,
    side: entry.side,
    tradable: confidence >= (opts.minConfidence || 70) && rr >= (opts.minRR || 1.5),
    entryPrice: +entryPrice.toFixed(8),
    stopLoss: +stopLoss.toFixed(8),
    takeProfit: {
      tp1: +tp1.toFixed(8),
      tp2: +tp2.toFixed(8),
      tp3: +tp3.toFixed(8),
    },
    riskReward: rr,
    confidence,
    strength: strengthLabel,
    agreementPct: +agreementPct.toFixed(1),
    factors: factorList,
    indicators: entry.indicators,
    structure: entry.analysis.structure,
    events: entry.analysis.events,
    orderBlocks: entry.analysis.orderBlocks.slice(-3),
    fvgs: entry.analysis.fvgs.slice(-3),
    sweeps: entry.analysis.sweeps.slice(0, 2),
    volume: entry.analysis.volume,
    condition: htf?.condition || entry.condition,
    lastPrice: +entryPrice.toFixed(8),
    reason: `Confluence ${agreementPct.toFixed(0)}%, score ${confidence}, RR ${rr}.`,
    generatedAt: Date.now(),
  };
}

function stripCandles(obj) {
  const out = {};
  for (const k of Object.keys(obj)) {
    if (!obj[k]) continue;
    const v = { ...obj[k] };
    delete v.candles;
    out[k] = v;
  }
  return out;
}

module.exports = {
  TIMEFRAMES,
  scoreTimeframe,
  analyzePair,
};
