-- =============================================================
-- ISTA AI Crypto Signal Generator - MySQL schema
-- Compatible with MySQL 5.7+ / MariaDB 10.3+ (cPanel friendly)
-- =============================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ----------------------- USERS ------------------------
CREATE TABLE IF NOT EXISTS users (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  email           VARCHAR(190) NOT NULL UNIQUE,
  username        VARCHAR(64)  NOT NULL UNIQUE,
  password_hash   VARCHAR(255) NOT NULL,
  role            ENUM('admin','user','viewer') NOT NULL DEFAULT 'user',
  status          ENUM('active','suspended','pending') NOT NULL DEFAULT 'active',
  telegram_chat_id VARCHAR(64) NULL,
  notify_email    TINYINT(1) NOT NULL DEFAULT 1,
  notify_browser  TINYINT(1) NOT NULL DEFAULT 1,
  notify_telegram TINYINT(1) NOT NULL DEFAULT 0,
  notify_sound    TINYINT(1) NOT NULL DEFAULT 1,
  preferred_theme ENUM('dark','light','auto') NOT NULL DEFAULT 'dark',
  last_login_at   DATETIME NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_users_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------- SESSIONS ----------------------
CREATE TABLE IF NOT EXISTS user_sessions (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED NOT NULL,
  token_hash  CHAR(64) NOT NULL,
  ip          VARCHAR(64) NULL,
  user_agent  VARCHAR(255) NULL,
  expires_at  DATETIME NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at  DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_token_hash (token_hash),
  KEY idx_sessions_user (user_id),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------- TRADING PAIRS -----------------
CREATE TABLE IF NOT EXISTS trading_pairs (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  symbol      VARCHAR(32) NOT NULL UNIQUE,
  base_asset  VARCHAR(16) NOT NULL,
  quote_asset VARCHAR(16) NOT NULL,
  enabled     TINYINT(1) NOT NULL DEFAULT 1,
  scan_profile ENUM('scalp','intraday','swing') NOT NULL DEFAULT 'intraday',
  priority    TINYINT NOT NULL DEFAULT 5,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_pairs_enabled (enabled)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------- SIGNALS -----------------------
CREATE TABLE IF NOT EXISTS signals (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  symbol          VARCHAR(32) NOT NULL,
  side            ENUM('BUY','SELL') NOT NULL,
  profile         ENUM('scalp','intraday','swing') NOT NULL DEFAULT 'intraday',
  entry_price     DECIMAL(28,10) NOT NULL,
  stop_loss       DECIMAL(28,10) NOT NULL,
  tp1             DECIMAL(28,10) NOT NULL,
  tp2             DECIMAL(28,10) NOT NULL,
  tp3             DECIMAL(28,10) NOT NULL,
  risk_reward     DECIMAL(8,2)  NOT NULL,
  confidence      TINYINT UNSIGNED NOT NULL,
  strength        ENUM('WEAK','MODERATE','STRONG','EXTREME') NOT NULL DEFAULT 'MODERATE',
  agreement_pct   DECIMAL(5,2) NOT NULL DEFAULT 0,
  market_cond     VARCHAR(48) NULL,
  factors_json    MEDIUMTEXT NULL,
  analysis_json   MEDIUMTEXT NULL,
  status          ENUM('pending','active','tp1_hit','tp2_hit','tp3_hit','closed','sl_hit','expired','rejected')
                  NOT NULL DEFAULT 'active',
  outcome         ENUM('pending','win','loss','breakeven','cancelled') NOT NULL DEFAULT 'pending',
  pnl_pct         DECIMAL(10,4) NULL,
  approved        TINYINT(1) NOT NULL DEFAULT 1,
  approved_by     INT UNSIGNED NULL,
  broadcasted     TINYINT(1) NOT NULL DEFAULT 0,
  generated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_at       DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_signals_symbol (symbol),
  KEY idx_signals_status (status),
  KEY idx_signals_generated (generated_at),
  CONSTRAINT fk_signal_approver FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------- SIGNAL UPDATES ------------------
CREATE TABLE IF NOT EXISTS signal_updates (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  signal_id   BIGINT UNSIGNED NOT NULL,
  event       VARCHAR(48) NOT NULL,
  price       DECIMAL(28,10) NULL,
  notes       VARCHAR(255) NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_updates_signal (signal_id),
  CONSTRAINT fk_updates_signal FOREIGN KEY (signal_id) REFERENCES signals(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------- TRADE JOURNAL -------------------
CREATE TABLE IF NOT EXISTS trade_journal (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED NOT NULL,
  signal_id   BIGINT UNSIGNED NULL,
  symbol      VARCHAR(32) NOT NULL,
  side        ENUM('BUY','SELL') NOT NULL,
  entry_price DECIMAL(28,10) NOT NULL,
  exit_price  DECIMAL(28,10) NULL,
  size        DECIMAL(28,10) NULL,
  stop_loss   DECIMAL(28,10) NULL,
  take_profit DECIMAL(28,10) NULL,
  outcome     ENUM('open','win','loss','breakeven','cancelled') NOT NULL DEFAULT 'open',
  pnl         DECIMAL(28,10) NULL,
  pnl_pct     DECIMAL(10,4) NULL,
  notes       TEXT NULL,
  opened_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_at   DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_journal_user (user_id),
  KEY idx_journal_signal (signal_id),
  CONSTRAINT fk_journal_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_journal_signal FOREIGN KEY (signal_id) REFERENCES signals(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------- BACKTESTS -----------------------
CREATE TABLE IF NOT EXISTS backtests (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id         INT UNSIGNED NOT NULL,
  symbol          VARCHAR(32) NOT NULL,
  interval_str    VARCHAR(8)  NOT NULL,
  candles_used    INT NOT NULL,
  total_signals   INT NOT NULL,
  wins            INT NOT NULL,
  losses          INT NOT NULL,
  breakevens      INT NOT NULL DEFAULT 0,
  win_rate        DECIMAL(5,2) NOT NULL,
  avg_rr          DECIMAL(6,2) NULL,
  net_pnl_pct     DECIMAL(10,4) NULL,
  details_json    MEDIUMTEXT NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_backtest_user (user_id),
  CONSTRAINT fk_backtest_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------- ALERTS LOG ----------------------
CREATE TABLE IF NOT EXISTS alerts_log (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  signal_id   BIGINT UNSIGNED NULL,
  channel     ENUM('telegram','browser','email','sound','webhook') NOT NULL,
  recipient   VARCHAR(255) NULL,
  status      ENUM('sent','failed','pending') NOT NULL DEFAULT 'pending',
  message     TEXT NULL,
  error       VARCHAR(500) NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_alerts_signal (signal_id),
  KEY idx_alerts_channel (channel),
  CONSTRAINT fk_alerts_signal FOREIGN KEY (signal_id) REFERENCES signals(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------- SETTINGS ------------------------
CREATE TABLE IF NOT EXISTS settings (
  setting_key   VARCHAR(64) NOT NULL,
  setting_value TEXT NULL,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (setting_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------- AI LEARNING ---------------------
-- Stores per-pair, per-condition success stats so the engine can
-- adaptively reweight factors over time.
CREATE TABLE IF NOT EXISTS ai_learning (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  symbol        VARCHAR(32) NOT NULL,
  market_cond   VARCHAR(48) NOT NULL,
  factor_name   VARCHAR(96) NOT NULL,
  outcome       ENUM('win','loss','breakeven') NOT NULL,
  weight_delta  DECIMAL(6,3) NOT NULL DEFAULT 0,
  recorded_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_learning_symbol (symbol),
  KEY idx_learning_factor (factor_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------- API REQUESTS LOG ----------------
CREATE TABLE IF NOT EXISTS api_request_log (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED NULL,
  ip          VARCHAR(64) NULL,
  method      VARCHAR(8) NOT NULL,
  path        VARCHAR(255) NOT NULL,
  status_code INT NULL,
  duration_ms INT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_api_user (user_id),
  KEY idx_api_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;

-- Default settings
INSERT IGNORE INTO settings (setting_key, setting_value) VALUES
  ('engine_enabled', 'true'),
  ('engine_min_confidence', '70'),
  ('engine_min_rr', '1.5'),
  ('engine_auto_broadcast', 'true'),
  ('engine_require_approval', 'false'),
  ('risk_per_trade_pct', '1'),
  ('telegram_enabled', 'false'),
  ('default_profile', 'intraday');

-- Default tracked pairs
INSERT IGNORE INTO trading_pairs (symbol, base_asset, quote_asset, enabled, scan_profile, priority) VALUES
  ('BTCUSDT', 'BTC', 'USDT', 1, 'intraday', 10),
  ('ETHUSDT', 'ETH', 'USDT', 1, 'intraday', 10),
  ('BNBUSDT', 'BNB', 'USDT', 1, 'intraday', 8),
  ('SOLUSDT', 'SOL', 'USDT', 1, 'intraday', 8),
  ('XRPUSDT', 'XRP', 'USDT', 1, 'intraday', 7),
  ('ADAUSDT', 'ADA', 'USDT', 1, 'intraday', 6),
  ('DOGEUSDT','DOGE','USDT', 1, 'intraday', 6),
  ('AVAXUSDT','AVAX','USDT', 1, 'intraday', 6),
  ('LINKUSDT','LINK','USDT', 1, 'intraday', 6),
  ('MATICUSDT','MATIC','USDT', 1, 'intraday', 5);
