/* Signals stream page */

(function () {
  const fmt = (n) => (n == null || !isFinite(n) ? '–' : Math.abs(n) >= 1 ? n.toLocaleString(undefined, { maximumFractionDigits: 2 }) : n.toFixed(6));
  const escape = window.Layout.escapeHtml;

  let allSignals = [];
  const isAdmin = (window.API.getUser() || {}).role === 'admin';

  function statusTag(s) {
    const map = {
      active: 'tag-info',
      tp1_hit: 'tag-success',
      tp2_hit: 'tag-success',
      tp3_hit: 'tag-success',
      sl_hit: 'tag-danger',
      rejected: 'tag-muted',
      pending: 'tag-warning',
      expired: 'tag-muted',
      closed: 'tag-muted',
    };
    return `<span class="tag ${map[s] || 'tag-muted'}">${escape(s || '')}</span>`;
  }

  function renderCard(s) {
    const side = (s.side || '').toLowerCase();
    const tps = s.takeProfit || { tp1: s.tp1, tp2: s.tp2, tp3: s.tp3 };
    const ts = s.generatedAt || s.generated_at;
    return `
      <div class="signal-card ${side}" data-id="${s.id || ''}">
        <div class="flex items-start justify-between mb-2">
          <div>
            <div class="font-semibold">${escape(s.symbol)}</div>
            <div class="text-xs text-muted">${escape(s.profile || '')} · ${ts ? new Date(ts).toLocaleString() : ''}</div>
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
        <div class="flex items-center gap-1 flex-wrap mb-2">
          <span class="tag tag-muted">${escape(s.strength || '')}</span>
          ${statusTag(s.status)}
          ${s.outcome && s.outcome !== 'pending' ? `<span class="tag ${s.outcome === 'win' ? 'tag-success' : s.outcome === 'loss' ? 'tag-danger' : 'tag-muted'}">${escape(s.outcome)}</span>` : ''}
          ${s.pnlPct != null ? `<span class="tag ${s.pnlPct >= 0 ? 'tag-success' : 'tag-danger'}">${(+s.pnlPct).toFixed(2)}%</span>` : ''}
          ${s.marketCondition ? `<span class="tag tag-muted">${escape(s.marketCondition)}</span>` : ''}
        </div>
        ${s.factors && s.factors.length ? `
          <details class="text-xs">
            <summary class="cursor-pointer text-muted">Confluence (${s.factors.length})</summary>
            <ul class="list-disc ml-4 mt-1 space-y-0.5">
              ${s.factors.slice(0, 12).map((f) => `<li>${escape(f)}</li>`).join('')}
            </ul>
          </details>` : ''}
        ${isAdmin ? `<div class="flex gap-2 mt-2">
          <button data-act="approve" data-id="${s.id}" class="btn-primary text-xs">Approve & Broadcast</button>
          <button data-act="reject" data-id="${s.id}" class="btn-secondary text-xs">Reject</button>
        </div>` : ''}
      </div>`;
  }

  function applyFilters() {
    const status = document.getElementById('filterStatus').value;
    const side = document.getElementById('filterSide').value;
    let filtered = allSignals;
    if (status) filtered = filtered.filter((s) => s.status === status);
    if (side) filtered = filtered.filter((s) => s.side === side);

    const host = document.getElementById('signalsGrid');
    if (!filtered.length) {
      host.innerHTML = '<div class="text-muted text-sm">No signals match the filters.</div>';
      return;
    }
    host.innerHTML = filtered.map(renderCard).join('');
  }

  function renderStats(stats) {
    const cards = [
      { l: 'Total (30d)', v: stats.total ?? 0 },
      { l: 'Wins', v: stats.wins ?? 0, cls: 'tag-success' },
      { l: 'Losses', v: stats.losses ?? 0, cls: 'tag-danger' },
      { l: 'Win Rate', v: (stats.winRate ?? 0) + '%' },
      { l: 'Avg RR', v: stats.avgRR ?? '–' },
    ];
    document.getElementById('statsBar').innerHTML = cards.map((c) => `
      <div class="card p-3">
        <div class="text-xs text-muted">${c.l}</div>
        <div class="text-lg font-bold mt-1">${c.v}</div>
      </div>`).join('');
  }

  async function load() {
    try {
      const [list, stats] = await Promise.all([
        window.API.recentSignals(150).catch(() => []),
        window.API.signalStats(30).catch(() => ({})),
      ]);
      allSignals = list || [];
      renderStats(stats || {});
      applyFilters();
    } catch (e) {
      console.error(e);
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    window.Layout.mountNav('signals');
    window.Layout.connectWS();
    document.getElementById('refreshBtn').addEventListener('click', load);
    document.getElementById('filterStatus').addEventListener('change', applyFilters);
    document.getElementById('filterSide').addEventListener('change', applyFilters);

    // Admin actions
    document.getElementById('signalsGrid').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const id = btn.dataset.id;
      const act = btn.dataset.act;
      btn.disabled = true;
      try {
        if (act === 'approve') await window.API.approveSignal(id);
        if (act === 'reject') await window.API.rejectSignal(id);
        await load();
      } catch (err) { alert(err.message); }
    });

    window.Layout.onWSMessage((msg) => {
      if (msg.type === 'signal' || msg.type === 'signal_update') load();
    });

    load();
    setInterval(load, 30_000);
  });
})();
