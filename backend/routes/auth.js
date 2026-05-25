'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const config = require('../config/config');
const { Users } = require('../database/models');
const { signToken, requireAuth } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimit');
const { validateRegister, validateLogin } = require('../middleware/validation');

const router = express.Router();

router.post('/register', authLimiter, validateRegister, async (req, res) => {
  try {
    const { email, username, password } = req.body;
    const lcEmail = email.toLowerCase();

    const existingByEmail = await Users.findByEmail(lcEmail);
    if (existingByEmail) return res.status(409).json({ error: 'Email already registered' });
    const existingByUsername = await Users.findByUsername(username);
    if (existingByUsername) return res.status(409).json({ error: 'Username taken' });

    const passwordHash = bcrypt.hashSync(password, config.security.bcryptRounds);
    const id = await Users.create({ email: lcEmail, username, passwordHash, role: 'user' });
    const token = signToken({ id, email: lcEmail, role: 'user' });
    res.json({
      token,
      user: { id, email: lcEmail, username, role: 'user' },
    });
  } catch (e) {
    res.status(500).json({ error: 'Registration failed: ' + e.message });
  }
});

router.post('/login', authLimiter, validateLogin, async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await Users.findByEmail(email.toLowerCase());
    if (!user) return res.status(401).json({ error: 'Invalid credentials' });
    if (user.status !== 'active') return res.status(403).json({ error: 'Account not active' });
    const ok = bcrypt.compareSync(password, user.password_hash);
    if (!ok) return res.status(401).json({ error: 'Invalid credentials' });
    await Users.updateLastLogin(user.id);
    const token = signToken({ id: user.id, email: user.email, role: user.role });
    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        role: user.role,
        notify_email: !!user.notify_email,
        notify_browser: !!user.notify_browser,
        notify_telegram: !!user.notify_telegram,
        notify_sound: !!user.notify_sound,
        preferred_theme: user.preferred_theme,
      },
    });
  } catch (e) {
    res.status(500).json({ error: 'Login failed: ' + e.message });
  }
});

router.get('/me', requireAuth, async (req, res) => {
  const user = await Users.findById(req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json({
    id: user.id,
    email: user.email,
    username: user.username,
    role: user.role,
    notify_email: !!user.notify_email,
    notify_browser: !!user.notify_browser,
    notify_telegram: !!user.notify_telegram,
    notify_sound: !!user.notify_sound,
    preferred_theme: user.preferred_theme,
    telegram_chat_id: user.telegram_chat_id,
  });
});

router.put('/me', requireAuth, async (req, res) => {
  const { notify_email, notify_browser, notify_telegram, notify_sound, preferred_theme, telegram_chat_id } = req.body || {};
  const fields = {};
  if (typeof notify_email === 'boolean') fields.notify_email = notify_email ? 1 : 0;
  if (typeof notify_browser === 'boolean') fields.notify_browser = notify_browser ? 1 : 0;
  if (typeof notify_telegram === 'boolean') fields.notify_telegram = notify_telegram ? 1 : 0;
  if (typeof notify_sound === 'boolean') fields.notify_sound = notify_sound ? 1 : 0;
  if (preferred_theme && ['dark', 'light', 'auto'].includes(preferred_theme)) {
    fields.preferred_theme = preferred_theme;
  }
  if (telegram_chat_id !== undefined) {
    fields.telegram_chat_id = telegram_chat_id ? String(telegram_chat_id).slice(0, 64) : null;
  }
  await Users.updateProfile(req.user.id, fields);
  res.json({ ok: true });
});

router.post('/logout', requireAuth, (_req, res) => {
  // Stateless JWT logout - the client just discards the token.
  res.json({ ok: true });
});

module.exports = router;
