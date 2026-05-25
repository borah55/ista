/**
 * AI Multi-Timeframe Signal Engine.
 *
 * Pulls candles for 3 timeframes from Binance (entry, mid, HTF),
 * scores each, blends them with HTF weighting, applies fake-breakout
 * and counter-trend filters, then emits a tradable signal with
 * Entry / SL / TP1-3 / RR / Confidence / Strength.
 */
(function () {
  const TIMEFRAMES = {
    scalp:    ['1m', '5m', '15m'],
    intraday: ['15m', '1h', '4h'],
    swing:    ['1h', '4h', '1d'],
  };

  function stripCandles(obj) {
    const out = {};
    for (const k of Object.keys(obj)) {
      if (!obj[k]) continue;
      const v = Object.assign({}, obj[k]);
      delete v.candles;
      out[k] = v;
    }
    return out;
  }

  async function analyzePair(symbol, opts) {
    opts = opts || {};
    const profile = opts.profile || 'intraday';
    const timeframes = TIMEFRAMES[profile] || TIMEFRAMES.intraday;
    const limit = opts.limit || 200;
    const minConf = opts.minConfidence != null ? opts.minConfidence : 70;
    const minRR = opts.minRR != null ? opts.minRR : 1.5;

    const tfData = {};
    await Promise.all(timeframes.map(async (tf) => {
      try {
        const candles = await window.API.getKlines(symbol, tf, limit);
        if (candles.length >= 50) {
          tfData[tf] = window.Scorer.scoreTimeframe(candles);
          tfData[tf].candles = candles;
        }
      } catch (e) {
        console.warn(`MTF ${symbol}@${tf}:`, e.message);
      }
    }));

    if (!Object.keys(tfData).length) {
      return { symbol, error: 'No timeframe data available', tradable: false };
    }

    const entryTf = timeframes[0];
    const htfTf   = timeframes[timeframes.length - 1];
    const midTf   = timeframes[1] || entryTf;
    const entry = tfData[entryTf];
    const htf   = tfData[htfTf];
    const mid   = tfData[midTf];

    // Market-condition gate (HTF)
    if (htf && !htf.condition.tradable) {
      return {
        symbol, profile, timeframes,
        side: null, tradable: false,
        condition: htf.condition,
        reason: htf.condition.reason,
        lastPrice: entry ? entry.lastPrice : null,
        details: stripCandles({ entry, mid, htf }),
        generatedAt: Date.now(),
      };
    }

    if (!entry || !entry.side) {
      return {
        symbol, profile, timeframes,
        side: null, tradable: false,
        reason: 'No clear setup on the entry timeframe.',
        condition: (entry && entry.condition) || (htf && htf.condition),
        lastPrice: entry ? entry.lastPrice : null,
        details: stripCandles({ entry, mid, htf }),
        generatedAt: Date.now(),
      };
    }

    // Confluence
    const sides = [entry, mid, htf].filter(Boolean).map((t) => t.side);
    const agreeCount = sides.filter((s) => s === entry.side).length;
    const agreementPct = (agreeCount / sides.length) * 100;

    const blend =
      entry.score * 0.3 +
      ((mid && mid.score) || entry.score) * 0.3 +
      ((htf && htf.score) || entry.score) * 0.4;
    const confidence = Math.round(blend * 0.7 + agreementPct * 0.3);

    // Counter-trend / fake-breakout filter
    if (htf && (
      (entry.side === 'BUY'  && htf.condition.direction === 'BEARISH') ||
      (entry.side === 'SELL' && htf.condition.direction === 'BULLISH')
    )) {
      return {
        symbol, profile, timeframes,
        side: null, tradable: false,
        confidence: 0,
        reason: `Counter-trend setup vs HTF (${htf.condition.condition}). Filtered out as likely fake.`,
        lastPrice: entry.lastPrice,
        details: stripCandles({ entry, mid, htf }),
        generatedAt: Date.now(),
      };
    }

    // Entry / SL / TP construction
    const lastCandle = entry.candles[entry.candles.length - 1];
    const atr = entry.indicators.atr || (lastCandle.high - lastCandle.low);
    const entryPrice = lastCandle.close;
    let stopLoss, tp1, tp2, tp3;
    if (entry.side === 'BUY') {
      const protectiveLow = Math.min.apply(null, entry.candles.slice(-10).map((c) => c.low));
      stopLoss = Math.min(protectiveLow, entryPrice - atr * 1.5);
      const r = entryPrice - stopLoss;
      tp1 = entryPrice + r * 1.5;
      tp2 = entryPrice + r * 2.5;
      tp3 = entryPrice + r * 4;
    } else {
      const protectiveHigh = Math.max.apply(null, entry.candles.slice(-10).map((c) => c.high));
      stopLoss = Math.max(protectiveHigh, entryPrice + atr * 1.5);
      const r = stopLoss - entryPrice;
      tp1 = entryPrice - r * 1.5;
      tp2 = entryPrice - r * 2.5;
      tp3 = entryPrice - r * 4;
    }
    const risk = Math.abs(entryPrice - stopLoss);
    const reward = Math.abs(tp2 - entryPrice);
    const rr = +(reward / risk).toFixed(2);

    let strength = 'WEAK';
    if (confidence >= 85) strength = 'EXTREME';
    else if (confidence >= 75) strength = 'STRONG';
    else if (confidence >= 65) strength = 'MODERATE';

    const factorList = Array.from(new Set(entry.factors.map((f) => f.name)));

    return {
      symbol, profile, timeframes,
      side: entry.side,
      tradable: confidence >= minConf && rr >= minRR,
      entryPrice: +entryPrice.toFixed(8),
      stopLoss:  +stopLoss.toFixed(8),
      takeProfit: { tp1: +tp1.toFixed(8), tp2: +tp2.toFixed(8), tp3: +tp3.toFixed(8) },
      riskReward: rr,
      confidence,
      strength,
      agreementPct: +agreementPct.toFixed(1),
      factors: factorList,
      indicators: entry.indicators,
      structure: entry.analysis.structure,
      events: entry.analysis.events,
      orderBlocks: entry.analysis.orderBlocks.slice(-3),
      fvgs: entry.analysis.fvgs.slice(-3),
      sweeps: entry.analysis.sweeps.slice(0, 2),
      volume: entry.analysis.volume,
      condition: (htf && htf.condition) || entry.condition,
      lastPrice: +entryPrice.toFixed(8),
      reason: `Confluence ${agreementPct.toFixed(0)}%, score ${confidence}, RR ${rr}.`,
      generatedAt: Date.now(),
    };
  }

  // Periodic scanner over multiple pairs.
  let scanTimer = null;
  let trackTimer = null;

  function start(pairs, opts, onSignal, onUpdate) {
    stop();
    const interval = (opts && opts.intervalMs) || 60_000;
    const profile  = (opts && opts.profile)    || 'intraday';
    const minConf  = (opts && opts.minConfidence) || 70;
    const minRR    = (opts && opts.minRR) || 1.5;
    const onScanComplete = (opts && opts.onScanComplete) || null;

    async function runOnce() {
      const results = [];
      for (const symbol of pairs) {
        try {
          const r = await analyzePair(symbol, { profile, minConfidence: minConf, minRR });
          results.push(r);
          if (r.tradable && typeof onSignal === 'function') onSignal(r);
        } catch (e) {
          console.warn('scan ' + symbol + ':', e.message);
        }
      }
      if (typeof onScanComplete === 'function') onScanComplete(results);
    }

    runOnce();
    scanTimer = setInterval(runOnce, interval);
    trackTimer = setInterval(async () => {
      if (typeof onUpdate !== 'function') return;
      const open = window.Storage.listOpenSignals();
      for (const s of open) {
        try {
          const t = await window.API.getPrice(s.symbol);
          const price = parseFloat(t.price);
          if (!isFinite(price)) continue;
          const updated = window.Storage.updateSignalAgainstPrice(s.id, price);
          if (updated && updated.changed) onUpdate(updated.signal);
        } catch (_) {}
      }
    }, 30_000);
  }

  function stop() {
    if (scanTimer) clearInterval(scanTimer);
    if (trackTimer) clearInterval(trackTimer);
    scanTimer = null;
    trackTimer = null;
  }

  function isRunning() { return scanTimer != null; }

  window.Engine = { TIMEFRAMES, analyzePair, start, stop, isRunning };
})();
