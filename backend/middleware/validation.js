'use strict';

/**
 * Lightweight input validation helpers (no extra deps).
 */

const SYMBOL_RE = /^[A-Z0-9]{4,16}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-zA-Z0-9_-]{3,32}$/;
const INTERVAL_RE = /^(1m|3m|5m|15m|30m|1h|2h|4h|6h|8h|12h|1d|3d|1w)$/;
const PROFILE_RE = /^(scalp|intraday|swing)$/;

function bad(res, msg) {
  return res.status(400).json({ error: msg });
}

function sanitizeSymbol(sym) {
  if (typeof sym !== 'string') return null;
  const s = sym.trim().toUpperCase();
  return SYMBOL_RE.test(s) ? s : null;
}

function sanitizeInterval(i) {
  if (typeof i !== 'string') return null;
  const v = i.trim();
  return INTERVAL_RE.test(v) ? v : null;
}

function sanitizeProfile(p) {
  if (typeof p !== 'string') return 'intraday';
  const v = p.trim();
  return PROFILE_RE.test(v) ? v : 'intraday';
}

function validateRegister(req, res, next) {
  const { email, username, password } = req.body || {};
  if (!email || !EMAIL_RE.test(email)) return bad(res, 'Invalid email.');
  if (!username || !USERNAME_RE.test(username))
    return bad(res, 'Invalid username (3-32 alphanumerics, dash or underscore).');
  if (!password || typeof password !== 'string' || password.length < 8 || password.length > 128)
    return bad(res, 'Password must be 8-128 characters.');
  next();
}

function validateLogin(req, res, next) {
  const { email, password } = req.body || {};
  if (!email || !password) return bad(res, 'Email and password are required.');
  if (typeof email !== 'string' || typeof password !== 'string')
    return bad(res, 'Invalid credentials format.');
  next();
}

module.exports = {
  bad,
  sanitizeSymbol,
  sanitizeInterval,
  sanitizeProfile,
  validateRegister,
  validateLogin,
  SYMBOL_RE,
  EMAIL_RE,
  USERNAME_RE,
  INTERVAL_RE,
};
