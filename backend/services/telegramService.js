'use strict';

/**
 * Telegram bot integration. Lazy-loads node-telegram-bot-api so the app
 * can run without it if Telegram is disabled.
 */

const config = require('../config/config');
const logger = require('../utils/logger');

let bot = null;

function isEnabled() {
  return config.telegram.enabled && !!config.telegram.token;
}

function getBot() {
  if (bot || !isEnabled()) return bot;
  try {
    const TelegramBot = require('node-telegram-bot-api');
    bot = new TelegramBot(config.telegram.token, { polling: false });
    logger.info('Telegram bot initialized.');
  } catch (e) {
    logger.warn('Telegram bot init failed: ' + e.message);
    bot = null;
  }
  return bot;
}

function formatSignal(s) {
  const arrow = s.side === 'BUY' ? 'LONG' : 'SHORT';
  const tps = s.takeProfit;
  return [
    `*ISTA SIGNAL* — ${s.symbol} (${s.profile})`,
    `*Direction:* ${arrow} ${s.side}`,
    `*Strength:* ${s.strength}  *Confidence:* ${s.confidence}%`,
    `*Entry:* \`${s.entryPrice}\``,
    `*Stop Loss:* \`${s.stopLoss}\``,
    `*TP1:* \`${tps.tp1}\``,
    `*TP2:* \`${tps.tp2}\``,
    `*TP3:* \`${tps.tp3}\``,
    `*Risk/Reward:* ${s.riskReward}`,
    `*Market:* ${s.condition?.condition || 'n/a'}`,
    s.factors?.length ? `*Confluence:* ${s.factors.slice(0, 5).join(', ')}` : '',
    '',
    '_AI-generated signal — do your own research and manage risk._',
  ]
    .filter(Boolean)
    .join('\n');
}

async function sendSignal(signal, chatIdOverride = null) {
  if (!isEnabled()) return { ok: false, skipped: true, reason: 'disabled' };
  const b = getBot();
  if (!b) return { ok: false, skipped: true, reason: 'no_bot' };
  const chatId = chatIdOverride || config.telegram.channelId;
  if (!chatId) return { ok: false, skipped: true, reason: 'no_channel' };
  try {
    const msg = formatSignal(signal);
    await b.sendMessage(chatId, msg, { parse_mode: 'Markdown' });
    return { ok: true };
  } catch (e) {
    logger.warn('Telegram send failed: ' + e.message);
    return { ok: false, error: e.message };
  }
}

async function sendText(text, chatIdOverride = null) {
  if (!isEnabled()) return { ok: false, skipped: true };
  const b = getBot();
  if (!b) return { ok: false, skipped: true };
  const chatId = chatIdOverride || config.telegram.channelId;
  try {
    await b.sendMessage(chatId, text, { parse_mode: 'Markdown' });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

module.exports = { isEnabled, sendSignal, sendText, formatSignal };
