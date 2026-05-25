/* Lightweight API client with token handling. */

const API = (() => {
  const TOKEN_KEY = 'ista_token';
  const USER_KEY = 'ista_user';

  function getToken() { return localStorage.getItem(TOKEN_KEY); }
  function setToken(t) { localStorage.setItem(TOKEN_KEY, t); }
  function clearToken() { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); }
  function getUser() { try { return JSON.parse(localStorage.getItem(USER_KEY)) || null; } catch { return null; } }
  function setUser(u) { localStorage.setItem(USER_KEY, JSON.stringify(u)); }

  async function request(path, opts = {}) {
    const headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
    const token = getToken();
    if (token) headers['Authorization'] = 'Bearer ' + token;
    const res = await fetch(path, {
      method: opts.method || 'GET',
      headers,
      body: opts.body ? (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch (_) {}
    if (!res.ok) {
      const err = new Error((data && data.error) || res.statusText || 'Request failed');
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  // High level helpers
  return {
    getToken, setToken, clearToken, getUser, setUser, request,

    // Auth
    register: (email, username, password) => request('/api/auth/register', { method: 'POST', body: { email, username, password } }),
    login: (email, password) => request('/api/auth/login', { method: 'POST', body: { email, password } }),
    me: () => request('/api/auth/me'),
    updateMe: (fields) => request('/api/auth/me', { method: 'PUT', body: fields }),
    logout: () => request('/api/auth/logout', { method: 'POST' }),

    // Market
    ticker: (symbol) => request('/api/market/ticker' + (symbol ? '?symbol=' + encodeURIComponent(symbol) : '')),
    price: (symbol) => request('/api/market/price' + (symbol ? '?symbol=' + encodeURIComponent(symbol) : '')),
    klines: (symbol, interval = '1h', limit = 200) =>
      request(`/api/market/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`),
    movers: (limit = 10) => request('/api/market/movers?limit=' + limit),
    volumeSpikes: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return request('/api/market/volume-spikes' + (q ? '?' + q : ''));
    },
    whales: (symbol = 'BTCUSDT', threshold = 250000) =>
      request(`/api/market/whales?symbol=${symbol}&threshold=${threshold}`),
    macro: () => request('/api/market/macro'),
    fearGreed: () => request('/api/market/fear-greed'),
    dominance: () => request('/api/market/dominance'),
    heatmap: () => request('/api/market/heatmap'),

    // Signals
    activeSignals: () => request('/api/signals/active'),
    recentSignals: (limit = 100) => request('/api/signals/recent?limit=' + limit),
    bySymbol: (symbol) => request('/api/signals/symbol/' + encodeURIComponent(symbol)),
    analyzeSymbol: (symbol, profile = 'intraday') =>
      request('/api/signals/analyze', { method: 'POST', body: { symbol, profile } }),
    signalById: (id) => request('/api/signals/' + id),
    approveSignal: (id) => request(`/api/signals/${id}/approve`, { method: 'POST' }),
    rejectSignal: (id) => request(`/api/signals/${id}/reject`, { method: 'POST' }),
    signalStats: (days = 30) => request('/api/signals/stats/summary?days=' + days),

    // Admin
    adminSettings: () => request('/api/admin/settings'),
    saveSettings: (s) => request('/api/admin/settings', { method: 'PUT', body: s }),
    adminUsers: () => request('/api/admin/users'),
    setUserRole: (id, role) => request(`/api/admin/users/${id}/role`, { method: 'PUT', body: { role } }),
    setUserStatus: (id, status) => request(`/api/admin/users/${id}/status`, { method: 'PUT', body: { status } }),
    adminPairs: () => request('/api/admin/pairs'),
    addPair: (p) => request('/api/admin/pairs', { method: 'POST', body: p }),
    togglePair: (symbol, enabled) => request(`/api/admin/pairs/${symbol}/toggle`, { method: 'PUT', body: { enabled } }),
    deletePair: (symbol) => request('/api/admin/pairs/' + symbol, { method: 'DELETE' }),
    engineStatus: () => request('/api/admin/engine/status'),
    engineRun: () => request('/api/admin/engine/run', { method: 'POST' }),
    engineStart: () => request('/api/admin/engine/start', { method: 'POST' }),
    engineStop: () => request('/api/admin/engine/stop', { method: 'POST' }),
    adminAnalytics: (days = 30) => request('/api/admin/analytics?days=' + days),

    // Journal
    listJournal: () => request('/api/journal'),
    addJournal: (t) => request('/api/journal', { method: 'POST', body: t }),
    updateJournal: (id, t) => request('/api/journal/' + id, { method: 'PUT', body: t }),
    deleteJournal: (id) => request('/api/journal/' + id, { method: 'DELETE' }),

    // Backtest
    runBacktest: (params) => request('/api/backtest/run', { method: 'POST', body: params }),
    backtestHistory: () => request('/api/backtest/history'),
    backtestById: (id) => request('/api/backtest/' + id),

    // Health
    health: () => request('/api/health'),
  };
})();

window.API = API;
