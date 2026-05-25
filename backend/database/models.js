'use strict';

/**
 * Thin data-access layer over MySQL pool from config/database.js.
 * All functions are async and return parsed rows.
 */

const db = require('../config/database');

// ----------------------- Settings -----------------------
const Settings = {
  async getAll() {
    const rows = await db.query('SELECT setting_key, setting_value FROM settings');
    const out = {};
    for (const r of rows) out[r.setting_key] = r.setting_value;
    return out;
  },
  async get(key, fallback = null) {
    const rows = await db.query('SELECT setting_value FROM settings WHERE setting_key = ?', [key]);
    return rows[0]?.setting_value ?? fallback;
  },
  async set(key, value) {
    await db.query(
      `INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
      [key, value == null ? null : String(value)]
    );
  },
};

// ----------------------- Users -----------------------
const Users = {
  async findById(id) {
    const rows = await db.query('SELECT * FROM users WHERE id = ? LIMIT 1', [id]);
    return rows[0] || null;
  },
  async findByEmail(email) {
    const rows = await db.query('SELECT * FROM users WHERE email = ? LIMIT 1', [email]);
    return rows[0] || null;
  },
  async findByUsername(username) {
    const rows = await db.query('SELECT * FROM users WHERE username = ? LIMIT 1', [username]);
    return rows[0] || null;
  },
  async list({ limit = 100, offset = 0 } = {}) {
    return db.query(
      'SELECT id, email, username, role, status, last_login_at, created_at FROM users ORDER BY id DESC LIMIT ? OFFSET ?',
      [limit, offset]
    );
  },
  async create({ email, username, passwordHash, role = 'user' }) {
    const r = await db.query(
      `INSERT INTO users (email, username, password_hash, role) VALUES (?, ?, ?, ?)`,
      [email, username, passwordHash, role]
    );
    return r.insertId;
  },
  async updateLastLogin(id) {
    await db.query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [id]);
  },
  async updateProfile(id, fields) {
    const allowed = [
      'notify_email',
      'notify_browser',
      'notify_telegram',
      'notify_sound',
      'preferred_theme',
      'telegram_chat_id',
    ];
    const sets = [];
    const vals = [];
    for (const k of allowed) {
      if (fields[k] !== undefined) {
        sets.push(`${k} = ?`);
        vals.push(fields[k]);
      }
    }
    if (!sets.length) return;
    vals.push(id);
    await db.query(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, vals);
  },
  async setStatus(id, status) {
    await db.query('UPDATE users SET status = ? WHERE id = ?', [status, id]);
  },
  async setRole(id, role) {
    await db.query('UPDATE users SET role = ? WHERE id = ?', [role, id]);
  },
};

// ----------------------- Trading Pairs -----------------------
const Pairs = {
  async listEnabled() {
    return db.query(
      'SELECT * FROM trading_pairs WHERE enabled = 1 ORDER BY priority DESC, symbol ASC'
    );
  },
  async listAll() {
    return db.query('SELECT * FROM trading_pairs ORDER BY priority DESC, symbol ASC');
  },
  async setEnabled(symbol, enabled) {
    await db.query('UPDATE trading_pairs SET enabled = ? WHERE symbol = ?', [enabled ? 1 : 0, symbol]);
  },
  async upsert({ symbol, base, quote, enabled = 1, profile = 'intraday', priority = 5 }) {
    await db.query(
      `INSERT INTO trading_pairs (symbol, base_asset, quote_asset, enabled, scan_profile, priority)
       VALUES (?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE enabled=VALUES(enabled), scan_profile=VALUES(scan_profile), priority=VALUES(priority)`,
      [symbol, base, quote, enabled ? 1 : 0, profile, priority]
    );
  },
  async remove(symbol) {
    await db.query('DELETE FROM trading_pairs WHERE symbol = ?', [symbol]);
  },
};

// ----------------------- Signals -----------------------
const Signals = {
  async create(s) {
    const r = await db.query(
      `INSERT INTO signals
        (symbol, side, profile, entry_price, stop_loss, tp1, tp2, tp3,
         risk_reward, confidence, strength, agreement_pct, market_cond,
         factors_json, analysis_json, status, approved, broadcasted)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        s.symbol,
        s.side,
        s.profile,
        s.entryPrice,
        s.stopLoss,
        s.takeProfit.tp1,
        s.takeProfit.tp2,
        s.takeProfit.tp3,
        s.riskReward,
        s.confidence,
        s.strength,
        s.agreementPct,
        s.condition?.condition || null,
        JSON.stringify(s.factors || []),
        JSON.stringify({
          structure: s.structure,
          events: s.events,
          orderBlocks: s.orderBlocks,
          fvgs: s.fvgs,
          sweeps: s.sweeps,
          volume: s.volume,
          indicators: s.indicators,
        }),
        s.status || 'active',
        s.approved ? 1 : 0,
        s.broadcasted ? 1 : 0,
      ]
    );
    return r.insertId;
  },
  async findById(id) {
    const rows = await db.query('SELECT * FROM signals WHERE id = ?', [id]);
    return rows[0] || null;
  },
  async listActive(limit = 50) {
    return db.query(
      `SELECT * FROM signals WHERE status IN ('active','tp1_hit','tp2_hit','pending')
       ORDER BY generated_at DESC LIMIT ?`,
      [limit]
    );
  },
  async listRecent(limit = 100) {
    return db.query(
      `SELECT * FROM signals ORDER BY generated_at DESC LIMIT ?`,
      [limit]
    );
  },
  async listBySymbol(symbol, limit = 30) {
    return db.query(
      `SELECT * FROM signals WHERE symbol = ? ORDER BY generated_at DESC LIMIT ?`,
      [symbol, limit]
    );
  },
  async setStatus(id, status, extra = {}) {
    const sets = ['status = ?'];
    const vals = [status];
    if (extra.outcome) {
      sets.push('outcome = ?');
      vals.push(extra.outcome);
    }
    if (extra.pnlPct != null) {
      sets.push('pnl_pct = ?');
      vals.push(extra.pnlPct);
    }
    if (status === 'closed' || status === 'sl_hit' || status === 'tp3_hit') {
      sets.push('closed_at = NOW()');
    }
    vals.push(id);
    await db.query(`UPDATE signals SET ${sets.join(', ')} WHERE id = ?`, vals);
  },
  async approve(id, userId) {
    await db.query(
      'UPDATE signals SET approved = 1, approved_by = ? WHERE id = ?',
      [userId, id]
    );
  },
  async markBroadcasted(id) {
    await db.query('UPDATE signals SET broadcasted = 1 WHERE id = ?', [id]);
  },
  async stats({ days = 30 } = {}) {
    const rows = await db.query(
      `SELECT
        COUNT(*) AS total,
        SUM(outcome = 'win') AS wins,
        SUM(outcome = 'loss') AS losses,
        SUM(outcome = 'breakeven') AS breakevens,
        AVG(confidence) AS avg_conf,
        AVG(risk_reward) AS avg_rr,
        AVG(CASE WHEN outcome IN ('win','loss','breakeven') THEN pnl_pct END) AS avg_pnl
      FROM signals
      WHERE generated_at >= DATE_SUB(NOW(), INTERVAL ? DAY)`,
      [days]
    );
    const r = rows[0] || {};
    const decided = (r.wins || 0) + (r.losses || 0);
    const winRate = decided > 0 ? (r.wins / decided) * 100 : 0;
    return {
      total: Number(r.total || 0),
      wins: Number(r.wins || 0),
      losses: Number(r.losses || 0),
      breakevens: Number(r.breakevens || 0),
      winRate: +winRate.toFixed(2),
      avgConfidence: r.avg_conf != null ? +Number(r.avg_conf).toFixed(2) : null,
      avgRR: r.avg_rr != null ? +Number(r.avg_rr).toFixed(2) : null,
      avgPnlPct: r.avg_pnl != null ? +Number(r.avg_pnl).toFixed(4) : null,
    };
  },
};

