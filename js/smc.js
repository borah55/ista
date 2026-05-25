/**
 * Smart Money Concept analyzer.
 *
 * Detects:
 *   - Market structure (HH/HL/LH/LL)
 *   - Break of Structure (BOS) and Change of Character (CHoCH)
 *   - Bullish / Bearish Order Blocks (with mitigation tracking)
 *   - Fair Value Gaps (FVG)
 *   - Liquidity sweeps (stop-hunt detection)
 *   - Supply / Demand zones
 *   - Volume confirmation
 *   - Candle patterns (engulfing, hammer, shooting star, doji)
 */
(function () {
  const SMC = {};

  function classifyStructure(swings) {
    const { highs, lows } = swings;
    if (highs.length < 2 || lows.length < 2) {
      return { trend: 'UNCLEAR', highs, lows };
    }
    const lastHighs = highs.slice(-3);
    const lastLows = lows.slice(-3);
    const hh = lastHighs.length >= 2 && lastHighs[lastHighs.length - 1].price > lastHighs[lastHighs.length - 2].price;
    const hl = lastLows.length >= 2  && lastLows[lastLows.length - 1].price  > lastLows[lastLows.length - 2].price;
    const lh = lastHighs.length >= 2 && lastHighs[lastHighs.length - 1].price < lastHighs[lastHighs.length - 2].price;
    const ll = lastLows.length >= 2  && lastLows[lastLows.length - 1].price  < lastLows[lastLows.length - 2].price;

    let trend = 'RANGING';
    if (hh && hl) trend = 'BULLISH';
    else if (lh && ll) trend = 'BEARISH';
    else if (hh || hl) trend = 'WEAK_BULLISH';
    else if (lh || ll) trend = 'WEAK_BEARISH';

    return {
      trend,
      higherHighs: hh,
      higherLows: hl,
      lowerHighs: lh,
      lowerLows: ll,
      lastSwingHigh: lastHighs[lastHighs.length - 1],
      lastSwingLow: lastLows[lastLows.length - 1],
      prevSwingHigh: lastHighs[lastHighs.length - 2] || null,
      prevSwingLow: lastLows[lastLows.length - 2] || null,
    };
  }

  function detectBosChoch(candles, structure, lookbackBars = 30) {
    const events = [];
    if (!structure.lastSwingHigh || !structure.lastSwingLow) return events;
    const recent = candles.slice(-lookbackBars);
    const startIdx = candles.length - recent.length;
    const lastHigh = structure.lastSwingHigh.price;
    const lastLow = structure.lastSwingLow.price;
    for (let i = 0; i < recent.length; i++) {
      const c = recent[i];
      const absIdx = startIdx + i;
      if (c.close > lastHigh) {
        events.push({
          type: structure.trend === 'BEARISH' || structure.trend === 'WEAK_BEARISH' ? 'CHoCH' : 'BOS',
          direction: 'BULLISH',
          index: absIdx,
          price: lastHigh,
          breakerCandle: c,
        });
      }
      if (c.close < lastLow) {
        events.push({
          type: structure.trend === 'BULLISH' || structure.trend === 'WEAK_BULLISH' ? 'CHoCH' : 'BOS',
          direction: 'BEARISH',
          index: absIdx,
          price: lastLow,
          breakerCandle: c,
        });
      }
    }
    const dedup = {};
    for (const ev of events) {
      const key = ev.type + '_' + ev.direction;
      if (!dedup[key] || dedup[key].index < ev.index) dedup[key] = ev;
    }
    return Object.values(dedup);
  }

  function detectOrderBlocks(candles, opts = {}) {
    const { impulseLookback = 3, minImpulsePct = 0.4 } = opts;
    const blocks = [];
    if (candles.length < impulseLookback + 2) return blocks;

    for (let i = 1; i < candles.length - impulseLookback - 1; i++) {
      const candle = candles[i];
      const isBear = candle.close < candle.open;
      const isBull = candle.close > candle.open;
      const after = candles.slice(i + 1, i + 1 + impulseLookback);
      if (after.length < impulseLookback) continue;
      const moveUp = (after[after.length - 1].close - candle.low) / candle.low * 100;
      const moveDown = (candle.high - after[after.length - 1].close) / candle.high * 100;

      if (isBear && moveUp >= minImpulsePct) {
        const allBull = after.every((c) => c.close > c.open);
        if (allBull) blocks.push({
          type: 'BULLISH_OB', index: i, time: candle.openTime,
          top: candle.high, bottom: candle.low, mid: (candle.high + candle.low) / 2,
          impulsePct: +moveUp.toFixed(2), mitigated: false,
        });
      }
      if (isBull && moveDown >= minImpulsePct) {
        const allBear = after.every((c) => c.close < c.open);
        if (allBear) blocks.push({
          type: 'BEARISH_OB', index: i, time: candle.openTime,
          top: candle.high, bottom: candle.low, mid: (candle.high + candle.low) / 2,
          impulsePct: +moveDown.toFixed(2), mitigated: false,
        });
      }
    }
    for (const b of blocks) {
      for (let j = b.index + 1; j < candles.length; j++) {
        const c = candles[j];
        if (b.type === 'BULLISH_OB' && c.low <= b.top && c.low >= b.bottom) {
          b.mitigated = true; b.mitigationIndex = j; break;
        }
        if (b.type === 'BEARISH_OB' && c.high >= b.bottom && c.high <= b.top) {
          b.mitigated = true; b.mitigationIndex = j; break;
        }
      }
    }
    return blocks.slice(-15);
  }

  function detectFVGs(candles) {
    const fvgs = [];
    if (candles.length < 3) return fvgs;
    for (let i = 1; i < candles.length - 1; i++) {
      const prev = candles[i - 1];
      const curr = candles[i];
      const next = candles[i + 1];
      if (prev.high < next.low && curr.close > curr.open) {
        fvgs.push({
          type: 'BULLISH_FVG', index: i, time: curr.openTime,
          top: next.low, bottom: prev.high, mid: (next.low + prev.high) / 2,
          size: next.low - prev.high, filled: false,
        });
      }
      if (prev.low > next.high && curr.close < curr.open) {
        fvgs.push({
          type: 'BEARISH_FVG', index: i, time: curr.openTime,
          top: prev.low, bottom: next.high, mid: (prev.low + next.high) / 2,
          size: prev.low - next.high, filled: false,
        });
      }
    }
    for (const fvg of fvgs) {
      for (let j = fvg.index + 2; j < candles.length; j++) {
        const c = candles[j];
        if (fvg.type === 'BULLISH_FVG' && c.low <= fvg.bottom) { fvg.filled = true; fvg.fillIndex = j; break; }
        if (fvg.type === 'BEARISH_FVG' && c.high >= fvg.top)  { fvg.filled = true; fvg.fillIndex = j; break; }
      }
    }
    return fvgs.slice(-15);
  }

  function detectLiquiditySweeps(candles, swings, lookback = 25) {
    const sweeps = [];
    const recent = candles.slice(-lookback);
    const startIdx = candles.length - recent.length;
    for (let i = 0; i < recent.length; i++) {
      const c = recent[i];
      const absIdx = startIdx + i;
      for (const sh of swings.highs) {
        if (sh.index >= absIdx) continue;
        if (c.high > sh.price && c.close < sh.price) {
          sweeps.push({
            type: 'HIGH_SWEEP', direction: 'BEARISH',
            index: absIdx, time: c.openTime,
            sweptLevel: sh.price, wickHigh: c.high, close: c.close,
          });
        }
      }
      for (const sl of swings.lows) {
        if (sl.index >= absIdx) continue;
        if (c.low < sl.price && c.close > sl.price) {
          sweeps.push({
            type: 'LOW_SWEEP', direction: 'BULLISH',
            index: absIdx, time: c.openTime,
            sweptLevel: sl.price, wickLow: c.low, close: c.close,
          });
        }
      }
    }
    const map = new Map();
    for (const s of sweeps) {
      const k = `${s.type}_${s.sweptLevel.toFixed(8)}`;
      const ex = map.get(k);
      if (!ex || ex.index < s.index) map.set(k, s);
    }
    return [...map.values()].sort((a, b) => b.index - a.index).slice(0, 5);
  }

  function detectSupplyDemandZones(candles) {
    const zones = [];
    if (candles.length < 10) return zones;
    for (let i = 5; i < candles.length - 1; i++) {
      const window = candles.slice(i - 4, i + 1);
      const winHigh = Math.max(...window.map((c) => c.high));
      const winLow  = Math.min(...window.map((c) => c.low));
      const winRange = winHigh - winLow;
      if (winRange === 0) continue;
      const next = candles[i + 1];
      const nextRange = next.high - next.low;
      if (nextRange < winRange * 1.8) continue;
      if (next.close > next.open) {
        zones.push({ type: 'DEMAND_ZONE', index: i, time: window[0].openTime, top: winHigh, bottom: winLow, strength: +(nextRange / winRange).toFixed(2) });
      } else {
        zones.push({ type: 'SUPPLY_ZONE', index: i, time: window[0].openTime, top: winHigh, bottom: winLow, strength: +(nextRange / winRange).toFixed(2) });
      }
    }
    return zones.slice(-10);
  }

  function volumeConfirmation(candles, period = 20) {
    if (candles.length < period + 1) return { confirmed: false, ratio: 1 };
    const last = candles[candles.length - 1];
    const slice = candles.slice(-period - 1, -1);
    const avg = slice.reduce((s, c) => s + c.volume, 0) / slice.length;
    const ratio = avg === 0 ? 1 : last.volume / avg;
    return {
      confirmed: ratio >= 1.3,
      ratio: +ratio.toFixed(2),
      lastVolume: last.volume,
      avgVolume: +avg.toFixed(4),
    };
  }

  function detectCandlePatterns(candles) {
    const patterns = [];
    if (candles.length < 2) return patterns;
    const len = candles.length;
    for (let i = 1; i < Math.min(len, 5); i++) {
      const idx = len - i;
      const c = candles[idx];
      const p = candles[idx - 1];
      const body = Math.abs(c.close - c.open);
      const range = c.high - c.low;
      const upperWick = c.high - Math.max(c.open, c.close);
      const lowerWick = Math.min(c.open, c.close) - c.low;
      if (range === 0) continue;
      if (p.close < p.open && c.close > c.open && c.open <= p.close && c.close >= p.open)
        patterns.push({ name: 'BULLISH_ENGULFING', direction: 'BULLISH', index: idx });
      if (p.close > p.open && c.close < c.open && c.open >= p.close && c.close <= p.open)
        patterns.push({ name: 'BEARISH_ENGULFING', direction: 'BEARISH', index: idx });
      if (lowerWick > body * 2 && upperWick < body * 0.5 && body / range < 0.4)
        patterns.push({ name: 'HAMMER', direction: 'BULLISH', index: idx });
      if (upperWick > body * 2 && lowerWick < body * 0.5 && body / range < 0.4)
        patterns.push({ name: 'SHOOTING_STAR', direction: 'BEARISH', index: idx });
      if (body / range < 0.1)
        patterns.push({ name: 'DOJI', direction: 'NEUTRAL', index: idx });
    }
    return patterns;
  }

  SMC.analyze = function (candles, opts = {}) {
    const swings = window.Indicators.swingPoints(candles, opts.swingLookback || 3);
    const structure = classifyStructure(swings);
    const events = detectBosChoch(candles, structure, opts.eventLookback || 30);
    const orderBlocks = detectOrderBlocks(candles, opts);
    const fvgs = detectFVGs(candles);
    const sweeps = detectLiquiditySweeps(candles, swings, opts.sweepLookback || 25);
    const zones = detectSupplyDemandZones(candles);
    const volume = volumeConfirmation(candles);
    const patterns = detectCandlePatterns(candles);
    return { swings, structure, events, orderBlocks, fvgs, sweeps, zones, volume, patterns };
  };

  // expose helpers
  SMC.classifyStructure = classifyStructure;
  SMC.detectBosChoch = detectBosChoch;
  SMC.detectOrderBlocks = detectOrderBlocks;
  SMC.detectFVGs = detectFVGs;
  SMC.detectLiquiditySweeps = detectLiquiditySweeps;
  SMC.detectSupplyDemandZones = detectSupplyDemandZones;
  SMC.volumeConfirmation = volumeConfirmation;
  SMC.detectCandlePatterns = detectCandlePatterns;

  window.SMC = SMC;
})();
