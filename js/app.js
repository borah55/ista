/**
 * Main UI controller. Wires up tabs, dashboard widgets, signal handling,
 * backtest, journal, and settings.
 */
(function () {
  // ---------- Tiny helpers ----------
  const $  = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }
  function fmt(n) {
    if (n == null || !isFinite(n)) return '–';
    const a = Math.abs(n);
    if (a >= 1) return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
    if (a >= 0.01) return n.toFixed(4);
    return n.toFixed(8);
  }
  function fmtPct(n) {
    return n == null || !isFinite(n) ? '–' : (n >= 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtVol(n) {
    if (n == null) return '–';
    if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
    return n.toFixed(0);
  }
  function fmtTime(t) { return t ? new Date(t).toLocaleString() : '–'; }

  function toast(msg, type = 'info', timeoutMs = 3000) {
    const host = $('#toasts');
    if (!host) return;
    const el = document.createElement('div');
    el.className = 'toast ' + (type === 'success' ? 'success' : type === 'error' ? 'error' : type === 'warning' ? 'warning' : '');
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(() => el.remove(), timeoutMs);
  }

  function notify(title, body) {
    const settings = window.Storage.getSettings();
    if (!settings.notifyBrowser) return;
    if (!('Notification' in window)) return;
    if (Notification.permission === 'granted') {
      try { new Notification(title, { body }); } catch (_) {}
    } else if (Notification.permission !== 'denied') {
      Notification.requestPermission().then((p) => {
        if (p === 'granted') new Notification(title, { body });
      }).catch(() => {});
    }
  }
  function playSound() {
    const settings = window.Storage.getSettings();
    if (!settings.notifySound) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.frequency.value = 880;
      osc.type = 'sine';
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.5);
      osc.start(); osc.stop(ctx.currentTime + 0.5);
    } catch (_) {}
  }

  // ---------- Theme ----------
  function applyTheme(t) {
    if (t === 'auto') {
      const dark = matchMedia('(prefers-color-scheme: dark)').matches;
      document.documentElement.classList.toggle('light', !dark);
    } else {
      document.documentElement.classList.toggle('light', t === 'light');
    }
    window.Storage.setTheme(t);
    const icon = $('#themeIcon');
    if (icon) icon.textContent = document.documentElement.classList.contains('light') ? '\u263E' : '\u263C';
  }

  // ---------- Tabs ----------
  function activateTab(name) {
    $$('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    $$('.tab-pane').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + name));
    if (name === 'signals') renderSignalsTab();
    if (name === 'journal') renderJournalTab();
    if (name === 'backtest') renderBacktestHistory();
    if (name === 'settings') renderSettingsForm();
  }

  // ---------- TradingView chart ----------
  let curSymbol = 'BTCUSDT';
  let curInterval = '60';
  let tvWidget = null;

  function renderTV() {
    const host = $('#tvchart');
    if (!host || !window.TradingView) return;
    host.innerHTML = '';
    tvWidget = new TradingView.widget({
      autosize: true,
      symbol: 'BINANCE:' + curSymbol,
      interval: curInterval,
      timezone: 'Etc/UTC',
      theme: document.documentElement.classList.contains('light') ? 'light' : 'dark',
      style: '1',
      locale: 'en',
      toolbar_bg: '#0b0e14',
      enable_publishing: false,
      allow_symbol_change: true,
      hide_side_toolbar: false,
      container_id: 'tvchart',
      studies: ['MASimple@tv-basicstudies', 'RSI@tv-basicstudies', 'Volume@tv-basicstudies'],
    });
    $('#chartSymbolLabel').textContent = curSymbol;
    const tfMap = { '15': '15m', '60': '1H', '240': '4H', 'D': '1D' };
    $('#chartTfLabel').textContent = tfMap[curInterval] || curInterval;
  }

  // ---------- Dashboard widgets ----------
  function renderRows(rows, cls, showVol) {
    if (!rows || !rows.length) return '<div class="text-muted">–</div>';
    return rows.map((r) => `
      <div class="flex items-center justify-between py-1.5 border-b border-app last:border-0">
        <div>
          <div class="font-medium text-sm">${escapeHtml(r.symbol)}</div>
          <div class="text-xs text-muted">$${fmt(r.price)}</div>
        </div>
        <div class="text-right">
          <div class="tag tag-${cls}">${fmtPct(r.changePercent)}</div>
          ${showVol ? `<div class="text-xs text-muted mt-0.5">${fmtVol(r.volume)}</div>` : ''}
        </div>
      </div>`).join('');
  }

  function renderHeatmap(rows) {
    if (!rows) return;
    $('#heatmap').innerHTML = rows.slice(0, 80).map((r) => {
      const c = r.changePercent;
      const intensity = Math.min(1, Math.abs(c) / 10);
      const bg = c >= 0
        ? `rgba(34,197,94, ${0.25 + intensity * 0.6})`
        : `rgba(239,68,68, ${0.25 + intensity * 0.6})`;
      return `<div class="heatmap-cell" style="background:${bg}" title="${escapeHtml(r.symbol)} ${fmtPct(c)}">
        <div>${escapeHtml(r.base)}</div>
        <div>${fmtPct(c)}</div>
      </div>`;
    }).join('');
  }

  function renderFG(fg) {
    const host = $('#fearGreedBox');
    if (!fg || !fg.current) { host.innerHTML = '<div class="text-muted">–</div>'; return; }
    const v = fg.current.value;
    const cls = v < 25 ? 'tag-danger' : v < 45 ? 'tag-warning' : v < 55 ? 'tag-muted' : v < 75 ? 'tag-info' : 'tag-success';
    host.innerHTML = `
      <div class="flex items-center justify-between">
        <div><div class="text-3xl font-bold">${v}</div><div class="text-xs">${escapeHtml(fg.current.classification)}</div></div>
        <span class="tag ${cls}">${escapeHtml(fg.current.classification)}</span>
      </div>
      <div class="mt-2 grid grid-cols-7 gap-1 text-xs text-center">
        ${(fg.history || []).slice(0, 7).reverse().map((h) =>
          `<div class="bg-muted rounded p-1"><div class="font-bold">${h.value}</div></div>`).join('')}
      </div>`;
  }

  function renderDominance(d) {
    const host = $('#dominanceBox');
    if (!d || d.btc == null) { host.innerHTML = '<div class="text-muted">–</div>'; return; }
    host.innerHTML = `
      <div class="grid grid-cols-2 gap-2 text-center">
        <div class="bg-muted rounded p-2"><div class="text-xs text-muted">BTC.D</div><div class="text-lg font-bold">${d.btc.toFixed(2)}%</div></div>
        <div class="bg-muted rounded p-2"><div class="text-xs text-muted">ETH.D</div><div class="text-lg font-bold">${(d.eth || 0).toFixed(2)}%</div></div>
      </div>
      <div class="text-xs text-muted mt-2">Total Cap: $${fmtVol(d.totalMarketCapUsd)} &middot; 24h Vol: $${fmtVol(d.totalVolumeUsd)}</div>
      <div class="text-xs ${d.marketCapChange24hPct >= 0 ? 'text-green-400' : 'text-red-400'} mt-1">${fmtPct(d.marketCapChange24hPct)} 24h</div>`;
  }

  function renderWhales(rows) {
    const host = $('#whalesBox');
    if (!rows || !rows.length) { host.innerHTML = '<div class="text-muted">No recent whale trades.</div>'; return; }
    host.innerHTML = rows.slice(0, 12).map((t) => `
      <div class="flex items-center justify-between py-1.5 border-b border-app last:border-0">
        <div>
          <span class="tag ${t.side === 'BUY' ? 'tag-success' : 'tag-danger'}">${t.side}</span>
          <span class="text-xs text-muted ml-2">${new Date(t.time).toLocaleTimeString()}</span>
        </div>
        <div class="text-right">
          <div class="font-medium">$${fmtVol(t.quoteValue)}</div>
          <div class="text-xs text-muted">${fmt(t.qty)} @ ${fmt(t.price)}</div>
        </div>
      </div>`).join('');
  }

  function renderSpikes(rows) {
    const host = $('#spikesBox');
    if (!rows || !rows.length) { host.innerHTML = '<div class="text-muted">No volume spikes detected.</div>'; return; }
    host.innerHTML = rows.slice(0, 10).map((s) => `
      <div class="flex items-center justify-between py-1.5 border-b border-app last:border-0">
        <div>
          <div class="font-medium">${escapeHtml(s.symbol)}</div>
          <div class="text-xs text-muted">$${fmt(s.price)}</div>
        </div>
        <div class="text-right">
          <div class="tag tag-warning">${s.ratio}x avg</div>
          <div class="text-xs ${s.direction === 'BUY' ? 'text-green-400' : 'text-red-400'} mt-0.5">${s.direction}</div>
        </div>
      </div>`).join('');
  }

  async function loadDashboard() {
    try {
      const [moversR, fgR, domR, heatR, btcR, whalesR] = await Promise.allSettled([
        window.API.getMovers(10),
        window.API.getFearGreed(),
        window.API.getDominance(),
        window.API.getHeatmap(),
        window.API.getTicker24h('BTCUSDT'),
        window.API.getWhaleTrades('BTCUSDT', 250_000),
      ]);
      if (moversR.status === 'fulfilled') {
        $('#gainersBox').innerHTML = renderRows(moversR.value.gainers, 'success');
        $('#losersBox').innerHTML  = renderRows(moversR.value.losers, 'danger');
        $('#volumeBox').innerHTML  = renderRows(moversR.value.volumeLeaders, 'info', true);
      }
      if (fgR.status === 'fulfilled') renderFG(fgR.value);
      if (domR.status === 'fulfilled') renderDominance(domR.value);
      if (heatR.status === 'fulfilled') renderHeatmap(heatR.value);
      if (whalesR.status === 'fulfilled') renderWhales(whalesR.value);

      try {
        const topPairs = moversR.status === 'fulfilled'
          ? moversR.value.volumeLeaders.slice(0, 10).map((m) => m.symbol)
          : window.Storage.getSettings().pairs.split(',').map((s) => s.trim());
        const spikes = await window.API.getVolumeSpikes(topPairs, '15m', 30, 2.5);
        renderSpikes(spikes);
      } catch (_) {}

      // Summary strip
      const t = btcR.status === 'fulfilled' ? btcR.value : null;
      const fgVal = fgR.status === 'fulfilled' ? fgR.value && fgR.value.current : null;
      const stats = window.Storage.signalStats();
      const active = window.Storage.listOpenSignals().length;
      const cards = [
        { label: '24h BTC',
          value: t ? fmtPct(parseFloat(t.priceChangePercent)) : '–',
          sub: t ? '$' + fmt(parseFloat(t.lastPrice)) : '',
          cls: t && parseFloat(t.priceChangePercent) >= 0 ? 'tag-success' : 'tag-danger',
        },
        { label: 'Active Signals', value: active, sub: stats.total + ' total', cls: 'tag-info' },
        { label: 'Win Rate', value: stats.winRate.toFixed(1) + '%', sub: stats.wins + 'W / ' + stats.losses + 'L', cls: 'tag-success' },
        { label: 'Fear & Greed', value: fgVal ? fgVal.value : '–', sub: fgVal ? fgVal.classification : '', cls: 'tag-warning' },
      ];
      $('#summaryStrip').innerHTML = cards.map((c) => `
        <div class="card p-3">
          <div class="text-xs text-muted">${c.label}</div>
          <div class="flex items-center gap-2 mt-1 flex-wrap">
            <span class="text-lg font-bold">${c.value}</span>
            ${c.sub ? `<span class="tag ${c.cls}">${escapeHtml(c.sub)}</span>` : ''}
          </div>
        </div>`).join('');
    } catch (e) {
      console.error('Dashboard load failed', e);
    }
  }

  // ---------- Signal cards / lists ----------
  function statusTag(status) {
    const map = {
      active: 'tag-info', pending: 'tag-warning',
      tp1_hit: 'tag-success', tp2_hit: 'tag-success', tp3_hit: 'tag-success',
      sl_hit: 'tag-danger', closed: 'tag-muted', rejected: 'tag-muted',
    };
    return `<span class="tag ${map[status] || 'tag-muted'}">${escapeHtml(status || '')}</span>`;
  }

  function renderSignalCard(s, opts = {}) {
    const side = (s.side || '').toLowerCase();
    const tps = s.takeProfit || {};
    return `
      <div class="signal-card ${side}" data-id="${s.id || ''}">
        <div class="flex items-start justify-between mb-2">
          <div>
            <div class="font-semibold">${escapeHtml(s.symbol)}</div>
            <div class="text-xs text-muted">${escapeHtml(s.profile || '')} &middot; ${fmtTime(s.generatedAt)}</div>
          </div>
          <div class="flex flex-col items-end gap-1">
            <span class="tag ${side === 'buy' ? 'tag-success' : 'tag-danger'}">${escapeHtml(s.side)}</span>
            <span class="tag tag-info">${s.confidence}%</span>
          </div>
        </div>
        <div class="grid grid-cols-3 gap-1 text-xs mb-2">
          <div><div class="text-muted">Entry</div><div>${fmt(s.entryPrice)}</div></div>
          <div><div class="text-muted">SL</div><div class="text-red-400">${fmt(s.stopLoss)}</div></div>
          <div><div class="text-muted">RR</div><div>${s.riskReward}</div></div>
          <div><div class="text-muted">TP1</div><div class="text-green-400">${fmt(tps.tp1)}</div></div>
          <div><div class="text-muted">TP2</div><div class="text-green-400">${fmt(tps.tp2)}</div></div>
          <div><div class="text-muted">TP3</div><div class="text-green-400">${fmt(tps.tp3)}</div></div>
        </div>
        <div class="flex items-center gap-1 flex-wrap mb-2">
          <span class="tag tag-muted">${escapeHtml(s.strength || '')}</span>
          ${statusTag(s.status)}
          ${s.outcome && s.outcome !== 'pending' ? `<span class="tag ${s.outcome === 'win' ? 'tag-success' : s.outcome === 'loss' ? 'tag-danger' : 'tag-muted'}">${escapeHtml(s.outcome)}</span>` : ''}
          ${s.pnlPct != null ? `<span class="tag ${s.pnlPct >= 0 ? 'tag-success' : 'tag-danger'}">${(+s.pnlPct).toFixed(2)}%</span>` : ''}
          ${s.condition && s.condition.condition ? `<span class="tag tag-muted">${escapeHtml(s.condition.condition)}</span>` : ''}
        </div>
        ${s.factors && s.factors.length ? `
          <details class="text-xs">
            <summary class="cursor-pointer text-muted">Confluence (${s.factors.length})</summary>
            <ul class="list-disc ml-4 mt-1 space-y-0.5">
              ${s.factors.slice(0, 12).map((f) => `<li>${escapeHtml(f)}</li>`).join('')}
            </ul>
          </details>` : ''}
        ${opts.showActions !== false ? `<div class="flex gap-2 mt-2">
          ${s.id ? `<button class="btn btn-secondary text-xs" data-act="copy" data-id="${s.id}">Copy</button>` : ''}
          ${s.id ? `<button class="btn btn-secondary text-xs" data-act="journal" data-id="${s.id}">To journal</button>` : ''}
          ${s.id ? `<button class="btn btn-danger text-xs" data-act="delete" data-id="${s.id}">Delete</button>` : ''}
        </div>` : ''}
      </div>`;
  }

  function renderActiveSignals() {
    const open = window.Storage.listOpenSignals();
    $('#activeCount').textContent = open.length;
    const host = $('#activeSignalsList');
    if (!open.length) {
      host.innerHTML = '<div class="text-muted text-sm">No active signals yet. Start the engine or click Scan Now.</div>';
      return;
    }
    host.innerHTML = open.slice(0, 9).map((s) => renderSignalCard(s)).join('');
  }

  function renderSignalsTab() {
    const all = window.Storage.listSignals();
    const stats = window.Storage.signalStats();
    const cards = [
      { l: 'Total', v: stats.total },
      { l: 'Wins', v: stats.wins },
      { l: 'Losses', v: stats.losses },
      { l: 'Win Rate', v: stats.winRate.toFixed(1) + '%' },
      { l: 'Avg RR', v: stats.avgRR },
    ];
    $('#sigStats').innerHTML = cards.map((c) => `
      <div class="card p-3">
        <div class="text-xs text-muted">${c.l}</div>
        <div class="text-lg font-bold mt-1">${c.v}</div>
      </div>`).join('');

    const fStatus = $('#sigFilterStatus').value;
    const fSide = $('#sigFilterSide').value;
    let filtered = all;
    if (fStatus) filtered = filtered.filter((s) => s.status === fStatus);
    if (fSide)   filtered = filtered.filter((s) => s.side === fSide);

    const host = $('#signalsGrid');
    if (!filtered.length) {
      host.innerHTML = '<div class="text-muted text-sm">No signals match the filters.</div>';
      return;
    }
    host.innerHTML = filtered.map((s) => renderSignalCard(s)).join('');
  }

  // ---------- Engine handling ----------
  function pushSignal(signal) {
    const saved = window.Storage.saveSignal(signal);
    if (!saved) return; // dedup
    notify(`New ${signal.side} signal: ${signal.symbol}`, `Confidence ${signal.confidence}% | ${signal.strength}`);
    playSound();
    toast(`New ${signal.side} ${signal.symbol} (${signal.confidence}%)`, 'success');
    renderActiveSignals();
    renderSignalsTab();

    // Telegram broadcast (optional)
    const settings = window.Storage.getSettings();
    if (settings.telegramEnabled && settings.telegramToken && settings.telegramChatId) {
      window.API.sendTelegram(settings.telegramToken, settings.telegramChatId,
        window.API.formatSignalForTelegram(saved)).catch((e) => {
        toast('Telegram failed: ' + e.message, 'error');
      });
    }
  }

  function onSignalUpdate(signal) {
    renderActiveSignals();
    renderSignalsTab();
    const evt = signal.events && signal.events.length ? signal.events[signal.events.length - 1] : null;
    const lastEvent = evt ? evt.event : signal.status;
    toast(`${signal.symbol}: ${lastEvent}`, lastEvent === 'sl_hit' ? 'error' : 'success');
  }

  function setEngineStatus(on) {
    $('#engineDot').classList.toggle('off', !on);
    $('#engineStatus').textContent = on ? 'engine running' : 'engine off';
    $('#engineToggle').textContent = on ? 'Stop Engine' : 'Start Engine';
    $('#engineToggle').classList.toggle('btn-danger', on);
    $('#engineToggle').classList.toggle('btn-primary', !on);
  }

  function startEngine() {
    const settings = window.Storage.getSettings();
    const pairs = (settings.pairs || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
    if (!pairs.length) { toast('Configure pairs in Settings first', 'warning'); return; }
    window.Engine.start(pairs, {
      profile: settings.profile,
      minConfidence: parseInt(settings.minConfidence, 10),
      minRR: parseFloat(settings.minRR),
      intervalMs: Math.max(20, parseInt(settings.intervalSec, 10)) * 1000,
      onScanComplete: () => { /* no-op */ },
    }, pushSignal, onSignalUpdate);
    setEngineStatus(true);
    toast(`Engine started, scanning ${pairs.length} pairs`, 'success');
  }
  function stopEngine() {
    window.Engine.stop();
    setEngineStatus(false);
    toast('Engine stopped', 'info');
  }
  function toggleEngine() { window.Engine.isRunning() ? stopEngine() : startEngine(); }

  async function scanOnce() {
    const settings = window.Storage.getSettings();
    const pairs = (settings.pairs || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
    if (!pairs.length) { toast('Configure pairs in Settings first', 'warning'); return; }
    toast(`Scanning ${pairs.length} pairs...`, 'info');
    const btn = $('#scanOnceBtn');
    btn.disabled = true;
    let found = 0;
    for (const symbol of pairs) {
      try {
        const r = await window.Engine.analyzePair(symbol, {
          profile: settings.profile,
          minConfidence: parseInt(settings.minConfidence, 10),
          minRR: parseFloat(settings.minRR),
        });
        if (r.tradable) { pushSignal(r); found++; }
      } catch (e) {
        console.warn('scan ' + symbol, e);
      }
    }
    btn.disabled = false;
    toast(`Scan complete - ${found} new signal(s)`, found ? 'success' : 'info');
  }

  // ---------- Analyze tab ----------
  async function runAnalyze(form) {
    const fd = new FormData(form);
    const symbol = String(fd.get('symbol') || '').trim().toUpperCase();
    const profile = String(fd.get('profile') || 'intraday');
    const minConfidence = parseInt(fd.get('minConfidence') || '70', 10);
    const minRR = parseFloat(fd.get('minRR') || '1.5');
    const host = $('#analyzeResult');
    host.innerHTML = '<div class="card p-4 text-muted">Analyzing...</div>';

    try {
      const r = await window.Engine.analyzePair(symbol, { profile, minConfidence, minRR });
      host.innerHTML = renderAnalyzeResult(r);
      if (r.tradable) {
        host.querySelector('[data-act="save"]')?.addEventListener('click', () => {
          pushSignal(r);
          toast('Signal saved', 'success');
        });
      }
    } catch (e) {
      host.innerHTML = `<div class="card p-4 text-red-400">Error: ${escapeHtml(e.message)}</div>`;
    }
  }

  function renderAnalyzeResult(r) {
    if (r.error) {
      return `<div class="card p-4 text-red-400">Error: ${escapeHtml(r.error)}</div>`;
    }
    if (r.condition && /SIDEWAYS|LOW_VOLUME/.test(r.condition.condition || '')) {
      return `<div class="card p-4">
        <div class="no-trade-banner">
          <div class="text-3xl mb-1">&#9888;</div>
          <div class="font-bold mb-1 text-warning">NO TRADE ZONE</div>
          <div class="text-sm">${escapeHtml(r.condition.reason || 'Market Moving Sideways')}</div>
          <div class="text-xs text-muted mt-2">Symbol: ${escapeHtml(r.symbol)} &middot; Profile: ${escapeHtml(r.profile || '')}</div>
        </div>
      </div>`;
    }
    if (!r.tradable) {
      return `<div class="card p-4">
        <div class="font-medium">${escapeHtml(r.symbol)} - no qualifying setup</div>
        <div class="text-xs text-muted mt-1">${escapeHtml(r.reason || '')}</div>
      </div>`;
    }
    const settings = window.Storage.getSettings();
    const risk = Math.abs(r.entryPrice - r.stopLoss);
    const positionSize = settings.accountBalance && settings.riskPerTradePct
      ? (settings.accountBalance * (settings.riskPerTradePct / 100)) / risk
      : null;
    return `
      <div class="signal-card ${(r.side || '').toLowerCase()}">
        <div class="flex items-start justify-between mb-3 flex-wrap gap-2">
          <div>
            <div class="text-lg font-bold">${escapeHtml(r.symbol)}</div>
            <div class="text-xs text-muted">${escapeHtml(r.profile)} &middot; ${fmtTime(r.generatedAt)}</div>
          </div>
          <div class="flex items-center gap-2 flex-wrap">
            <span class="tag ${r.side === 'BUY' ? 'tag-success' : 'tag-danger'}">${r.side}</span>
            <span class="tag tag-info">${r.strength}</span>
            <span class="tag tag-muted">${r.confidence}% conf</span>
            <span class="tag tag-muted">RR ${r.riskReward}</span>
          </div>
        </div>
        <div class="grid grid-cols-2 md:grid-cols-3 gap-2 text-sm mb-3">
          <div class="bg-muted rounded p-2"><div class="text-xs text-muted">Entry</div><div class="font-bold">${fmt(r.entryPrice)}</div></div>
          <div class="bg-muted rounded p-2"><div class="text-xs text-muted">Stop Loss</div><div class="font-bold text-red-400">${fmt(r.stopLoss)}</div></div>
          <div class="bg-muted rounded p-2"><div class="text-xs text-muted">RR</div><div class="font-bold">${r.riskReward}</div></div>
          <div class="bg-muted rounded p-2"><div class="text-xs text-muted">TP1</div><div class="font-bold text-green-400">${fmt(r.takeProfit.tp1)}</div></div>
          <div class="bg-muted rounded p-2"><div class="text-xs text-muted">TP2</div><div class="font-bold text-green-400">${fmt(r.takeProfit.tp2)}</div></div>
          <div class="bg-muted rounded p-2"><div class="text-xs text-muted">TP3</div><div class="font-bold text-green-400">${fmt(r.takeProfit.tp3)}</div></div>
        </div>
        ${positionSize ? `<div class="text-xs text-muted mb-3">Suggested size at ${settings.riskPerTradePct}% risk on $${fmt(settings.accountBalance)}: <strong>${fmt(positionSize)}</strong> units (risk per unit: ${fmt(risk)})</div>` : ''}
        <div class="text-sm">
          <div class="text-xs text-muted mb-1">Confluence (${r.agreementPct}% MTF agreement)</div>
          <ul class="list-disc ml-5 space-y-0.5 text-sm">
            ${(r.factors || []).map((f) => `<li>${escapeHtml(f)}</li>`).join('')}
          </ul>
        </div>
        <div class="text-xs text-muted mt-3">Market: ${escapeHtml(r.condition && r.condition.condition || 'n/a')} &middot; Structure: ${escapeHtml(r.structure && r.structure.trend || 'n/a')}</div>
        <div class="flex gap-2 mt-3">
          <button data-act="save" class="btn btn-primary text-sm">Save signal</button>
        </div>
      </div>`;
  }

  // ---------- Backtest ----------
  async function runBacktest(form) {
    const fd = new FormData(form);
    const params = {
      symbol: String(fd.get('symbol') || '').trim().toUpperCase(),
      interval: String(fd.get('interval') || '1h'),
      limit: parseInt(fd.get('limit') || '1000', 10),
      minConfidence: parseInt(fd.get('minConfidence') || '70', 10),
      minRR: parseFloat(fd.get('minRR') || '1.5'),
      onProgress: (p) => { $('#btBar').style.width = (p * 100).toFixed(0) + '%'; },
    };
    $('#btProgress').classList.remove('hidden');
    $('#btResults').classList.add('hidden');
    $('#btBar').style.width = '0%';
    try {
      const r = await window.Backtest.run(params);
      if (r.error) { toast(r.error, 'error'); return; }
      window.Storage.saveBacktest(r);
      showBacktestResults(r);
      renderBacktestHistory();
    } catch (e) {
      toast('Backtest failed: ' + e.message, 'error');
    } finally {
      $('#btProgress').classList.add('hidden');
    }
  }

  function showBacktestResults(r) {
    const cards = [
      { l: 'Symbol', v: escapeHtml(r.symbol) + ' ' + escapeHtml(r.interval) },
      { l: 'Candles', v: r.candlesUsed },
      { l: 'Total Signals', v: r.totalSignals },
      { l: 'Wins', v: r.wins, cls: 'text-green-400' },
      { l: 'Losses', v: r.losses, cls: 'text-red-400' },
      { l: 'Win Rate', v: r.winRate + '%' },
      { l: 'Avg RR', v: r.avgRR },
      { l: 'Net PnL %', v: r.netPnlPct + '%', cls: r.netPnlPct >= 0 ? 'text-green-400' : 'text-red-400' },
    ];
    $('#btSummary').innerHTML = cards.map((c) => `
      <div><div class="text-xs text-muted">${c.l}</div><div class="font-bold ${c.cls || ''}">${c.v}</div></div>`).join('');

    const trades = (r.trades || []).slice(-200);
    $('#btTrades').innerHTML = trades.length
      ? `<table class="w-full">
          <thead><tr>
            <th>Time</th><th>Side</th><th>Entry</th><th>SL</th><th>TP1</th><th>RR</th><th>Result</th><th>PnL%</th><th>Bars</th>
          </tr></thead>
          <tbody>${trades.map((t) => `<tr>
            <td>${fmtTime(t.time)}</td>
            <td><span class="tag ${t.side === 'BUY' ? 'tag-success' : 'tag-danger'}">${t.side}</span></td>
            <td>${fmt(t.entry)}</td><td>${fmt(t.sl)}</td><td>${fmt(t.tp1)}</td>
            <td>${t.rr}</td>
            <td><span class="tag ${t.outcome === 'win' ? 'tag-success' : t.outcome === 'loss' ? 'tag-danger' : 'tag-muted'}">${t.hit}</span></td>
            <td class="${t.pnlPct >= 0 ? 'text-green-400' : 'text-red-400'}">${t.pnlPct.toFixed(2)}%</td>
            <td>${t.barsHeld}</td>
          </tr>`).join('')}</tbody></table>`
      : '<div class="text-muted">No trades.</div>';
    $('#btResults').classList.remove('hidden');
  }

  function renderBacktestHistory() {
    const list = window.Storage.listBacktests();
    const host = $('#btHistory');
    if (!list.length) { host.innerHTML = '<div class="text-muted">No saved runs yet.</div>'; return; }
    host.innerHTML = `<div class="table-wrap"><table class="w-full">
      <thead><tr><th>Time</th><th>Symbol</th><th>Interval</th><th>Signals</th><th>WR</th><th>RR</th><th>Net %</th><th></th></tr></thead>
      <tbody>${list.map((b) => `<tr data-id="${b.id}">
        <td>${fmtTime(b.createdAt)}</td>
        <td>${escapeHtml(b.symbol)}</td>
        <td>${escapeHtml(b.interval)}</td>
        <td>${b.totalSignals}</td>
        <td>${b.winRate}%</td>
        <td>${b.avgRR}</td>
        <td class="${b.netPnlPct >= 0 ? 'text-green-400' : 'text-red-400'}">${b.netPnlPct}%</td>
        <td>
          <button class="btn btn-secondary text-xs" data-act="view">View</button>
          <button class="btn btn-danger text-xs" data-act="del">x</button>
        </td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  // ---------- Journal ----------
  function renderJournalTab() {
    const list = window.Storage.listJournal();
    const host = $('#journalTable');
    if (!list.length) { host.innerHTML = '<div class="text-muted">No trades yet.</div>'; return; }
    host.innerHTML = `<table class="w-full">
      <thead><tr><th>Opened</th><th>Symbol</th><th>Side</th><th>Entry</th><th>Exit</th><th>SL</th><th>TP</th><th>Size</th><th>Outcome</th><th>PnL%</th><th></th></tr></thead>
      <tbody>${list.map((t) => `<tr data-id="${t.id}">
        <td>${fmtTime(t.openedAt)}</td>
        <td>${escapeHtml(t.symbol)}</td>
        <td><span class="tag ${t.side === 'BUY' ? 'tag-success' : 'tag-danger'}">${t.side}</span></td>
        <td>${fmt(t.entry_price)}</td>
        <td>${t.exit_price != null ? `<input type="number" step="any" class="input text-xs" data-field="exit_price" value="${t.exit_price}" />` : `<input type="number" step="any" class="input text-xs" data-field="exit_price" placeholder="Exit" />`}</td>
        <td>${t.stop_loss != null ? fmt(t.stop_loss) : '–'}</td>
        <td>${t.take_profit != null ? fmt(t.take_profit) : '–'}</td>
        <td>${t.size != null ? fmt(t.size) : '–'}</td>
        <td>
          <select class="input text-xs" data-field="outcome">
            ${['open', 'win', 'loss', 'breakeven', 'cancelled'].map((o) => `<option ${o === t.outcome ? 'selected' : ''}>${o}</option>`).join('')}
          </select>
        </td>
        <td class="${(t.pnl_pct || 0) >= 0 ? 'text-green-400' : 'text-red-400'}">${t.pnl_pct != null ? (+t.pnl_pct).toFixed(2) + '%' : '–'}</td>
        <td><button class="btn btn-danger text-xs" data-act="del">x</button></td>
      </tr>`).join('')}</tbody></table>`;
  }

  function bindJournal() {
    $('#journalForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const t = {
        symbol: String(fd.get('symbol') || '').toUpperCase(),
        side: fd.get('side'),
        entry_price: parseFloat(fd.get('entry_price')),
        stop_loss: fd.get('stop_loss') ? parseFloat(fd.get('stop_loss')) : null,
        take_profit: fd.get('take_profit') ? parseFloat(fd.get('take_profit')) : null,
        size: fd.get('size') ? parseFloat(fd.get('size')) : null,
        notes: $('#journalNotes').value || null,
      };
      window.Storage.addJournal(t);
      e.target.reset();
      $('#journalNotes').value = '';
      renderJournalTab();
      toast('Journal entry added', 'success');
    });

    $('#journalTable').addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-id]');
      if (!tr) return;
      if (e.target.dataset.act === 'del') {
        if (!confirm('Delete this trade?')) return;
        window.Storage.deleteJournal(tr.dataset.id);
        renderJournalTab();
      }
    });
    $('#journalTable').addEventListener('change', (e) => {
      const tr = e.target.closest('tr[data-id]');
      if (!tr) return;
      const field = e.target.dataset.field;
      if (!field) return;
      const id = tr.dataset.id;
      const updates = {};
      if (field === 'exit_price') {
        const exit = parseFloat(e.target.value);
        const t = window.Storage.listJournal().find((x) => x.id === id);
        if (t && isFinite(exit) && t.entry_price) {
          updates.exit_price = exit;
          updates.pnl_pct = t.side === 'BUY'
            ? ((exit - t.entry_price) / t.entry_price) * 100
            : ((t.entry_price - exit) / t.entry_price) * 100;
        }
      } else {
        updates[field] = e.target.value;
      }
      window.Storage.updateJournal(id, updates);
      renderJournalTab();
    });
  }

  // ---------- Settings ----------
  function renderSettingsForm() {
    const s = window.Storage.getSettings();
    const form = $('#settingsForm');
    form.elements['pairs'].value = s.pairs;
    form.elements['profile'].value = s.profile;
    form.elements['minConfidence'].value = s.minConfidence;
    form.elements['minRR'].value = s.minRR;
    form.elements['intervalSec'].value = s.intervalSec;
    form.elements['accountBalance'].value = s.accountBalance;
    form.elements['riskPerTradePct'].value = s.riskPerTradePct;
    form.elements['notifyBrowser'].checked = !!s.notifyBrowser;
    form.elements['notifySound'].checked = !!s.notifySound;
    form.elements['autoEngine'].checked = !!s.autoEngine;

    const tform = $('#telegramForm');
    tform.elements['telegramEnabled'].checked = !!s.telegramEnabled;
    tform.elements['telegramToken'].value = s.telegramToken || '';
    tform.elements['telegramChatId'].value = s.telegramChatId || '';
  }

  function saveSettingsFromForm() {
    const f = $('#settingsForm').elements;
    const t = $('#telegramForm').elements;
    const merged = window.Storage.saveSettings({
      pairs: f['pairs'].value,
      profile: f['profile'].value,
      minConfidence: parseInt(f['minConfidence'].value, 10),
      minRR: parseFloat(f['minRR'].value),
      intervalSec: parseInt(f['intervalSec'].value, 10),
      accountBalance: parseFloat(f['accountBalance'].value || '0'),
      riskPerTradePct: parseFloat(f['riskPerTradePct'].value || '1'),
      notifyBrowser: f['notifyBrowser'].checked,
      notifySound: f['notifySound'].checked,
      autoEngine: f['autoEngine'].checked,
      telegramEnabled: t['telegramEnabled'].checked,
      telegramToken: t['telegramToken'].value.trim(),
      telegramChatId: t['telegramChatId'].value.trim(),
    });
    toast('Settings saved', 'success');
    return merged;
  }

  // ---------- Bind everything ----------
  function bind() {
    // Theme
    applyTheme(window.Storage.getTheme());
    $('#themeToggle').addEventListener('click', () => {
      const cur = window.Storage.getTheme();
      applyTheme(cur === 'light' ? 'dark' : 'light');
      renderTV();
    });

    // Tabs
    $$('.tab-btn').forEach((b) => b.addEventListener('click', () => activateTab(b.dataset.tab)));

    // Symbol selector for chart
    const symList = window.Storage.getSettings().pairs.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
    const symSel = $('#chartSymbol');
    symSel.innerHTML = symList.map((s) => `<option ${s === curSymbol ? 'selected' : ''}>${s}</option>`).join('');
    symSel.addEventListener('change', (e) => { curSymbol = e.target.value; renderTV(); });
    $$('.tf-btn').forEach((b) => b.addEventListener('click', () => { curInterval = b.dataset.tf; renderTV(); }));

    // Engine controls
    $('#engineToggle').addEventListener('click', toggleEngine);
    $('#scanOnceBtn').addEventListener('click', scanOnce);

    // Active signals actions (event delegation on dashboard + signals tab)
    document.body.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const id = btn.dataset.id;
      const act = btn.dataset.act;
      if (act === 'delete' && id) {
        if (confirm('Delete this signal?')) {
          window.Storage.deleteSignal(id);
          renderActiveSignals();
          renderSignalsTab();
        }
      } else if (act === 'copy' && id) {
        const s = window.Storage.findSignal(id);
        if (s) {
          const txt = window.API.formatSignalForTelegram(s);
          navigator.clipboard.writeText(txt).then(() => toast('Copied to clipboard', 'success'),
            () => toast('Copy failed', 'error'));
        }
      } else if (act === 'journal' && id) {
        const s = window.Storage.findSignal(id);
        if (s) {
          window.Storage.addJournal({
            symbol: s.symbol, side: s.side, entry_price: s.entryPrice,
            stop_loss: s.stopLoss, take_profit: s.takeProfit && s.takeProfit.tp1,
            notes: 'From signal #' + s.id,
          });
          toast('Added to journal', 'success');
          renderJournalTab();
        }
      } else if (act === 'view' && btn.closest('#btHistory')) {
        const id = btn.closest('tr').dataset.id;
        const b = window.Storage.listBacktests().find((x) => x.id === id);
        if (b) showBacktestResults(b);
      } else if (act === 'del' && btn.closest('#btHistory')) {
        const id = btn.closest('tr').dataset.id;
        if (confirm('Delete this backtest?')) {
          window.Storage.deleteBacktest(id);
          renderBacktestHistory();
        }
      }
    });

    // Analyze form
    $('#analyzeForm').addEventListener('submit', (e) => { e.preventDefault(); runAnalyze(e.target); });

    // Backtest form
    $('#btForm').addEventListener('submit', (e) => { e.preventDefault(); runBacktest(e.target); });

    // Signals tab filters
    $('#sigFilterStatus').addEventListener('change', renderSignalsTab);
    $('#sigFilterSide').addEventListener('change', renderSignalsTab);
    $('#clearSignalsBtn').addEventListener('click', () => {
      if (confirm('Delete all signal history?')) {
        window.Storage.clearSignals();
        renderActiveSignals();
        renderSignalsTab();
        toast('Signal history cleared', 'info');
      }
    });

    // Journal
    bindJournal();

    // Settings
    $('#saveSettingsBtn').addEventListener('click', () => { saveSettingsFromForm(); });
    $('#resetBtn').addEventListener('click', () => {
      if (confirm('Reset all settings, signals, journal, backtests? This cannot be undone.')) {
        window.Storage.clearAll();
        toast('Everything cleared', 'info');
        setTimeout(() => location.reload(), 800);
      }
    });
    $('#exportBtn').addEventListener('click', () => {
      const data = window.Storage.exportAll();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `ista-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });
    $('#importInput').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const text = await file.text();
      try {
        window.Storage.importAll(JSON.parse(text));
        toast('Imported', 'success');
        location.reload();
      } catch (err) { toast('Import failed: ' + err.message, 'error'); }
    });
    $('#telegramTestBtn').addEventListener('click', async () => {
      const t = $('#telegramForm').elements;
      const token = t['telegramToken'].value.trim();
      const chatId = t['telegramChatId'].value.trim();
      if (!token || !chatId) { toast('Enter token and chat id first', 'warning'); return; }
      try {
        await window.API.sendTelegram(token, chatId, '*ISTA test message* - if you see this, your bot is working!');
        toast('Test message sent', 'success');
      } catch (e) { toast('Failed: ' + e.message, 'error'); }
    });
  }

  // ---------- Boot ----------
  document.addEventListener('DOMContentLoaded', () => {
    bind();
    renderTV();
    renderActiveSignals();
    renderJournalTab();
    renderBacktestHistory();
    renderSettingsForm();
    loadDashboard();
    setInterval(loadDashboard, 60_000);

    // Auto-start engine if configured
    const settings = window.Storage.getSettings();
    if (settings.autoEngine) {
      setTimeout(startEngine, 1500);
    }
    // Ask politely for notifications later
    if ('Notification' in window && Notification.permission === 'default') {
      setTimeout(() => Notification.requestPermission().catch(() => {}), 5000);
    }
  });
})();
