/**
 * Market condition detector.
 *
 * Classifies the market into one of:
 *   TRENDING_BULLISH | TRENDING_BEARISH | RANGING | HIGH_VOLATILITY
 *   SIDEWAYS         | LOW_VOLUME      | TRANSITIONING | INSUFFICIENT_DATA
 *
 * Returns whether trades should be allowed and a human-readable reason.
 * The famous "NO TRADE ZONE - Market Moving Sideways" message lives here.
 */
(function () {
  function bollingerBandwidth(closes) {
    const bb = window.Indicators.bollinger(closes, 20, 2);
    const i = closes.length - 1;
    if (bb.upper[i] == null || bb.lower[i] == null || bb.mid[i] == null) return null;
    return ((bb.upper[i] - bb.lower[i]) / bb.mid[i]) * 100;
  }

  function choppinessIndex(candles, period = 14) {
    if (candles.length < period + 1) return null;
    const slice = candles.slice(-period - 1);
    let sumTR = 0;
    let highest = -Infinity;
    let lowest = Infinity;
    for (let i = 1; i < slice.length; i++) {
      sumTR += window.Indicators.trueRange(slice[i], slice[i - 1]);
      if (slice[i].high > highest) highest = slice[i].high;
      if (slice[i].low < lowest) lowest = slice[i].low;
    }
    const range = highest - lowest;
    if (range <= 0 || sumTR <= 0) return 100;
    return Math.max(0, Math.min(100, (Math.log10(sumTR / range) / Math.log10(period)) * 100));
  }

  function detect(candles) {
    if (!candles || candles.length < 50) {
      return {
        condition: 'INSUFFICIENT_DATA',
        tradable: false,
        reason: 'Not enough candles to analyze (need at least 50).',
      };
    }

    const closes = candles.map((c) => c.close);
    const ema20 = window.Indicators.last(window.Indicators.ema(closes, 20));
    const ema50 = window.Indicators.last(window.Indicators.ema(closes, 50));
    const ema200 = window.Indicators.last(window.Indicators.ema(closes, 200));
    const adxRes = window.Indicators.adx(candles, 14);
    const adxVal = window.Indicators.last(adxRes.adx);
    const pdi = window.Indicators.last(adxRes.pdi);
    const ndi = window.Indicators.last(adxRes.ndi);
    const atrVal = window.Indicators.last(window.Indicators.atr(candles, 14));
    const lastPrice = closes[closes.length - 1];
    const bbWidth = bollingerBandwidth(closes);
    const chop = choppinessIndex(candles, 14);

    const TRENDING_ADX = 22;
    const HV_BB_WIDTH = 7;
    const SIDEWAYS_CHOP = 61.8;

    let condition = 'RANGING';
    let tradable = false;
    let direction = 'NEUTRAL';
    let reason = '';

    if (bbWidth != null && bbWidth >= HV_BB_WIDTH) {
      condition = 'HIGH_VOLATILITY';
      tradable = false;
      reason = 'Volatility is extreme (BB width ' + bbWidth.toFixed(2) +
        '%). Wait for stabilization to avoid liquidation traps.';
    } else if (adxVal != null && adxVal >= TRENDING_ADX) {
      if (pdi > ndi && lastPrice > ema50 && ema20 > ema50) {
        condition = 'TRENDING_BULLISH';
        direction = 'BULLISH';
        tradable = true;
        reason = `Strong bullish trend (ADX ${adxVal.toFixed(1)}, EMA20>EMA50, +DI>-DI).`;
      } else if (ndi > pdi && lastPrice < ema50 && ema20 < ema50) {
        condition = 'TRENDING_BEARISH';
        direction = 'BEARISH';
        tradable = true;
        reason = `Strong bearish trend (ADX ${adxVal.toFixed(1)}, EMA20<EMA50, -DI>+DI).`;
      } else {
        condition = 'TRANSITIONING';
        tradable = false;
        reason = `ADX is high (${adxVal.toFixed(1)}) but EMAs and DI disagree - market is transitioning. Wait for confirmation.`;
      }
    } else if (chop != null && chop >= SIDEWAYS_CHOP) {
      condition = 'SIDEWAYS';
      tradable = false;
      reason = 'NO TRADE ZONE - Market Moving Sideways';
    } else {
      condition = 'RANGING';
      tradable = false;
      reason = 'Market lacks directional conviction. Stand aside.';
    }

    // Low-volume override
    const avgVol20 = window.Indicators.avgVolume(candles, 20);
    const last10 = candles.slice(-10);
    const avgVol10 = last10.reduce((s, c) => s + c.volume, 0) / last10.length;
    const lowVolume = avgVol20 && avgVol10 < avgVol20 * 0.6;
    if (tradable && lowVolume) {
      tradable = false;
      condition = 'LOW_VOLUME';
      reason = 'NO TRADE ZONE - Volume too low to confirm institutional flow.';
    }

    return {
      condition,
      direction,
      tradable,
      reason,
      metrics: {
        ema20, ema50, ema200, adx: adxVal, pdi, ndi, atr: atrVal,
        bbWidth, choppiness: chop, avgVol10, avgVol20, lastPrice,
      },
    };
  }

  window.MarketCondition = { detect, choppinessIndex, bollingerBandwidth };
})();