// ----------------------- Signal updates -----------------------
const SignalUpdates = {
  async add(signalId, event, price = null, notes = null) {
    await db.query(
      'INSERT INTO signal_updates (signal_id, event, price, notes) VALUES (?,?,?,?)',
      [signalId, event, price, notes]
    );
  },
  async list(signalId) {
    return db.query(
      'SELECT * FROM signal_updates WHERE signal_id = ? ORDER BY created_at ASC',
      [signalId]
    );
  },
};

// ----------------------- Alerts -----------------------
const Alerts = {
  async log(signalId, channel, recipient, status, message, error = null) {
    await db.query(
      `INSERT INTO alerts_log (signal_id, channel, recipient, status, message, error)
       VALUES (?,?,?,?,?,?)`,
      [signalId, channel, recipient, status, message, error]
    );
  },
};

// ----------------------- Trade journal -----------------------
const Journal = {
  async listForUser(userId, limit = 100) {
    return db.query(
      'SELECT * FROM trade_journal WHERE user_id = ? ORDER BY opened_at DESC LIMIT ?',
      [userId, limit]
    );
  },
  async create(userId, t) {
    const r = await db.query(
      `INSERT INTO trade_journal
        (user_id, signal_id, symbol, side, entry_price, exit_price, size, stop_loss, take_profit, outcome, pnl, pnl_pct, notes)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        userId,
        t.signal_id || null,
        t.symbol,
        t.side,
        t.entry_price,
        t.exit_price ?? null,
        t.size ?? null,
        t.stop_loss ?? null,
        t.take_profit ?? null,
        t.outcome || 'open',
        t.pnl ?? null,
        t.pnl_pct ?? null,
        t.notes || null,
      ]
    );
    return r.insertId;
  },
  async update(id, userId, fields) {
    const allowed = ['exit_price', 'size', 'stop_loss', 'take_profit', 'outcome', 'pnl', 'pnl_pct', 'notes'];
    const sets = [];
    const vals = [];
    for (const k of allowed) {
      if (fields[k] !== undefined) {
        sets.push(`${k} = ?`);
        vals.push(fields[k]);
      }
    }
    if (fields.outcome && fields.outcome !== 'open') {
      sets.push('closed_at = NOW()');
    }
    if (!sets.length) return;
    vals.push(id, userId);
    await db.query(
      `UPDATE trade_journal SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`,
      vals
    );
  },
  async remove(id, userId) {
    await db.query('DELETE FROM trade_journal WHERE id = ? AND user_id = ?', [id, userId]);
  },
};

// ----------------------- Backtests -----------------------
const Backtests = {
  async create(userId, b) {
    const r = await db.query(
      `INSERT INTO backtests
        (user_id, symbol, interval_str, candles_used, total_signals, wins, losses, breakevens, win_rate, avg_rr, net_pnl_pct, details_json)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        userId,
        b.symbol,
        b.interval,
        b.candlesUsed,
        b.totalSignals,
        b.wins,
        b.losses,
        b.breakevens,
        b.winRate,
        b.avgRR,
        b.netPnlPct,
        JSON.stringify(b.details || {}),
      ]
    );
    return r.insertId;
  },
  async listForUser(userId, limit = 50) {
    return db.query(
      'SELECT id, symbol, interval_str, total_signals, wins, losses, win_rate, avg_rr, net_pnl_pct, created_at FROM backtests WHERE user_id = ? ORDER BY created_at DESC LIMIT ?',
      [userId, limit]
    );
  },
  async findById(id, userId) {
    const rows = await db.query(
      'SELECT * FROM backtests WHERE id = ? AND user_id = ?',
      [id, userId]
    );
    return rows[0] || null;
  },
};

module.exports = {
  Settings,
  Users,
  Pairs,
  Signals,
  SignalUpdates,
  Alerts,
  Journal,
  Backtests,
};
