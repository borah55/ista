/**
 * Single-timeframe AI signal scorer.
 *
 * Pure function: takes an array of candles and returns a side
 * (BUY / SELL / null) with a 0-100 score and the list of
 * confluence factors that contributed.
 */
(function () {
  function scoreTimeframe(candles) {
    const ind = window.Indicators;
    const closes = candles.map((c) => c.close);
    const analysis = window.SMC.analyze(candles);
    const cond = window.MarketCondition.detect(candles);

    const last = candles[candles.length - 1];
    const rsi = ind.last(ind.rsi(closes, 14));
    const macd = ind.macd(closes, 12, 26, 9);
    const macdH = ind.last(macd.histogram);
    const ema20 = ind.last(ind.ema(closes, 20));
    const ema50 = ind.last(ind.ema(closes, 50));
    const atr = ind.last(ind.atr(candles, 14));

    const factors = [];
    let bull = 0, bear = 0;

    // 1. Market structure
    if (analysis.structure.trend === 'BULLISH')        { bull += 18; factors.push({ name: 'Bullish market structure (HH/HL)', side: 'BUY', weight: 18 }); }
    else if (analysis.structure.trend === 'WEAK_BULLISH') { bull += 10; factors.push({ name: 'Weak bullish structure', side: 'BUY', weight: 10 }); }
    else if (analysis.structure.trend === 'BEARISH')   { bear += 18; factors.push({ name: 'Bearish market structure (LH/LL)', side: 'SELL', weight: 18 }); }
    else if (analysis.structure.trend === 'WEAK_BEARISH') { bear += 10; factors.push({ name: 'Weak bearish structure', side: 'SELL', weight: 10 }); }

    // 2. BOS / CHoCH events
    for (const ev of analysis.events) {
      const boost = ev.type === 'CHoCH' ? 18 : 12;
      if (ev.direction === 'BULLISH') { bull += boost; factors.push({ name: `${ev.type} bullish`, side: 'BUY', weight: boost }); }
      else                            { bear += boost; factors.push({ name: `${ev.type} bearish`, side: 'SELL', weight: boost }); }
    }

    // 3. Order Blocks
    const nearestBullOB = analysis.orderBlocks
      .filter((b) => b.type === 'BULLISH_OB' && !b.mitigated && last.low <= b.top * 1.005)
      .sort((a, b) => b.index - a.index)[0];
    const nearestBearOB = analysis.orderBlocks
      .filter((b) => b.type === 'BEARISH_OB' && !b.mitigated && last.high >= b.bottom * 0.995)
      .sort((a, b) => b.index - a.index)[0];
    if (nearestBullOB) { bull += 14; factors.push({ name: 'Price retest of bullish order block', side: 'BUY', weight: 14 }); }
    if (nearestBearOB) { bear += 14; factors.push({ name: 'Price retest of bearish order block', side: 'SELL', weight: 14 }); }

    // 4. FVGs
    const activeBullFVG = analysis.fvgs.find((f) => f.type === 'BULLISH_FVG' && !f.filled && last.low <= f.top && last.close >= f.bottom);
    const activeBearFVG = analysis.fvgs.find((f) => f.type === 'BEARISH_FVG' && !f.filled && last.high >= f.bottom && last.close <= f.top);
    if (activeBullFVG) { bull += 10; factors.push({ name: 'Active bullish FVG', side: 'BUY', weight: 10 }); }
    if (activeBearFVG) { bear += 10; factors.push({ name: 'Active bearish FVG', side: 'SELL', weight: 10 }); }

    // 5. Liquidity sweeps
    const recentSweep = analysis.sweeps[0];
    if (recentSweep && candles.length - recentSweep.index <= 3) {
      if (recentSweep.direction === 'BULLISH') { bull += 16; factors.push({ name: 'Recent low-side liquidity sweep', side: 'BUY', weight: 16 }); }
      else                                     { bear += 16; factors.push({ name: 'Recent high-side liquidity sweep', side: 'SELL', weight: 16 }); }
    }

    // 6. Candle patterns
    for (const p of analysis.patterns) {
      if (p.direction === 'BULLISH') { bull += 5; factors.push({ name: 'Pattern: ' + p.name, side: 'BUY', weight: 5 }); }
      else if (p.direction === 'BEARISH') { bear += 5; factors.push({ name: 'Pattern: ' + p.name, side: 'SELL', weight: 5 }); }
    }

    // 7. Volume confirmation
    if (analysis.volume.confirmed) {
      if (last.close > last.open) { bull += 8; factors.push({ name: `Volume confirmed (${analysis.volume.ratio}x avg) on bullish candle`, side: 'BUY', weight: 8 }); }
      else                        { bear += 8; factors.push({ name: `Volume confirmed (${analysis.volume.ratio}x avg) on bearish candle`, side: 'SELL', weight: 8 }); }
    }

    // 8. RSI momentum
    if (rsi != null) {
      if (rsi < 32)        { bull += 6; factors.push({ name: `RSI oversold (${rsi.toFixed(1)})`, side: 'BUY', weight: 6 }); }
      else if (rsi > 68)   { bear += 6; factors.push({ name: `RSI overbought (${rsi.toFixed(1)})`, side: 'SELL', weight: 6 }); }
      else if (rsi >= 50 && rsi <= 65) bull += 3;
      else if (rsi <= 50 && rsi >= 35) bear += 3;
    }

    // 9. MACD histogram
    if (macdH != null) {
      if (macdH > 0) bull += 4;
      else if (macdH < 0) bear += 4;
    }

    // 10. EMA alignment
    if (ema20 != null && ema50 != null) {
      if (ema20 > ema50 && last.close > ema20) { bull += 5; factors.push({ name: 'Price above EMA20>EMA50', side: 'BUY', weight: 5 }); }
      if (ema20 < ema50 && last.close < ema20) { bear += 5; factors.push({ name: 'Price below EMA20<EMA50', side: 'SELL', weight: 5 }); }
    }

    const cap = (n) => Math.max(0, Math.min(100, n));
    const finalBull = cap(bull);
    const finalBear = cap(bear);

    let side = null, score = 0;
    if (finalBull > finalBear && finalBull > 0) { side = 'BUY';  score = finalBull; }
    else if (finalBear > finalBull && finalBear > 0) { side = 'SELL'; score = finalBear; }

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

  window.Scorer = { scoreTimeframe };
})();
