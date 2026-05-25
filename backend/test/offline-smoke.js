'use strict';

/**
 * Offline smoke test for the analysis stack.
 * Generates synthetic OHLCV candles and runs them through every
 * analyzer module to verify there are no runtime errors.
 *
 * Run:  node backend/test/offline-smoke.js
 */

const ind = require('../analysis/indicators');
const smc = require('../analysis/smcAnalyzer');
const market = require('../analysis/marketCondition');
const { scoreTimeframe } = require('../analysis/scorer');

function genCandles(count = 250, startPrice = 30000, vol = 0.01, drift = 0.0002, seed = 1) {
  // Tiny mulberry32 PRNG so results are deterministic
  let s = seed;
  const rand = () => {
    s |= 0; s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = t + Math.imul(t ^ (t >>> 7), 61 | t) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [];
  let price = startPrice;
  let now = Date.now() - count * 60_000;
  for (let i = 0; i < count; i++) {
    const r = (rand() - 0.5) * 2;
    const change = price * (drift + r * vol);
    const open = price;
    const close = Math.max(0.0001, price + change);
    const high = Math.max(open, close) * (1 + rand() * vol * 0.5);
    const low = Math.min(open, close) * (1 - rand() * vol * 0.5);
    const volume = 100 + rand() * 1000;
    out.push({
      openTime: now + i * 60_000,
      open,
      high,
      low,
      close,
      volume,
      closeTime: now + i * 60_000 + 59_999,
      quoteVolume: volume * close,
      trades: Math.floor(50 + rand() * 200),
      takerBuyBase: volume / 2,
      takerBuyQuote: (volume * close) / 2,
    });
    price = close;
  }
  return out;
}

function pad(s, n) { return String(s).padEnd(n, ' '); }

function header(t) {
  console.log('\n' + '='.repeat(60));
  console.log('  ' + t);
  console.log('='.repeat(60));
}

function run() {
  // 1) Trending bullish series
  header('Synthetic series 1: trending bullish');
  const trend = genCandles(250, 30_000, 0.008, 0.0007, 42);
  testAll(trend);

  // 2) Sideways series (low drift, low vol)
  header('Synthetic series 2: sideways/ranging');
  const range = genCandles(250, 30_000, 0.003, 0, 7);
  testAll(range);

  // 3) High volatility series
  header('Synthetic series 3: high volatility');
  const hv = genCandles(250, 30_000, 0.04, 0, 99);
  testAll(hv);

  console.log('\n[OK] All offline analysis modules executed without runtime errors.');
}

function testAll(candles) {
  const closes = candles.map((c) => c.close);
  const ema20 = ind.last(ind.ema(closes, 20));
  const rsi = ind.last(ind.rsi(closes, 14));
  const macd = ind.macd(closes);
  const adx = ind.adx(candles, 14);
  const atr = ind.last(ind.atr(candles, 14));
  console.log(`Indicators: EMA20=${ema20?.toFixed(2)}  RSI=${rsi?.toFixed(2)}  MACDhist=${ind.last(macd.histogram)?.toFixed(4)}  ADX=${ind.last(adx.adx)?.toFixed(2)}  ATR=${atr?.toFixed(4)}`);

  const sw = ind.swingPoints(candles, 3);
  console.log(`Swing points: ${sw.highs.length} highs, ${sw.lows.length} lows`);

  const sm = smc.analyze(candles);
  console.log(`SMC structure: ${sm.structure.trend}, BOS/CHoCH events: ${sm.events.length}, OBs: ${sm.orderBlocks.length}, FVGs: ${sm.fvgs.length}, sweeps: ${sm.sweeps.length}, patterns: ${sm.patterns.length}`);

  const mc = market.detect(candles);
  console.log(`Market condition: ${pad(mc.condition, 22)} tradable=${mc.tradable}  reason="${mc.reason}"`);

  const score = scoreTimeframe(candles);
  console.log(`Scored side=${score.side}  score=${score.score}  bull=${score.bullScore}  bear=${score.bearScore}  factors=${score.factors.length}`);
}

run();
