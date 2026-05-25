/**
 * Walk-forward backtester. Pure browser, no backend.
 * Pulls historical candles via Binance and replays the scoring
 * engine bar by bar, simulating each trade until SL or TP is hit.
 */
(function () {
  function simulateTrade(side, entry, sl, tp1, tp2, tp3, candles, startIdx, maxBars) {
    maxBars = maxBars || 100;
    for (let i = startIdx; i < Math.min(candles.length, startIdx + maxBars); i++) {
      const c = candles[i];
      if (side === 'BUY') {
        if (c.low <= sl)  return { exit: sl,  pnlPct: ((sl - entry) / entry) * 100, outcome: 'loss', barsHeld: i - startIdx, hit: 'SL' };
        if (c.high >= tp3) return { exit: tp3, pnlPct: ((tp3 - entry) / entry) * 100, outcome: 'win',  barsHeld: i - startIdx, hit: 'TP3' };
        if (c.high >= tp2) return { exit: tp2, pnlPct: ((tp2 - entry) / entry) * 100, outcome: 'win',  barsHeld: i - startIdx, hit: 'TP2' };
        if (c.high >= tp1) return { exit: tp1, pnlPct: ((tp1 - entry) / entry) * 100, outcome: 'win',  barsHeld: i - startIdx, hit: 'TP1' };
      } else {
        if (c.high >= sl)  return { exit: sl,  pnlPct: ((entry - sl) / entry) * 100, outcome: 'loss', barsHeld: i - startIdx, hit: 'SL' };
        if (c.low <= tp3)  return { exit: tp3, pnlPct: ((entry - tp3) / entry) * 100, outcome: 'win',  barsHeld: i - startIdx, hit: 'TP3' };
        if (c.low <= tp2)  return { exit: tp2, pnlPct: ((entry - tp2) / entry) * 100, outcome: 'win',  barsHeld: i - startIdx, hit: 'TP2' };
        if (c.low <= tp1)  return { exit: tp1, pnlPct: ((entry - tp1) / entry) * 100, outcome: 'win',  barsHeld: i - startIdx, hit: 'TP1' };
      }
    }
    const last = candles[Math.min(candles.length - 1, startIdx + maxBars - 1)];
    const pnlPct = side === 'BUY' ? ((last.close - entry) / entry) * 100 : ((entry - last.close) / entry) * 100;
    return {
      exit: last.close,
      pnlPct,
      outcome: pnlPct > 0 ? 'win' : pnlPct < 0 ? 'loss' : 'breakeven',
      barsHeld: maxBars,
      hit: 'TIMEOUT',
    };
  }

  async function run(opts) {
    const symbol = opts.symbol;
    const interval = opts.interval || '1h';
    const limit = Math.max(200, Math.min(1500, parseInt(opts.limit || 1000, 10)));
    const minConf = parseInt(opts.minConfidence || 70, 10);
    const minRR = parseFloat(opts.minRR || 1.5);
    const cooldownBars = parseInt(opts.cooldownBars || 5, 10);
    const onProgress = opts.onProgress;

    const candles = await window.API.getKlines(symbol, interval, limit);
    if (candles.length < 200) {
      return { error: 'Not enough candles for backtest.' };
    }

    const trades = [];
    let lastTradeIdx = -cooldownBars - 1;
    const total = candles.length - 30 - 100;
    let processed = 0;

    for (let i = 100; i < candles.length - 30; i++) {
      processed++;
      if (onProgress && processed % 50 === 0) onProgress(processed / total);
      if (i - lastTradeIdx < cooldownBars) continue;

      const slice = candles.slice(0, i + 1);
      const scored = window.Scorer.scoreTimeframe(slice);
      const cond = scored.condition;
      if (!cond.tradable) continue;
      if (!scored.side || scored.score < minConf) continue;

      const last = slice[slice.length - 1];
      const atr = scored.indicators.atr || (last.high - last.low);
      const entry = last.close;
      let sl, tp1, tp2, tp3;
      if (scored.side === 'BUY') {
        const protectiveLow = Math.min.apply(null, slice.slice(-10).map((c) => c.low));
        sl = Math.min(protectiveLow, entry - atr * 1.5);
        const r = entry - sl;
        tp1 = entry + r * 1.5; tp2 = entry + r * 2.5; tp3 = entry + r * 4;
      } else {
        const protectiveHigh = Math.max.apply(null, slice.slice(-10).map((c) => c.high));
        sl = Math.max(protectiveHigh, entry + atr * 1.5);
        const r = sl - entry;
        tp1 = entry - r * 1.5; tp2 = entry - r * 2.5; tp3 = entry - r * 4;
      }
      const risk = Math.abs(entry - sl);
      const reward = Math.abs(tp2 - entry);
      const rr = reward / risk;
      if (!isFinite(rr) || rr < minRR) continue;

      const sim = simulateTrade(scored.side, entry, sl, tp1, tp2, tp3, candles, i + 1);
      trades.push(Object.assign({
        index: i, time: last.openTime,
        side: scored.side,
        entry, sl, tp1, tp2, tp3,
        rr: +rr.toFixed(2),
        confidence: scored.score,
        condition: cond.condition,
      }, sim));
      lastTradeIdx = i;
    }

    if (onProgress) onProgress(1);

    const wins = trades.filter((t) => t.outcome === 'win').length;
    const losses = trades.filter((t) => t.outcome === 'loss').length;
    const breakevens = trades.filter((t) => t.outcome === 'breakeven').length;
    const decided = wins + losses;
    const winRate = decided ? (wins / decided) * 100 : 0;
    const avgRR = trades.length ? trades.reduce((s, t) => s + t.rr, 0) / trades.length : 0;
    const netPnlPct = trades.reduce((s, t) => s + t.pnlPct, 0);

    return {
      symbol, interval,
      candlesUsed: candles.length,
      totalSignals: trades.length,
      wins, losses, breakevens,
      winRate: +winRate.toFixed(2),
      avgRR: +avgRR.toFixed(2),
      netPnlPct: +netPnlPct.toFixed(2),
      trades,
    };
  }

  // Hoist - some browsers strict-mode hoists differently; expose first.
  window.Backtest = { run };
})();
