'use strict';

/**
 * BTC Dominance via CoinGecko global endpoint (free, no key).
 * Falls back gracefully if endpoint is unreachable.
 */

const axios = require('axios');
const logger = require('../utils/logger');

let cache = { value: null, expires: 0 };

async function getBtcDominance() {
  if (cache.value && Date.now() < cache.expires) return cache.value;
  try {
    const { data } = await axios.get('https://api.coingecko.com/api/v3/global', {
      timeout: 10000,
      headers: { 'User-Agent': 'ISTA-Bot/1.0' },
    });
    const d = data?.data || {};
    const out = {
      btc: d.market_cap_percentage?.btc ?? null,
      eth: d.market_cap_percentage?.eth ?? null,
      totalMarketCapUsd: d.total_market_cap?.usd ?? null,
      totalVolumeUsd: d.total_volume?.usd ?? null,
      marketCapChange24hPct: d.market_cap_change_percentage_24h_usd ?? null,
      activeCryptos: d.active_cryptocurrencies ?? null,
      fetchedAt: Date.now(),
    };
    cache = { value: out, expires: Date.now() + 5 * 60 * 1000 };
    return out;
  } catch (e) {
    logger.warn('BTC dominance fetch failed: ' + e.message);
    return cache.value || { btc: null, eth: null, error: e.message };
  }
}

module.exports = { getBtcDominance };
