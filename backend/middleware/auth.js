'use strict';

const jwt = require('jsonwebtoken');
const config = require('../config/config');
const { Users } = require('../database/models');

function signToken(payload) {
  return jwt.sign(payload, config.security.jwtSecret, {
    expiresIn: config.security.jwtExpiresIn,
  });
}

function verifyToken(token) {
  return jwt.verify(token, config.security.jwtSecret);
}

function getTokenFromReq(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7);
  if (req.cookies?.token) return req.cookies.token;
  if (req.query?.token) return req.query.token;
  return null;
}

/**
 * Require a logged-in user.
 */
async function requireAuth(req, res, next) {
  const token = getTokenFromReq(req);
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try {
    const decoded = verifyToken(token);
    const user = await Users.findById(decoded.id);
    if (!user || user.status !== 'active') {
      return res.status(401).json({ error: 'Account not active' });
    }
    req.user = {
      id: user.id,
      email: user.email,
      username: user.username,
      role: user.role,
    };
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

/**
 * Optional auth - attaches user if token is present and valid.
 */
async function optionalAuth(req, _res, next) {
  const token = getTokenFromReq(req);
  if (!token) return next();
  try {
    const decoded = verifyToken(token);
    const user = await Users.findById(decoded.id);
    if (user && user.status === 'active') {
      req.user = {
        id: user.id,
        email: user.email,
        username: user.username,
        role: user.role,
      };
    }
  } catch (e) {
    /* ignore */
  }
  next();
}

/**
 * Require a specific role (or higher: admin > user > viewer)
 */
function requireRole(role) {
  const order = { viewer: 1, user: 2, admin: 3 };
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    if ((order[req.user.role] || 0) < (order[role] || 99)) {
      return res.status(403).json({ error: 'Insufficient privileges' });
    }
    next();
  };
}

module.exports = { signToken, verifyToken, requireAuth, optionalAuth, requireRole };
