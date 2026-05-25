'use strict';

/**
 * Single-timeframe scorer. Pure-function: given an array of candles
 * it produces a side / confidence score with no external I/O.
 *
 * Used by both the live engine and the backtester.
 */

const ind = require('./indicators');
const smc = require('./smcAnalyzer');
const market = require('./marketCondition');

function scoreTimeframe(candles) {
  const closes = candles.map((c) => c.close);
  const analysis = smc.analyze(candles);
  const cond = market.detect(candles);

  const last = candles[candles.length - 1];
  const rsi = ind.last(ind.rsi(closes, 14));
  const macd = ind.macd(closes, 12, 26, 9);
  const macdH = ind.last(macd.histogram);
  const ema20 = ind.last(ind.ema(closes, 20));
  const ema50 = ind.last(ind.ema(closes, 50));
  const atr = ind.last(ind.atr(candles, 14));

  const factors = [];
  let bullScore = 0;
  let bearScore = 0;

  // 1. Market structure
  if (analysis.structure.trend === 'BULLISH') {
    bullScore += 18;
    factors.push({ name: 'Bullish market structure (HH/HL)', side: 'BUY', weight: 18 });
  } else if (analysis.structure.trend === 'WEAK_BULLISH') {
    bullScore += 10;
    factors.push({ name: 'Weak bullish structure', side: 'BUY', weight: 10 });
  } else if (analysis.structure.trend === 'BEARISH') {
    bearScore += 18;
    factors.push({ name: 'Bearish market structure (LH/LL)', side: 'SELL', weight: 18 });
  } else if (analysis.structure.trend === 'WEAK_BEARISH') {
    bearScore += 10;
    factors.push({ name: 'Weak bearish structure', side: 'SELL', weight: 10 });
  }

  // 2. BOS / CHoCH events
  for (const ev of analysis.events) {
    const boost = ev.type === 'CHoCH' ? 18 : 12;
    if (ev.direction === 'BULLISH') {
      bullScore += boost;
      factors.push({ name: `${ev.type} bullish`, side: 'BUY', weight: boost });
    } else {
      bearScore += boost;
      factors.push({ name: `${ev.type} bearish`, side: 'SELL', weight: boost });
    }
  }

  // 3. Order Blocks
  const nearestBullOB = analysis.orderBlocks
    .filter((b) => b.type === 'BULLISH_OB' && !b.mitigated)
    .filter((b) => last.low <= b.top * 1.005)
    .sort((a, b) => b.index - a.index)[0];
  const nearestBearOB = analysis.orderBlocks
    .filter((b) => b.type === 'BEARISH_OB' && !b.mitigated)
    .filter((b) => last.high >= b.bottom * 0.995)
    .sort((a, b) => b.index - a.index)[0];
  if (nearestBullOB) {
    bullScore += 14;
    factors.push({ name: 'Price retest of bullish order block', side: 'BUY', weight: 14 });
  }
  if (nearestBearOB) {
    bearScore += 14;
    factors.push({ name: 'Price retest of bearish order block', side: 'SELL', weight: 14 });
  }

  // 4. FVGs
  const activeBullFVG = analysis.fvgs.find(
    (f) => f.type === 'BULLISH_FVG' && !f.filled && last.low <= f.top && last.close >= f.bottom
  );
  const activeBearFVG = analysis.fvgs.find(
    (f) => f.type === 'BEARISH_FVG' && !f.filled && last.high >= f.bottom && last.close <= f.top
  );
  if (activeBullFVG) {
    bullScore += 10;
    factors.push({ name: 'Active bullish FVG', side: 'BUY', weight: 10 });
  }
  if (activeBearFVG) {
    bearScore += 10;
    factors.push({ name: 'Active bearish FVG', side: 'SELL', weight: 10 });
  }

  // 5. Liquidity sweeps
  const recentSweep = analysis.sweeps[0];
  if (recentSweep && candles.length - recentSweep.index <= 3) {
    if (recentSweep.direction === 'BULLISH') {
      bullScore += 16;
      factors.push({ name: 'Recent low-side liquidity sweep', side: 'BUY', weight: 16 });
    } else {
      bearScore += 16;
      factors.push({ name: 'Recent high-side liquidity sweep', side: 'SELL', weight: 16 });
    }
  }

  // 6. Candle patterns
  for (const p of analysis.patterns) {
    if (p.direction === 'BULLISH') {
      bullScore += 5;
      factors.push({ name: `Pattern: ${p.name}`, side: 'BUY', weight: 5 });
    } else if (p.direction === 'BEARISH') {
      bearScore += 5;
      factors.push({ name: `Pattern: ${p.name}`, side: 'SELL', weight: 5 });
    }
  }

  // 7. Volume confirmation
  if (analysis.volume.confirmed) {
    if (last.close > last.open) {
      bullScore += 8;
      factors.push({
        name: `Volume confirmed (${analysis.volume.ratio}x avg) on bullish candle`,
        side: 'BUY',
        weight: 8,
      });
    } else {
      bearScore += 8;
      factors.push({
        name: `Volume confirmed (${analysis.volume.ratio}x avg) on bearish candle`,
        side: 'SELL',
        weight: 8,
      });
    }
  }

  // 8. RSI momentum
  if (rsi != null) {
    if (rsi < 32) {
      bullScore += 6;
      factors.push({ name: `RSI oversold (${rsi.toFixed(1)})`, side: 'BUY', weight: 6 });
    } else if (rsi > 68) {
      bearScore += 6;
      factors.push({ name: `RSI overbought (${rsi.toFixed(1)})`, side: 'SELL', weight: 6 });
    } else if (rsi >= 50 && rsi <= 65) {
      bullScore += 3;
    } else if (rsi <= 50 && rsi >= 35) {
      bearScore += 3;
    }
  }

  // 9. MACD histogram
  if (macdH != null) {
    if (macdH > 0) bullScore += 4;
    else if (macdH < 0) bearScore += 4;
  }

  // 10. EMA alignment
  if (ema20 != null && ema50 != null) {
    if (ema20 > ema50 && last.close > ema20) {
      bullScore += 5;
      factors.push({ name: 'Price above EMA20>EMA50', side: 'BUY', weight: 5 });
    }
    if (ema20 < ema50 && last.close < ema20) {
      bearScore += 5;
      factors.push({ name: 'Price below EMA20<EMA50', side: 'SELL', weight: 5 });
    }
  }

  const cap = (n) => Math.max(0, Math.min(100, n));
  const finalBull = cap(bullScore);
  const finalBear = cap(bearScore);

  let side = null;
  let score = 0;
  if (finalBull > finalBear && finalBull > 0) {
    side = 'BUY';
    score = finalBull;
  } else if (finalBear > finalBull && finalBear > 0) {
    side = 'SELL';
    score = finalBear;
  }

  return {
    side,
    score,
    bullScore: finalBull,
    bearScore: finalBear,
    factors,
    analysis,
    indicators: { rsi, macdHist: macdH, ema20, ema50, atr },
    condition: cond,
    lastPrice: last.close,
  };
}

module.exports = { scoreTimeframe };
