# ISTA - AI Crypto Signal Generator (Browser-Only)

> **Pure HTML / CSS / JavaScript.** No backend, no server, no database. Just open `index.html` in any modern browser and you've got a complete institutional-grade crypto signal robot powered by Smart Money Concept analysis and live Binance data.

![status](https://img.shields.io/badge/status-ready-green)
![stack](https://img.shields.io/badge/stack-HTML%20%7C%20CSS%20%7C%20JS-blue)
![deps](https://img.shields.io/badge/deps-zero%20npm-orange)
![storage](https://img.shields.io/badge/storage-localStorage-purple)

---

## What's inside

- **Smart Money Concept analyzer** - Order Blocks, Fair Value Gaps, BOS, CHoCH, Liquidity Sweeps, Supply/Demand zones, Market Structure (HH/HL/LH/LL), candle patterns, volume confirmation
- **Multi-timeframe AI signal engine** - scalp / intraday / swing profiles with HTF-weighted confluence and fake-breakout filtering
- **Market condition gate** - detects HIGH_VOLATILITY, SIDEWAYS, LOW_VOLUME and explicitly shows **NO TRADE ZONE - Market Moving Sideways**
- **Auto-generated entry / SL / TP1-3 / RR / Confidence / Strength** for every signal
- **Walk-forward backtester** - replays the same scoring engine over historical Binance candles
- **Live Binance data** - klines, ticker, volume spikes, whale tracker, top movers, market heatmap
- **Fear & Greed Index** + **BTC/ETH dominance**
- **TradingView chart widget** with multi-timeframe selector
- **Trade journal** with manual P&L tracking
- **Optional Telegram broadcast** (browser-direct, your token stays in your localStorage)
- **Browser notifications** + sound alerts
- **Dark / light themes**, mobile responsive
- **Export / import JSON backup** of everything
- **Zero install** - no npm, no build step, no Docker

---

## Run it

### Option 1 - just open the file

Double-click `index.html`. Done.

> Most features work, but Binance and Telegram requests may be blocked by some browsers when opening as a `file://` URL. If you see CORS errors, use Option 2 instead.

### Option 2 - any tiny static server

Pick whichever you have:

```bash
# Python (no install)
python3 -m http.server 8080

# Node (npx)
npx serve .
npx http-server -p 8080

# PHP
php -S 127.0.0.1:8080
```

Then open `http://localhost:8080`.

### Option 3 - upload to any host

Drop the whole folder onto:
- GitHub Pages, Netlify, Vercel, Cloudflare Pages
- Any cPanel `public_html/`
- Any S3 bucket with static hosting

That's it. No backend to deploy.

---

## File structure

```
ista/
|-- index.html             # Single-page app, all tabs in one file
|-- css/
|   `-- styles.css         # Tailwind + custom theme tokens
`-- js/
    |-- indicators.js      # RSI, MACD, EMA, ATR, ADX, Bollinger, swing points
    |-- smc.js             # Smart Money Concept analyzer
    |-- market.js          # Market condition + NO TRADE ZONE detector
    |-- scorer.js          # Single-timeframe AI scorer
    |-- engine.js          # Multi-timeframe engine + periodic scanner
    |-- backtest.js        # Walk-forward backtester
    |-- api.js             # Binance + Fear&Greed + Dominance + Telegram
    |-- storage.js         # localStorage-backed signals/journal/settings
    `-- app.js             # UI controller, tab logic, event wiring
```

---

## How the signal engine works

```
For each timeframe (entry, mid, HTF):
   |
   v
   Binance klines  --->  scoreTimeframe()
                            |
                            +-- indicators (RSI/MACD/EMA/ATR/ADX/Bollinger)
                            +-- SMC analysis (BOS/CHoCH/OB/FVG/Sweeps)
                            +-- market condition (sideways/HV/low-vol gate)
                            v
                          { side, score 0-100, factors[] }

Multi-TF blend:  entry 30% + mid 30% + HTF 40%
                       |
                       v
   Fake-breakout / counter-trend rejection (if entry side disagrees with HTF trend)
                       |
                       v
   Build entry, ATR-based SL, TP1/TP2/TP3, RR
                       |
                       v
   if confidence >= MIN and RR >= MIN:
        save -> notify -> sound -> Telegram (optional)
                       |
                       v
   Tracker watches live price every 30 s
        -> updates status: tp1_hit / tp2_hit / tp3_hit / sl_hit
```

The market condition detector explicitly returns

> **NO TRADE ZONE - Market Moving Sideways**

when the Choppiness Index is high (>= 61.8) or volume falls below 60% of its 20-period average, no matter what the SMC signals are saying.

---

## Tabs

- **Dashboard** - live engine controls, TradingView chart, active signals, top movers, volume spikes, whale trades, heatmap, Fear & Greed, BTC dominance
- **Analyze** - run the multi-timeframe engine on demand for any pair, profile, confidence and RR threshold
- **Signals** - full signal history with filters, win/loss stats, copy-to-clipboard, push to journal
- **Backtest** - walk-forward backtest of the engine over historical candles, with per-trade table and saved history
- **Journal** - manual trade log with auto P&L from entry / exit
- **Settings** - tracked pairs, profile, thresholds, notifications, Telegram, export/import JSON, reset

---

## Telegram (optional)

If you want signals broadcast to a Telegram chat or channel:

1. Talk to [@BotFather](https://t.me/BotFather), `/newbot`, save the token
2. Add the bot to your channel as **administrator**
3. Send a message in the channel, then visit `https://api.telegram.org/bot<TOKEN>/getUpdates` and copy the `chat.id` (negative number for channels)
4. Open Settings tab in ISTA, paste both, tick "Enable Telegram broadcast", click **Save** and **Send test message**

> Heads up: with no backend, the bot token lives in your browser's localStorage. Fine for personal use. Don't share your machine.

---

## Privacy

Everything is local:
- Signals, journal, settings, backtests -> your browser's localStorage
- Binance / CoinGecko / alternative.me -> direct browser fetch
- Telegram (if enabled) -> direct browser fetch to api.telegram.org

No analytics, no tracking, no third-party scripts other than Tailwind CDN and the TradingView widget.

---

## Disclaimer

ISTA is provided **for educational and research purposes only**. It does not constitute financial advice. Cryptocurrency trading involves substantial risk of loss. Always do your own research and never trade money you cannot afford to lose. Backtest results do not guarantee future performance.

---

## License

MIT
