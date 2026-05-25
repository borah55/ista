# ISTA — AI Crypto Signal Generator Robot

> Institutional-grade AI crypto signal platform built on Smart Money Concept (SMC) strategy, multi-timeframe confirmation, and real-time Binance + Yahoo Finance data. Designed to **only** generate high-probability trades and to actively avoid sideways or low-volume markets.

![status](https://img.shields.io/badge/status-MVP-green)
![stack](https://img.shields.io/badge/stack-Node.js%20%7C%20Express%20%7C%20MySQL%20%7C%20Tailwind-blue)
![hosting](https://img.shields.io/badge/hosting-cPanel%20%2F%20VPS-orange)

---

## Highlights

- **Smart Money Concept analyzer** — Order Blocks, Fair Value Gaps, BOS, CHoCH, Liquidity Sweeps, Supply/Demand zones, Market Structure (HH/HL/LH/LL), Volume confirmation, Candle patterns.
- **Multi-timeframe confirmation** — scalp (`1m/5m/15m`), intraday (`15m/1h/4h`), swing (`1h/4h/1d`).
- **Market condition filter** — explicitly emits a **"NO TRADE ZONE — Market Moving Sideways"** banner when ADX is weak / Choppiness Index high; also filters HIGH_VOLATILITY and LOW_VOLUME states.
- **AI signal scoring** — combines SMC events, technicals (RSI / MACD / EMA / ATR / ADX), volume, and structure into a 0–100 confidence score with HTF agreement weighting.
- **Auto-generated entry / SL / TP1-3 / RR** — protective swing-based stop, ATR sizing, three TP layers.
- **Live engine** — periodic scanner + signal tracker that updates SL/TP outcomes from live Binance prices.
- **Telegram + WebSocket + Browser notifications** — real-time signal broadcast.
- **Walk-forward backtester** — runs the same engine over historical candles with deterministic simulation.
- **Trade journal**, **Admin panel**, **JWT auth**, **rate limiting**, **CSP / Helmet** baked in.
- **TradingView chart widget** + dark/light themes + mobile responsive UI.

---

## Project structure

```
ista/
├── backend/
│   ├── analysis/          # Indicators, SMC, market condition, scorer, signal engine
│   ├── config/            # config.js + MySQL pool
│   ├── database/          # schema.sql, init.js, models.js
│   ├── engine/            # periodic engine runner + backtester
│   ├── middleware/        # auth, validation, rate limit
│   ├── routes/            # auth, signals, market, admin, journal, backtest
│   ├── services/          # binance, yahoo, telegram, fear-greed, dominance
│   ├── utils/             # logger
│   ├── server.js          # Express entrypoint
│   └── wsBroadcaster.js   # WebSocket fan-out
├── frontend/
│   ├── css/styles.css
│   ├── js/                # api, layout, dashboard, signals
│   ├── index.html         # Dashboard
│   ├── login.html
│   ├── signals.html
│   ├── analytics.html
│   ├── admin.html
│   ├── backtest.html
│   └── journal.html
├── app.js                 # cPanel Passenger entry shim
├── .htaccess              # Apache hardening + optional reverse-proxy
├── .env.example           # All configurable settings
├── package.json
└── README.md
```

---

## Quick start (local development)

Requires **Node.js 18+** and **MySQL 5.7+** (or MariaDB 10.3+).

```bash
git clone <your-fork>
cd ista
cp .env.example .env
# edit .env with your DB credentials, JWT_SECRET, Telegram, etc.
npm install
npm run init-db -- admin@example.com SuperSecret123!
npm start
```

Then open http://localhost:3000.

The signal engine starts automatically 5 seconds after the server boots and scans every minute (configurable via `ENGINE_INTERVAL_MS`).

---

## Deployment to cPanel / shared hosting

ISTA is designed to run on cPanel via the built-in **Setup Node.js App**:

1. **Create a MySQL database** in cPanel (`MySQL® Databases`).
   - Note the DB name, username, password.
2. **Upload** the repository contents to a directory inside your home (e.g. `~/ista-app`).
3. **Setup Node.js App**:
   - Node.js version: `18.x` or newer
   - Application root: `~/ista-app`
   - Application URL: e.g. `signals.your-domain.com`
   - Application startup file: `app.js`
   - Click **Create**.
4. In the same Node.js App page, click **Run NPM Install**.
5. Add environment variables (or click **Edit** → **Environment variables** → import from `.env.example`):
   - `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`
   - `JWT_SECRET`, `SESSION_SECRET` (long random strings)
   - `BINANCE_API_BASE` (default OK)
   - `TELEGRAM_*` if you want auto-broadcast
6. Open the cPanel terminal and run:
   ```bash
   cd ~/ista-app
   node backend/database/init.js admin@yourdomain.com YourStrongPass123!
   ```
   This creates the schema and seeds an admin user.
7. Click **Restart** in the Node.js App page.

The app will be reachable at the URL you configured. The `/api/health` endpoint reports DB and engine status.

> **Note:** Some cPanel installations don't proxy WebSocket upgrades by default. If `/ws` doesn't connect, contact your host or run on a VPS.

---

## Configuration knobs (.env)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `JWT_SECRET` | _(required)_ | JWT signing secret |
| `DB_*` | – | MySQL connection |
| `BINANCE_API_BASE` | `https://api.binance.com` | Public API base |
| `BINANCE_API_KEY` / `_SECRET` | – | Optional, raises rate limits |
| `YAHOO_FINANCE_BASE` | `https://query1.finance.yahoo.com` | – |
| `FEAR_GREED_API` | `https://api.alternative.me/fng/` | – |
| `TELEGRAM_BOT_TOKEN` / `_CHANNEL_ID` / `_ENABLED` | – | Telegram broadcast |
| `ENGINE_INTERVAL_MS` | `60000` | Scanner cycle |
| `ENGINE_PAIRS` | top 10 USDT | Comma-separated symbols |
| `ENGINE_MIN_CONFIDENCE` | `70` | Minimum signal score |
| `DEFAULT_RR_MIN` | `2` | Minimum risk-reward |

All of the engine settings can also be edited live from the **Admin** panel.

---

## API surface

**Public**
- `GET /api/health`
- `GET /api/market/ticker?symbol=BTCUSDT`
- `GET /api/market/klines?symbol=BTCUSDT&interval=1h&limit=200`
- `GET /api/market/movers?limit=10`
- `GET /api/market/volume-spikes?interval=15m`
- `GET /api/market/whales?symbol=BTCUSDT&threshold=250000`
- `GET /api/market/macro` — Yahoo macro snapshot
- `GET /api/market/fear-greed`
- `GET /api/market/dominance`
- `GET /api/market/heatmap`
- `GET /api/signals/active|recent|symbol/:s`
- `POST /api/signals/analyze` — on-demand analysis
- `GET /api/signals/:id`
- `GET /api/signals/stats/summary?days=30`

**Auth**
- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `PUT /api/auth/me` — preferences (theme, notifications, telegram chat id)

**Authenticated**
- `GET|POST|PUT|DELETE /api/journal`
- `POST /api/backtest/run`
- `GET /api/backtest/history`
- `GET /api/backtest/:id`

**Admin only**
- `GET|PUT /api/admin/settings`
- `GET /api/admin/users`, `PUT /api/admin/users/:id/role`, `PUT /api/admin/users/:id/status`
- `GET|POST /api/admin/pairs`, `PUT /api/admin/pairs/:symbol/toggle`, `DELETE /api/admin/pairs/:symbol`
- `GET /api/admin/engine/status`, `POST /api/admin/engine/run|start|stop`
- `POST /api/signals/:id/approve|reject`

**WebSocket**
- `wss://your-host/ws` — emits `welcome`, `signal`, `signal_update` messages.

---

## How the signal engine works (high level)

```
Binance klines (3 timeframes)
        ▼
   scoreTimeframe()  ─── indicators (RSI/MACD/EMA/ATR/ADX)
        │             ─── SMC analysis (BOS/CHoCH/OB/FVG/Sweeps)
        │             ─── market condition (sideways/HV/low-vol filter)
        ▼
  multi-TF blend (entry 30% + mid 30% + HTF 40%)
        │
        ▼
  fake-breakout / counter-trend rejection
        │
        ▼
  entry + ATR-based SL + TP1/TP2/TP3 + RR
        │
        ▼
  if confidence >= MIN and RR >= MIN_RR
        ▼
  persist → WebSocket broadcast → Telegram (optional)
        │
        ▼
  signal tracker watches live price
  → updates status: tp1_hit / tp2_hit / tp3_hit / sl_hit
```

The market condition detector classifies the **highest** timeframe and explicitly returns

```
NO TRADE ZONE – Market Moving Sideways
```

when the choppiness index is high (≥ 61.8) or volume falls below 60% of the 20-period average.

---

## Security

- JWT with HS256, 7-day default expiry, bearer token via `Authorization: Bearer <token>`.
- bcrypt password hashing (10 rounds default).
- Helmet with strict CSP (script/style/connect/frame allow-lists).
- Rate limiters: `120 req/min` general, `10 req / 15 min` for auth, `20 req/min` for backtest/analyze.
- Input validation on all symbol/interval/profile parameters.
- API request logging table available (`api_request_log`) if you wire it up.

---

## Disclaimer

ISTA is provided **for educational and research purposes only**.
It does not constitute financial advice and is **not** a substitute for your own analysis and risk management.
Past performance and backtest results do not guarantee future results.
Cryptocurrency trading involves substantial risk of loss.

---

## License

MIT
