'use strict';

/**
 * Walk-forward backtester.
 *
 * Iterates historical candles, slides a window across them, runs the
 * single-timeframe scoring engine, and simulates the trade until either
 * SL or TP3 is hit. Returns aggregate metrics + per-trade details.
 */

const { scoreTimeframe } = require('../analysis/scorer');
const binance = require('../services/binanceService');

function simulateTrade(side, entry, sl, tp1, tp2, tp3, candles, startIdx, maxBars = 100) {
  for (let i = startIdx; i < Math.min(candles.length, startIdx + maxBars); i++) {
    const c = candles[i];
    if (side === 'BUY') {
      if (c.low <= sl) return { exit: sl, pnlPct: ((sl - entry) / entry) * 100, outcome: 'loss', barsHeld: i - startIdx, hit: 'SL' };
      if (c.high >= tp3) return { exit: tp3, pnlPct: ((tp3 - entry) / entry) * 100, outcome: 'win', barsHeld: i - startIdx, hit: 'TP3' };
      if (c.high >= tp2) return { exit: tp2, pnlPct: ((tp2 - entry) / entry) * 100, outcome: 'win', barsHeld: i - startIdx, hit: 'TP2' };
      if (c.high >= tp1) return { exit: tp1, pnlPct: ((tp1 - entry) / entry) * 100, outcome: 'win', barsHeld: i - startIdx, hit: 'TP1' };
    } else {
      if (c.high >= sl) return { exit: sl, pnlPct: ((entry - sl) / entry) * 100, outcome: 'loss', barsHeld: i - startIdx, hit: 'SL' };
      if (c.low <= tp3) return { exit: tp3, pnlPct: ((entry - tp3) / entry) * 100, outcome: 'win', barsHeld: i - startIdx, hit: 'TP3' };
      if (c.low <= tp2) return { exit: tp2, pnlPct: ((entry - tp2) / entry) * 100, outcome: 'win', barsHeld: i - startIdx, hit: 'TP2' };
      if (c.low <= tp1) return { exit: tp1, pnlPct: ((entry - tp1) / entry) * 100, outcome: 'win', barsHeld: i - startIdx, hit: 'TP1' };
    }
  }
  // Did not hit anything within window
  const last = candles[Math.min(candles.length - 1, startIdx + maxBars - 1)];
  const pnlPct = side === 'BUY' ? ((last.close - entry) / entry) * 100 : ((entry - last.close) / entry) * 100;
  return { exit: last.close, pnlPct, outcome: pnlPct > 0 ? 'win' : pnlPct < 0 ? 'loss' : 'breakeven', barsHeld: maxBars, hit: 'TIMEOUT' };
}

async function run({ symbol, interval = '1h', limit = 1000, minConfidence = 70, minRR = 1.5, cooldownBars = 5 }) {
  const candles = await binance.getKlines(symbol, interval, limit);
  if (candles.length < 200) {
    return { error: 'Not enough candles for backtest.' };
  }

  const trades = [];
  let lastTradeIdx = -cooldownBars - 1;

  for (let i = 100; i < candles.length - 30; i++) {
    if (i - lastTradeIdx < cooldownBars) continue;
    const window = candles.slice(0, i + 1);
    const scored = scoreTimeframe(window);
    const cond = scored.condition;
    if (!cond.tradable) continue;
    if (!scored.side || scored.score < minConfidence) continue;

    const last = window[window.length - 1];
    const atr = scored.indicators.atr || (last.high - last.low);
    const entry = last.close;
    let sl, tp1, tp2, tp3;
    if (scored.side === 'BUY') {
      const protectiveLow = Math.min(...window.slice(-10).map((c) => c.low));
      sl = Math.min(protectiveLow, entry - atr * 1.5);
      const r = entry - sl;
      tp1 = entry + r * 1.5;
      tp2 = entry + r * 2.5;
      tp3 = entry + r * 4;
    } else {
      const protectiveHigh = Math.max(...window.slice(-10).map((c) => c.high));
      sl = Math.max(protectiveHigh, entry + atr * 1.5);
      const r = sl - entry;
      tp1 = entry - r * 1.5;
      tp2 = entry - r * 2.5;
      tp3 = entry - r * 4;
    }
    const risk = Math.abs(entry - sl);
    const reward = Math.abs(tp2 - entry);
    const rr = reward / risk;
    if (!Number.isFinite(rr) || rr < minRR) continue;

    const sim = simulateTrade(scored.side, entry, sl, tp1, tp2, tp3, candles, i + 1);
    trades.push({
      index: i,
      time: last.openTime,
      side: scored.side,
      entry,
      sl,
      tp1,
      tp2,
      tp3,
      rr: +rr.toFixed(2),
      confidence: scored.score,
      condition: cond.condition,
      ...sim,
    });
    lastTradeIdx = i;
  }

  const wins = trades.filter((t) => t.outcome === 'win').length;
  const losses = trades.filter((t) => t.outcome === 'loss').length;
  const breakevens = trades.filter((t) => t.outcome === 'breakeven').length;
  const total = trades.length;
  const winRate = total ? (wins / Math.max(1, wins + losses)) * 100 : 0;
  const avgRR = total ? trades.reduce((s, t) => s + t.rr, 0) / total : 0;
  const netPnlPct = trades.reduce((s, t) => s + t.pnlPct, 0);

  return {
    symbol,
    interval,
    candlesUsed: candles.length,
    totalSignals: total,
    wins,
    losses,
    breakevens,
    winRate: +winRate.toFixed(2),
    avgRR: +avgRR.toFixed(2),
    netPnlPct: +netPnlPct.toFixed(2),
    trades,
  };
}

module.exports = { run };
