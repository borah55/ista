'use strict';

const rateLimit = require('express-rate-limit');

// General API limiter - 120 req / minute / IP
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please slow down.' },
});

// Strict limiter for auth endpoints - prevent credential stuffing
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Try again later.' },
});

// Heavy limiter for signal/backtest endpoints (compute-intensive)
const heavyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many heavy operations. Please wait a moment.' },
});

module.exports = { apiLimiter, authLimiter, heavyLimiter };
