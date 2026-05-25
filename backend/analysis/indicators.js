'use strict';

/**
 * Pure-JS technical indicators used by the AI signal engine.
 * Inputs are arrays of candles { open, high, low, close, volume }
 * unless otherwise noted. All functions return arrays aligned 1:1
 * with the input series (with `null` for warm-up periods).
 */

function sma(values, period) {
  const out = new Array(values.length).fill(null);
  if (values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  out[period - 1] = sum / period;
  for (let i = period; i < values.length; i++) {
    sum += values[i] - values[i - period];
    out[i] = sum / period;
  }
  return out;
}

function ema(values, period) {
  const out = new Array(values.length).fill(null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  out[period - 1] = sum / period;
  for (let i = period; i < values.length; i++) {
    out[i] = values[i] * k + out[i - 1] * (1 - k);
  }
  return out;
}

function stdev(values, period) {
  const out = new Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    let mean = 0;
    for (let j = i - period + 1; j <= i; j++) mean += values[j];
    mean /= period;
    let v = 0;
    for (let j = i - period + 1; j <= i; j++) v += (values[j] - mean) ** 2;
    out[i] = Math.sqrt(v / period);
  }
  return out;
}

function rsi(closes, period = 14) {
  const out = new Array(closes.length).fill(null);
  if (closes.length <= period) return out;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  out[period] = 100 - 100 / (1 + (avgLoss === 0 ? 100 : avgGain / avgLoss));
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
    out[i] = 100 - 100 / (1 + rs);
  }
  return out;
}

function macd(closes, fast = 12, slow = 26, signal = 9) {
  const fastE = ema(closes, fast);
  const slowE = ema(closes, slow);
  const macdLine = closes.map((_, i) =>
    fastE[i] != null && slowE[i] != null ? fastE[i] - slowE[i] : null
  );
  const validMacd = macdLine.map((v) => (v == null ? 0 : v));
  const signalE = ema(validMacd, signal);
  const sig = macdLine.map((v, i) => (v == null ? null : signalE[i]));
  const hist = macdLine.map((v, i) => (v == null || sig[i] == null ? null : v - sig[i]));
  return { macd: macdLine, signal: sig, histogram: hist };
}

function bollinger(closes, period = 20, mult = 2) {
  const mid = sma(closes, period);
  const sd = stdev(closes, period);
  const upper = mid.map((m, i) => (m == null ? null : m + mult * sd[i]));
  const lower = mid.map((m, i) => (m == null ? null : m - mult * sd[i]));
  return { mid, upper, lower };
}

/**
 * True Range and ATR
 */
function trueRange(c, prev) {
  if (!prev) return c.high - c.low;
  return Math.max(
    c.high - c.low,
    Math.abs(c.high - prev.close),
    Math.abs(c.low - prev.close)
  );
}

function atr(candles, period = 14) {
  const out = new Array(candles.length).fill(null);
  if (candles.length < period + 1) return out;
  const trs = candles.map((c, i) => trueRange(c, candles[i - 1]));
  let sum = 0;
  for (let i = 1; i <= period; i++) sum += trs[i];
  out[period] = sum / period;
  for (let i = period + 1; i < candles.length; i++) {
    out[i] = (out[i - 1] * (period - 1) + trs[i]) / period;
  }
  return out;
}

/**
 * ADX - trend strength.
 * Returns adx, +DI, -DI as arrays.
 */
function adx(candles, period = 14) {
  const len = candles.length;
  const tr = new Array(len).fill(0);
  const pdm = new Array(len).fill(0);
  const ndm = new Array(len).fill(0);
  for (let i = 1; i < len; i++) {
    const upMove = candles[i].high - candles[i - 1].high;
    const downMove = candles[i - 1].low - candles[i].low;
    pdm[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    ndm[i] = downMove > upMove && downMove > 0 ? downMove : 0;
    tr[i] = trueRange(candles[i], candles[i - 1]);
  }
  const smooth = (arr) => {
    const out = new Array(len).fill(null);
    if (len < period + 1) return out;
    let s = 0;
    for (let i = 1; i <= period; i++) s += arr[i];
    out[period] = s;
    for (let i = period + 1; i < len; i++) {
      out[i] = out[i - 1] - out[i - 1] / period + arr[i];
    }
    return out;
  };
  const sTR = smooth(tr);
  const sPDM = smooth(pdm);
  const sNDM = smooth(ndm);
  const pdi = new Array(len).fill(null);
  const ndi = new Array(len).fill(null);
  const dx = new Array(len).fill(null);
  for (let i = 0; i < len; i++) {
    if (sTR[i] && sTR[i] !== 0) {
      pdi[i] = 100 * (sPDM[i] / sTR[i]);
      ndi[i] = 100 * (sNDM[i] / sTR[i]);
      const sum = pdi[i] + ndi[i];
      dx[i] = sum === 0 ? 0 : 100 * (Math.abs(pdi[i] - ndi[i]) / sum);
    }
  }
  // ADX = smoothed DX
  const adxArr = new Array(len).fill(null);
  let firstIdx = -1;
  for (let i = 0; i < len; i++) if (dx[i] != null) { firstIdx = i; break; }
  if (firstIdx >= 0 && firstIdx + period < len) {
    let s = 0;
    for (let i = firstIdx; i < firstIdx + period; i++) s += dx[i];
    adxArr[firstIdx + period - 1] = s / period;
    for (let i = firstIdx + period; i < len; i++) {
      adxArr[i] = (adxArr[i - 1] * (period - 1) + dx[i]) / period;
    }
  }
  return { adx: adxArr, pdi, ndi };
}

function vwap(candles) {
  const out = new Array(candles.length).fill(null);
  let cumPV = 0;
  let cumV = 0;
  for (let i = 0; i < candles.length; i++) {
    const tp = (candles[i].high + candles[i].low + candles[i].close) / 3;
    cumPV += tp * candles[i].volume;
    cumV += candles[i].volume;
    out[i] = cumV === 0 ? null : cumPV / cumV;
  }
  return out;
}

/**
 * Returns indices of swing highs/lows.
 * Pivot is N candles on each side.
 */
function swingPoints(candles, lookback = 3) {
  const highs = [];
  const lows = [];
  for (let i = lookback; i < candles.length - lookback; i++) {
    let isHigh = true;
    let isLow = true;
    for (let j = 1; j <= lookback; j++) {
      if (candles[i].high <= candles[i - j].high) isHigh = false;
      if (candles[i].high <= candles[i + j].high) isHigh = false;
      if (candles[i].low >= candles[i - j].low) isLow = false;
      if (candles[i].low >= candles[i + j].low) isLow = false;
    }
    if (isHigh) highs.push({ index: i, price: candles[i].high, time: candles[i].openTime });
    if (isLow) lows.push({ index: i, price: candles[i].low, time: candles[i].openTime });
  }
  return { highs, lows };
}

/**
 * Average volume over period
 */
function avgVolume(candles, period = 20) {
  if (candles.length < period) return null;
  const slice = candles.slice(-period);
  return slice.reduce((s, c) => s + c.volume, 0) / period;
}

/**
 * Latest non-null value of an array
 */
function last(arr) {
  for (let i = arr.length - 1; i >= 0; i--) if (arr[i] != null) return arr[i];
  return null;
}

module.exports = {
  sma,
  ema,
  rsi,
  macd,
  bollinger,
  atr,
  adx,
  vwap,
  swingPoints,
  avgVolume,
  trueRange,
  stdev,
  last,
};
