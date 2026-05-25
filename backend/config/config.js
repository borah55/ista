'use strict';

require('dotenv').config();

const config = {
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '3000', 10),
  host: process.env.HOST || '0.0.0.0',
  appUrl: process.env.APP_URL || 'http://localhost:3000',

  security: {
    jwtSecret: process.env.JWT_SECRET || 'change_me_in_env',
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
    bcryptRounds: parseInt(process.env.BCRYPT_ROUNDS || '10', 10),
    sessionSecret: process.env.SESSION_SECRET || 'change_me_in_env_too',
  },

  db: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'ista_signals',
    connectionLimit: 10,
    waitForConnections: true,
  },

  binance: {
    base: process.env.BINANCE_API_BASE || 'https://api.binance.com',
    ws: process.env.BINANCE_WS_BASE || 'wss://stream.binance.com:9443',
    apiKey: process.env.BINANCE_API_KEY || '',
    apiSecret: process.env.BINANCE_API_SECRET || '',
  },

  yahoo: {
    base: process.env.YAHOO_FINANCE_BASE || 'https://query1.finance.yahoo.com',
  },

  fearGreed: {
    base: process.env.FEAR_GREED_API || 'https://api.alternative.me/fng/',
  },

  telegram: {
    enabled: (process.env.TELEGRAM_ENABLED || 'false').toLowerCase() === 'true',
    token: process.env.TELEGRAM_BOT_TOKEN || '',
    channelId: process.env.TELEGRAM_CHANNEL_ID || '',
  },

  engine: {
    intervalMs: parseInt(process.env.ENGINE_INTERVAL_MS || '60000', 10),
    pairs: (process.env.ENGINE_PAIRS ||
      'BTCUSDT,ETHUSDT,BNBUSDT,SOLUSDT,XRPUSDT,ADAUSDT,DOGEUSDT,AVAXUSDT,LINKUSDT,MATICUSDT')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    minConfidence: parseInt(process.env.ENGINE_MIN_CONFIDENCE || '70', 10),
    autoBroadcast:
      (process.env.ENGINE_AUTO_BROADCAST || 'true').toLowerCase() === 'true',
  },

  risk: {
    defaultRiskPercent: parseFloat(process.env.DEFAULT_RISK_PERCENT || '1'),
    minRR: parseFloat(process.env.DEFAULT_RR_MIN || '2'),
  },
};

module.exports = config;
