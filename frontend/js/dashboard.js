/* Dashboard logic - depends on layout.js, api.js */

(function () {
  const fmt = (n) => {
    if (n == null || !isFinite(n)) return '–';
    const a = Math.abs(n);
    if (a >= 1) return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
    if (a >= 0.01) return n.toFixed(4);
    return n.toFixed(8);
  };
  const fmtPct = (n) => (n == null || !isFinite(n) ? '–' : (n >= 0 ? '+' : '') + n.toFixed(2) + '%');
  const fmtVol = (n) => {
    if (n == null) return '–';
    if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
    return n.toFixed(0);
  };
  const escape = window.Layout.escapeHtml;

  let tvWidget = null;
  let curSymbol = 'BTCUSDT';
  let curInterval = '60';

  function renderTradingView(symbol, interval) {
    document.getElementById('tvchart').innerHTML = '';
    tvWidget = new TradingView.widget({
      autosize: true,
      symbol: 'BINANCE:' + symbol,
      interval: interval,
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
    document.getElementById('chartSymbolLabel').textContent = symbol;
    const tfMap = { '15': '15m', '60': '1H', '240': '4H', 'D': '1D' };
    document.getElementById('chartTfLabel').textContent = tfMap[interval] || interval;
  }

  function renderSummaryStrip(stats) {
    const cards = [
      { label: '24h BTC', value: stats.btcChange != null ? fmtPct(stats.btcChange) : '–',
        sub: stats.btcPrice ? '$' + fmt(stats.btcPrice) : '',
        cls: stats.btcChange >= 0 ? 'tag-success' : 'tag-danger' },
      { label: 'Active Signals', value: stats.active != null ? stats.active : '–',
        sub: stats.tradable != null ? `${stats.tradable} tradable` : '',
        cls: 'tag-info' },
      { label: 'Win Rate', value: stats.winRate != null ? stats.winRate.toFixed(1) + '%' : '–',
        sub: stats.totalSignals != null ? `${stats.totalSignals} signals` : '',
        cls: 'tag-success' },
      { label: 'Fear & Greed', value: stats.fearGreed != null ? stats.fearGreed : '–',
        sub: stats.fearGreedClass || '',
        cls: 'tag-warning' },
    ];
    document.getElementById('summaryStrip').innerHTML = cards
      .map((c) => `
        <div class="card p-3">
          <div class="text-xs text-muted">${c.label}</div>
          <div class="flex items-center gap-2 mt-1">
            <span class="text-lg font-bold">${c.value}</span>
            ${c.sub ? `<span class="tag ${c.cls}">${c.sub}</span>` : ''}
          </div>
        </div>`)
      .join('');
  }

  function renderSignal(signal) {
    document.getElementById('signalTimestamp').textContent = new Date().toLocaleTimeString();
    if (!signal) {
      document.getElementById('signalBody').innerHTML = '<div class="text-muted">No signal.</div>';
      return;
    }

    if (signal.condition && /SIDEWAYS|LOW_VOLUME/.test(signal.condition.condition || '')) {
      document.getElementById('signalBody').innerHTML = `
        <div class="no-trade-banner">
          <div class="text-2xl mb-1">⚠️</div>
          <div class="font-semibold mb-1 text-warning">NO TRADE ZONE</div>
          <div class="text-sm">${escape(signal.condition.reason || 'Market Moving Sideways')}</div>
        </div>`;
      return;
    }

    if (!signal.tradable) {
      document.getElementById('signalBody').innerHTML = `
        <div class="text-muted">
          <div class="font-medium text-app">No qualifying setup</div>
          <div class="text-xs mt-1">${escape(signal.reason || 'Confidence below threshold.')}</div>
        </div>`;
      return;
    }

    const sideClass = signal.side === 'BUY' ? 'tag-success' : 'tag-danger';
    const tps = signal.takeProfit;
    document.getElementById('signalBody').innerHTML = `
      <div class="flex items-center justify-between mb-2">
        <div class="flex items-center gap-2">
          <span class="tag ${sideClass}">${signal.side}</span>
          <span class="tag tag-info">${signal.strength}</span>
          <span class="text-xs text-muted">${escape(signal.profile)}</span>
        </div>
        <div class="text-right">
          <div class="text-xs text-muted">Confidence</div>
          <div class="font-bold">${signal.confidence}%</div>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2 text-xs">
        <div class="bg-muted rounded p-2"><div class="text-muted">Entry</div><div class="font-bold">${fmt(signal.entryPrice)}</div></div>
        <div class="bg-muted rounded p-2"><div class="text-muted">Stop</div><div class="font-bold text-red-400">${fmt(signal.stopLoss)}</div></div>
        <div class="bg-muted rounded p-2"><div class="text-muted">TP1</div><div class="font-bold text-green-400">${fmt(tps.tp1)}</div></div>
        <div class="bg-muted rounded p-2"><div class="text-muted">TP2</div><div class="font-bold text-green-400">${fmt(tps.tp2)}</div></div>
        <div class="bg-muted rounded p-2"><div class="text-muted">TP3</div><div class="font-bold text-green-400">${fmt(tps.tp3)}</div></div>
        <div class="bg-muted rounded p-2"><div class="text-muted">RR</div><div class="font-bold">${signal.riskReward}</div></div>
      </div>
      <div class="mt-3 text-xs">
        <div class="text-muted mb-1">Confluence (${signal.agreementPct}% MTF)</div>
        <ul class="list-disc ml-4 space-y-0.5">
          ${(signal.factors || []).slice(0, 8).map((f) => `<li>${escape(f)}</li>`).join('')}
        </ul>
      </div>`;
  }

  function renderActiveSignals(list) {
    const host = document.getElementById('activeSignalsList');
    if (!list || !list.length) {
      host.innerHTML = '<div class="text-muted text-sm">No active signals right now. Engine is scanning…</div>';
      return;
    }
    host.innerHTML = list.slice(0, 9).map(renderSignalCard).join('');
  }

  function renderSignalCard(s) {
    const side = (s.side || '').toLowerCase();
    const tps = s.takeProfit || { tp1: s.tp1, tp2: s.tp2, tp3: s.tp3 };
    const cls = side === 'buy' ? 'buy' : 'sell';
    const status = s.status || (s.tradable ? 'active' : 'pending');
    return `
      <div class="signal-card ${cls}" data-id="${s.id || ''}">
        <div class="flex items-start justify-between mb-2">
          <div>
            <div class="font-semibold">${escape(s.symbol)}</div>
            <div class="text-xs text-muted">${escape(s.profile || '')} · ${new Date(s.generatedAt || s.generated_at || Date.now()).toLocaleString()}</div>
          </div>
          <div class="flex flex-col items-end gap-1">
            <span class="tag ${side === 'buy' ? 'tag-success' : 'tag-danger'}">${escape(s.side)}</span>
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
        <div class="flex items-center gap-1 flex-wrap">
          <span class="tag tag-muted">${escape(s.strength || '')}</span>
          <span class="tag tag-muted">${escape(status)}</span>
          ${s.marketCondition ? `<span class="tag tag-muted">${escape(s.marketCondition)}</span>` : ''}
        </div>
      </div>`;
  }

  function renderMovers(data) {
    document.getElementById('gainersBox').innerHTML = renderRows(data.gainers, 'success');
    document.getElementById('losersBox').innerHTML = renderRows(data.losers, 'danger');
    document.getElementById('volumeBox').innerHTML = renderRows(data.volumeLeaders, 'info', true);
  }

  function renderRows(rows, cls, showVol = false) {
    if (!rows || !rows.length) return '<div class="text-muted">–</div>';
    return rows
      .map((r) => `
        <div class="flex items-center justify-between py-1.5 border-b border-app last:border-0">
          <div>
            <div class="font-medium text-sm">${escape(r.symbol)}</div>
            <div class="text-xs text-muted">$${fmt(r.price)}</div>
          </div>
          <div class="text-right">
            <div class="tag tag-${cls}">${fmtPct(r.changePercent)}</div>
            ${showVol ? `<div class="text-xs text-muted mt-0.5">${fmtVol(r.volume)}</div>` : ''}
          </div>
        </div>`)
      .join('');
  }

  function renderHeatmap(rows) {
    if (!rows) return;
    const host = document.getElementById('heatmap');
    host.innerHTML = rows.slice(0, 80).map((r) => {
      const c = r.changePercent;
      const intensity = Math.min(1, Math.abs(c) / 10);
      const bg = c >= 0
        ? `rgba(34,197,94, ${0.25 + intensity * 0.6})`
        : `rgba(239,68,68, ${0.25 + intensity * 0.6})`;
      return `<div class="heatmap-cell" style="background:${bg}" title="${escape(r.symbol)} ${fmtPct(c)}">
        <div class="font-bold">${escape(r.base)}</div>
        <div>${fmtPct(c)}</div>
      </div>`;
    }).join('');
  }

  function renderFG(fg) {
    const host = document.getElementById('fearGreedBox');
    if (!fg || !fg.current) { host.innerHTML = '<div class="text-muted">–</div>'; return; }
    const v = fg.current.value;
    const cls = v < 25 ? 'tag-danger' : v < 45 ? 'tag-warning' : v < 55 ? 'tag-muted' : v < 75 ? 'tag-info' : 'tag-success';
    host.innerHTML = `
      <div class="flex items-center justify-between">
        <div><div class="text-3xl font-bold">${v}</div><div class="text-xs">${escape(fg.current.classification)}</div></div>
        <span class="tag ${cls}">${escape(fg.current.classification)}</span>
      </div>
      <div class="mt-2 grid grid-cols-7 gap-1 text-xs text-center">
        ${(fg.history || []).slice(0, 7).reverse().map((h) => `
          <div class="bg-muted rounded p-1">
            <div class="font-bold">${h.value}</div>
          </div>`).join('')}
      </div>`;
  }

  function renderDominance(d) {
    const host = document.getElementById('dominanceBox');
    if (!d || d.btc == null) { host.innerHTML = '<div class="text-muted">–</div>'; return; }
    host.innerHTML = `
      <div class="grid grid-cols-2 gap-2 text-center">
        <div class="bg-muted rounded p-2"><div class="text-xs text-muted">BTC.D</div><div class="text-lg font-bold">${d.btc.toFixed(2)}%</div></div>
        <div class="bg-muted rounded p-2"><div class="text-xs text-muted">ETH.D</div><div class="text-lg font-bold">${(d.eth || 0).toFixed(2)}%</div></div>
      </div>
      <div class="text-xs text-muted mt-2">Total Cap: $${fmtVol(d.totalMarketCapUsd)} · 24h Vol: $${fmtVol(d.totalVolumeUsd)}</div>
      <div class="text-xs ${d.marketCapChange24hPct >= 0 ? 'text-green-400' : 'text-red-400'} mt-1">${fmtPct(d.marketCapChange24hPct)} 24h</div>`;
  }

  function renderWhales(rows) {
    const host = document.getElementById('whalesBox');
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
    const host = document.getElementById('spikesBox');
    if (!rows || !rows.length) { host.innerHTML = '<div class="text-muted">No volume spikes detected.</div>'; return; }
    host.innerHTML = rows.slice(0, 10).map((s) => `
      <div class="flex items-center justify-between py-1.5 border-b border-app last:border-0">
        <div>
          <div class="font-medium">${escape(s.symbol)}</div>
          <div class="text-xs text-muted">$${fmt(s.price)}</div>
        </div>
        <div class="text-right">
          <div class="tag tag-warning">${s.ratio}× avg</div>
          <div class="text-xs ${s.direction === 'BUY' ? 'text-green-400' : 'text-red-400'} mt-0.5">${s.direction}</div>
        </div>
      </div>`).join('');
  }

  function renderMacro(macro) {
    const host = document.getElementById('macroGrid');
    if (!macro) { host.innerHTML = '<div class="text-muted">–</div>'; return; }
    host.innerHTML = Object.entries(macro).map(([id, m]) => {
      if (!m || m.error || m.price == null) return `<div class="bg-muted rounded p-2 text-center"><div class="text-xs text-muted">${escape(m?.label || id)}</div><div class="text-sm">–</div></div>`;
      const cls = (m.changePercent || 0) >= 0 ? 'text-green-400' : 'text-red-400';
      return `<div class="bg-muted rounded p-2">
        <div class="text-xs text-muted">${escape(m.label || id)}</div>
        <div class="text-sm font-bold">${fmt(m.price)}</div>
        <div class="text-xs ${cls}">${fmtPct(m.changePercent)}</div>
      </div>`;
    }).join('');
  }

  // ----------- Init -----------
  async function loadDashboard() {
    try {
      const [movers, fg, dom, heatmap, macro, whales, active, stats, btcTicker] = await Promise.allSettled([
        window.API.movers(10),
        window.API.fearGreed(),
        window.API.dominance(),
        window.API.heatmap(),
        window.API.macro(),
        window.API.whales('BTCUSDT', 250000),
        window.API.activeSignals(),
        window.API.signalStats(30),
        window.API.ticker('BTCUSDT'),
      ]);

      if (movers.status === 'fulfilled') renderMovers(movers.value);
      if (fg.status === 'fulfilled') renderFG(fg.value);
      if (dom.status === 'fulfilled') renderDominance(dom.value);
      if (heatmap.status === 'fulfilled') renderHeatmap(heatmap.value);
      if (macro.status === 'fulfilled') renderMacro(macro.value);
      if (whales.status === 'fulfilled') renderWhales(whales.value);
      if (active.status === 'fulfilled') renderActiveSignals(active.value);

      // Volume spikes (use top vol leaders to scan)
      try {
        const topPairs = movers.status === 'fulfilled'
          ? movers.value.volumeLeaders.slice(0, 10).map((m) => m.symbol).join(',')
          : 'BTCUSDT,ETHUSDT,SOLUSDT,BNBUSDT,XRPUSDT,DOGEUSDT,ADAUSDT,AVAXUSDT,LINKUSDT,MATICUSDT';
        const spikes = await window.API.volumeSpikes({ pairs: topPairs, interval: '15m' });
        renderSpikes(spikes);
      } catch (_) {}

      // Summary strip
      const t = btcTicker.status === 'fulfilled' ? btcTicker.value : null;
      const fgValue = fg.status === 'fulfilled' ? fg.value?.current : null;
      const sStats = stats.status === 'fulfilled' ? stats.value : {};
      const aSig = active.status === 'fulfilled' ? active.value : [];
      renderSummaryStrip({
        btcPrice: t ? parseFloat(t.lastPrice) : null,
        btcChange: t ? parseFloat(t.priceChangePercent) : null,
        active: aSig.length,
        tradable: aSig.length,
        winRate: sStats.winRate,
        totalSignals: sStats.total,
        fearGreed: fgValue?.value,
        fearGreedClass: fgValue?.classification,
      });
    } catch (e) {
      console.error('Dashboard load failed', e);
    }
  }

  async function analyzeSelected() {
    const symbol = document.getElementById('symbolSelector').value;
    const profile = document.getElementById('profileSelector').value;
    document.getElementById('signalBody').innerHTML = '<div class="text-muted">Analyzing…</div>';
    try {
      const result = await window.API.analyzeSymbol(symbol, profile);
      renderSignal(result);
    } catch (e) {
      document.getElementById('signalBody').innerHTML = `<div class="text-red-400">Error: ${escape(e.message)}</div>`;
    }
  }

  function bindEvents() {
    document.getElementById('analyzeBtn').addEventListener('click', analyzeSelected);
    document.getElementById('symbolSelector').addEventListener('change', (e) => {
      curSymbol = e.target.value;
      renderTradingView(curSymbol, curInterval);
    });
    document.querySelectorAll('.tf-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        curInterval = btn.dataset.tf;
        renderTradingView(curSymbol, curInterval);
      });
    });
  }

  function bindWS() {
    window.Layout.onWSMessage((msg) => {
      if (msg.type === 'signal') {
        // Add to active list and notify
        window.API.activeSignals().then(renderActiveSignals).catch(() => {});
        const s = msg.payload;
        window.Layout.notify(`New ${s.side} signal: ${s.symbol}`, `Confidence ${s.confidence}% · ${s.strength}`);
        try { window.Layout.playSound(); } catch (_) {}
      } else if (msg.type === 'signal_update') {
        window.API.activeSignals().then(renderActiveSignals).catch(() => {});
      }
    });
  }

  // Boot
  document.addEventListener('DOMContentLoaded', () => {
    window.Layout.mountNav('dashboard');
    window.Layout.connectWS();
    if ('Notification' in window && Notification.permission === 'default') {
      // ask politely after first interaction
      setTimeout(() => Notification.requestPermission().catch(() => {}), 3000);
    }
    bindEvents();
    bindWS();
    renderTradingView(curSymbol, curInterval);
    loadDashboard();
    setInterval(loadDashboard, 60_000); // refresh every minute
  });
})();
