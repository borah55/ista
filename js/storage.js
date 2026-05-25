/**
 * localStorage-backed persistence: signals history, journal, settings.
 * Keeps everything in the browser - no backend required.
 */
(function () {
  const KEYS = {
    SIGNALS: 'ista_signals',
    JOURNAL: 'ista_journal',
    SETTINGS: 'ista_settings',
    THEME: 'ista_theme',
    BACKTESTS: 'ista_backtests',
  };

  const DEFAULT_SETTINGS = {
    pairs: 'BTCUSDT,ETHUSDT,SOLUSDT,BNBUSDT,XRPUSDT,ADAUSDT,DOGEUSDT,AVAXUSDT,LINKUSDT,MATICUSDT',
    profile: 'intraday',
    minConfidence: 70,
    minRR: 1.5,
    intervalSec: 60,
    autoEngine: false,
    notifyBrowser: true,
    notifySound: true,
    telegramEnabled: false,
    telegramToken: '',
    telegramChatId: '',
    riskPerTradePct: 1,
    accountBalance: 1000,
  };

  function loadJson(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch (_) { return fallback; }
  }
  function saveJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  // -------------------- Settings --------------------
  function getSettings() {
    const s = loadJson(KEYS.SETTINGS, {});
    return Object.assign({}, DEFAULT_SETTINGS, s);
  }
  function saveSettings(s) {
    const merged = Object.assign({}, getSettings(), s);
    saveJson(KEYS.SETTINGS, merged);
    return merged;
  }
  function resetSettings() {
    saveJson(KEYS.SETTINGS, DEFAULT_SETTINGS);
    return DEFAULT_SETTINGS;
  }

  // -------------------- Signals --------------------
  function listSignals() { return loadJson(KEYS.SIGNALS, []); }
  function listOpenSignals() {
    return listSignals().filter((s) =>
      ['active', 'tp1_hit', 'tp2_hit', 'pending'].includes(s.status)
    );
  }
  function findSignal(id) { return listSignals().find((s) => s.id === id); }

  function saveSignal(signal) {
    const all = listSignals();
    // Avoid duplicate within 5 minutes for same symbol/side/profile
    const since = Date.now() - 5 * 60_000;
    const dup = all.find(
      (s) =>
        s.symbol === signal.symbol &&
        s.side === signal.side &&
        s.profile === signal.profile &&
        new Date(s.generatedAt).getTime() > since
    );
    if (dup) return null;

    const enriched = Object.assign({}, signal, {
      id: uid(),
      status: 'active',
      outcome: 'pending',
      pnlPct: null,
      events: [{ at: Date.now(), event: 'created', price: signal.entryPrice }],
    });
    all.unshift(enriched);
    // Cap history
    if (all.length > 500) all.length = 500;
    saveJson(KEYS.SIGNALS, all);
    return enriched;
  }

  function setSignalStatus(id, status, extra) {
    const all = listSignals();
    const idx = all.findIndex((s) => s.id === id);
    if (idx < 0) return null;
    const s = all[idx];
    s.status = status;
    if (extra && extra.outcome) s.outcome = extra.outcome;
    if (extra && extra.pnlPct != null) s.pnlPct = extra.pnlPct;
    if (extra && extra.price != null) {
      s.events = s.events || [];
      s.events.push({ at: Date.now(), event: status, price: extra.price });
    }
    if (status === 'sl_hit' || status === 'tp3_hit' || status === 'closed') {
      s.closedAt = Date.now();
    }
    all[idx] = s;
    saveJson(KEYS.SIGNALS, all);
    return s;
  }

  function deleteSignal(id) {
    const all = listSignals().filter((s) => s.id !== id);
    saveJson(KEYS.SIGNALS, all);
  }

  function clearSignals() { saveJson(KEYS.SIGNALS, []); }

  /**
   * Update a signal against a live price. Returns { changed, signal } if anything moved.
   */
  function updateSignalAgainstPrice(id, price) {
    const s = findSignal(id);
    if (!s || !['active', 'tp1_hit', 'tp2_hit'].includes(s.status)) return { changed: false };
    const entry = s.entryPrice;
    const sl = s.stopLoss;
    const tp1 = s.takeProfit.tp1;
    const tp2 = s.takeProfit.tp2;
    const tp3 = s.takeProfit.tp3;
    let newStatus = null;
    let outcome = null;
    let pnlPct = null;

    if (s.side === 'BUY') {
      if (price <= sl) { newStatus = 'sl_hit'; outcome = 'loss'; pnlPct = ((sl - entry) / entry) * 100; }
      else if (price >= tp3) { newStatus = 'tp3_hit'; outcome = 'win'; pnlPct = ((tp3 - entry) / entry) * 100; }
      else if (price >= tp2 && s.status !== 'tp2_hit') { newStatus = 'tp2_hit'; }
      else if (price >= tp1 && s.status === 'active')  { newStatus = 'tp1_hit'; }
    } else {
      if (price >= sl) { newStatus = 'sl_hit'; outcome = 'loss'; pnlPct = ((entry - sl) / entry) * 100; }
      else if (price <= tp3) { newStatus = 'tp3_hit'; outcome = 'win'; pnlPct = ((entry - tp3) / entry) * 100; }
      else if (price <= tp2 && s.status !== 'tp2_hit') { newStatus = 'tp2_hit'; }
      else if (price <= tp1 && s.status === 'active')  { newStatus = 'tp1_hit'; }
    }
    if (newStatus && newStatus !== s.status) {
      const updated = setSignalStatus(id, newStatus, { outcome, pnlPct, price });
      return { changed: true, signal: updated };
    }
    return { changed: false, signal: s };
  }

  function signalStats() {
    const all = listSignals();
    const wins = all.filter((s) => s.outcome === 'win').length;
    const losses = all.filter((s) => s.outcome === 'loss').length;
    const breakevens = all.filter((s) => s.outcome === 'breakeven').length;
    const decided = wins + losses;
    const winRate = decided ? (wins / decided) * 100 : 0;
    const avgRR = all.length ? all.reduce((s, t) => s + (t.riskReward || 0), 0) / all.length : 0;
    const avgConf = all.length ? all.reduce((s, t) => s + (t.confidence || 0), 0) / all.length : 0;
    const avgPnl = all
      .filter((s) => s.pnlPct != null)
      .reduce((s, t, _i, arr) => s + t.pnlPct / arr.length, 0);
    return {
      total: all.length,
      wins, losses, breakevens,
      winRate: +winRate.toFixed(2),
      avgRR: +avgRR.toFixed(2),
      avgConfidence: +avgConf.toFixed(1),
      avgPnlPct: +avgPnl.toFixed(2),
    };
  }

  // -------------------- Journal --------------------
  function listJournal() { return loadJson(KEYS.JOURNAL, []); }
  function addJournal(t) {
    const all = listJournal();
    const entry = Object.assign({}, t, {
      id: uid(),
      openedAt: Date.now(),
      outcome: t.outcome || 'open',
    });
    all.unshift(entry);
    saveJson(KEYS.JOURNAL, all);
    return entry;
  }
  function updateJournal(id, fields) {
    const all = listJournal();
    const idx = all.findIndex((t) => t.id === id);
    if (idx < 0) return null;
    const updated = Object.assign({}, all[idx], fields);
    if (fields.outcome && fields.outcome !== 'open' && !updated.closedAt) {
      updated.closedAt = Date.now();
    }
    all[idx] = updated;
    saveJson(KEYS.JOURNAL, all);
    return updated;
  }
  function deleteJournal(id) {
    saveJson(KEYS.JOURNAL, listJournal().filter((t) => t.id !== id));
  }

  // -------------------- Backtests --------------------
  function listBacktests() { return loadJson(KEYS.BACKTESTS, []); }
  function saveBacktest(b) {
    const all = listBacktests();
    const entry = Object.assign({}, b, { id: uid(), createdAt: Date.now() });
    // Trim trades if huge
    if (entry.trades && entry.trades.length > 200) {
      entry.trades = entry.trades.slice(-200);
    }
    all.unshift(entry);
    if (all.length > 30) all.length = 30;
    saveJson(KEYS.BACKTESTS, all);
    return entry;
  }
  function deleteBacktest(id) {
    saveJson(KEYS.BACKTESTS, listBacktests().filter((b) => b.id !== id));
  }

  // -------------------- Theme --------------------
  function getTheme() { return localStorage.getItem(KEYS.THEME) || 'dark'; }
  function setTheme(t) { localStorage.setItem(KEYS.THEME, t); }

  // -------------------- Export / Import --------------------
  function exportAll() {
    return {
      signals: listSignals(),
      journal: listJournal(),
      settings: getSettings(),
      backtests: listBacktests(),
      exportedAt: Date.now(),
    };
  }
  function importAll(payload) {
    if (!payload || typeof payload !== 'object') throw new Error('Invalid payload');
    if (Array.isArray(payload.signals)) saveJson(KEYS.SIGNALS, payload.signals);
    if (Array.isArray(payload.journal)) saveJson(KEYS.JOURNAL, payload.journal);
    if (Array.isArray(payload.backtests)) saveJson(KEYS.BACKTESTS, payload.backtests);
    if (payload.settings && typeof payload.settings === 'object') saveJson(KEYS.SETTINGS, payload.settings);
  }
  function clearAll() {
    Object.values(KEYS).forEach((k) => localStorage.removeItem(k));
  }

  window.Storage = {
    KEYS, DEFAULT_SETTINGS,
    getSettings, saveSettings, resetSettings,
    listSignals, listOpenSignals, findSignal,
    saveSignal, setSignalStatus, deleteSignal, clearSignals,
    updateSignalAgainstPrice, signalStats,
    listJournal, addJournal, updateJournal, deleteJournal,
    listBacktests, saveBacktest, deleteBacktest,
    getTheme, setTheme,
    exportAll, importAll, clearAll,
  };
})();
