'use strict';

/**
 * Market condition detector.
 *
 * Classifies the market into one of:
 *   TRENDING_BULLISH | TRENDING_BEARISH | RANGING | HIGH_VOLATILITY
 *
 * Also returns a sub-state that lets the engine decide whether to trade.
 */

const ind = require('./indicators');

/**
 * Compute Bollinger band width relative to price (volatility proxy)
 */
function bollingerBandwidth(closes) {
  const bb = ind.bollinger(closes, 20, 2);
  const i = closes.length - 1;
  if (bb.upper[i] == null || bb.lower[i] == null || bb.mid[i] == null) return null;
  return ((bb.upper[i] - bb.lower[i]) / bb.mid[i]) * 100;
}

/**
 * Choppiness index style score: 0 = perfectly trending, 100 = pure noise.
 * We approximate it from sum of true range vs net move.
 */
function choppinessIndex(candles, period = 14) {
  if (candles.length < period + 1) return null;
  const slice = candles.slice(-period - 1);
  let sumTR = 0;
  let highest = -Infinity;
  let lowest = Infinity;
  for (let i = 1; i < slice.length; i++) {
    sumTR += ind.trueRange(slice[i], slice[i - 1]);
    if (slice[i].high > highest) highest = slice[i].high;
    if (slice[i].low < lowest) lowest = slice[i].low;
  }
  const range = highest - lowest;
  if (range <= 0 || sumTR <= 0) return 100;
  return Math.max(0, Math.min(100, (Math.log10(sumTR / range) / Math.log10(period)) * 100));
}

/**
 * Detect the overall market condition.
 */
function detect(candles) {
  if (!candles || candles.length < 50) {
    return {
      condition: 'INSUFFICIENT_DATA',
      tradable: false,
      reason: 'Not enough candles to analyze (need at least 50).',
    };
  }

  const closes = candles.map((c) => c.close);
  const ema20 = ind.last(ind.ema(closes, 20));
  const ema50 = ind.last(ind.ema(closes, 50));
  const ema200 = ind.last(ind.ema(closes, 200));
  const adxRes = ind.adx(candles, 14);
  const adxVal = ind.last(adxRes.adx);
  const pdi = ind.last(adxRes.pdi);
  const ndi = ind.last(adxRes.ndi);
  const atrVal = ind.last(ind.atr(candles, 14));
  const lastPrice = closes[closes.length - 1];
  const bbWidth = bollingerBandwidth(closes);
  const chop = choppinessIndex(candles, 14);

  // Heuristic thresholds (tunable later)
  const TRENDING_ADX = 22;
  const HV_BB_WIDTH = 7; // % of price
  const SIDEWAYS_CHOP = 61.8;

  let condition = 'RANGING';
  let tradable = false;
  let direction = 'NEUTRAL';
  let reason = '';

  // High volatility check first (often unsafe)
  if (bbWidth != null && bbWidth >= HV_BB_WIDTH) {
    condition = 'HIGH_VOLATILITY';
    tradable = false;
    reason =
      'Volatility is extreme (BB width ' +
      bbWidth.toFixed(2) +
      '%). Wait for stabilization to avoid liquidation traps.';
  }
  // Strong trend
  else if (adxVal != null && adxVal >= TRENDING_ADX) {
    if (pdi > ndi && lastPrice > ema50 && ema20 > ema50) {
      condition = 'TRENDING_BULLISH';
      direction = 'BULLISH';
      tradable = true;
      reason = `Strong bullish trend (ADX ${adxVal.toFixed(1)}, EMA20>EMA50, +DI>−DI).`;
    } else if (ndi > pdi && lastPrice < ema50 && ema20 < ema50) {
      condition = 'TRENDING_BEARISH';
      direction = 'BEARISH';
      tradable = true;
      reason = `Strong bearish trend (ADX ${adxVal.toFixed(1)}, EMA20<EMA50, −DI>+DI).`;
    } else {
      condition = 'TRANSITIONING';
      tradable = false;
      reason = `ADX is high (${adxVal.toFixed(
        1
      )}) but EMAs and DI disagree - market is transitioning. Wait for confirmation.`;
    }
  }
  // Sideways check
  else if (chop != null && chop >= SIDEWAYS_CHOP) {
    condition = 'SIDEWAYS';
    tradable = false;
    reason = 'NO TRADE ZONE – Market Moving Sideways';
  } else {
    condition = 'RANGING';
    tradable = false;
    reason = 'Market lacks directional conviction. Stand aside.';
  }

  // Override - persistently low volume = no trade even if trending
  const avgVol20 = ind.avgVolume(candles, 20);
  const last10 = candles.slice(-10);
  const avgVol10 = last10.reduce((s, c) => s + c.volume, 0) / last10.length;
  const lowVolume = avgVol20 && avgVol10 < avgVol20 * 0.6;
  if (tradable && lowVolume) {
    tradable = false;
    condition = 'LOW_VOLUME';
    reason = 'NO TRADE ZONE – Volume too low to confirm institutional flow.';
  }

  return {
    condition,
    direction,
    tradable,
    reason,
    metrics: {
      ema20,
      ema50,
      ema200,
      adx: adxVal,
      pdi,
      ndi,
      atr: atrVal,
      bbWidth,
      choppiness: chop,
      avgVol10,
      avgVol20,
      lastPrice,
    },
  };
}

module.exports = { detect, choppinessIndex, bollingerBandwidth };
