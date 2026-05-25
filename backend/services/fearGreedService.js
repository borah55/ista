'use strict';

/**
 * Fetch the Fear & Greed Index from alternative.me (free, public).
 */

const axios = require('axios');
const config = require('../config/config');
const logger = require('../utils/logger');

let cache = { value: null, expires: 0 };

async function getFearGreed(historyLimit = 7) {
  if (cache.value && Date.now() < cache.expires) return cache.value;
  try {
    const { data } = await axios.get(config.fearGreed.base, {
      params: { limit: historyLimit, format: 'json' },
      timeout: 10000,
    });
    const list = (data?.data || []).map((d) => ({
      value: parseInt(d.value, 10),
      classification: d.value_classification,
      timestamp: parseInt(d.timestamp, 10) * 1000,
    }));
    const result = {
      current: list[0] || null,
      history: list,
      fetchedAt: Date.now(),
    };
    cache = { value: result, expires: Date.now() + 5 * 60 * 1000 };
    return result;
  } catch (e) {
    logger.warn('Fear & Greed fetch failed: ' + e.message);
    return cache.value || { current: null, history: [], error: e.message };
  }
}

module.exports = { getFearGreed };
