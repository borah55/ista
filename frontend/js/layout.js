/* Shared layout: top nav, theme toggle, mobile drawer, WebSocket connection */

(function () {
  const Layout = {};

  Layout.applyTheme = function (theme) {
    if (!theme || theme === 'auto') {
      const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      document.documentElement.classList.toggle('light', !dark);
    } else {
      document.documentElement.classList.toggle('light', theme === 'light');
    }
    localStorage.setItem('ista_theme', theme);
  };

  Layout.getTheme = function () {
    return localStorage.getItem('ista_theme') || 'dark';
  };

  Layout.toggleTheme = function () {
    const cur = Layout.getTheme();
    const next = cur === 'dark' ? 'light' : 'dark';
    Layout.applyTheme(next);
    return next;
  };

  Layout.renderNav = function (active) {
    const user = window.API.getUser();
    const isAdmin = user && user.role === 'admin';
    const items = [
      { id: 'dashboard', href: '/', label: 'Dashboard' },
      { id: 'signals', href: '/signals', label: 'Signals' },
      { id: 'analytics', href: '/analytics', label: 'Analytics' },
      { id: 'backtest', href: '/backtest', label: 'Backtest' },
      { id: 'journal', href: '/journal', label: 'Journal' },
    ];
    if (isAdmin) items.push({ id: 'admin', href: '/admin', label: 'Admin' });

    const linksHtml = items
      .map(
        (i) =>
          `<a href="${i.href}" class="px-3 py-2 rounded-md text-sm font-medium hover:bg-app ${
            active === i.id ? 'bg-muted text-app' : 'text-muted'
          }">${i.label}</a>`
      )
      .join('');

    const userHtml = user
      ? `<div class="flex items-center gap-2">
           <span class="text-sm text-muted">${escapeHtml(user.username)}</span>
           <button id="logoutBtn" class="btn-secondary text-xs">Logout</button>
         </div>`
      : `<a href="/login" class="btn-primary text-xs">Login</a>`;

    return `
      <nav class="bg-card border-b border-app sticky top-0 z-40">
        <div class="max-w-7xl mx-auto px-4 sm:px-6">
          <div class="flex items-center justify-between h-14">
            <div class="flex items-center gap-2">
              <button id="mobileMenuBtn" class="md:hidden text-app p-2" aria-label="Menu">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
              </button>
              <a href="/" class="flex items-center gap-2">
                <span class="text-xl font-bold text-app">ISTA</span>
                <span class="text-xs tag tag-info">AI Signal Bot</span>
              </a>
              <div class="hidden md:flex items-center gap-1 ml-4">${linksHtml}</div>
            </div>
            <div class="flex items-center gap-3">
              <span class="hidden sm:flex items-center gap-2 text-xs text-muted">
                <span class="live-dot"></span>
                <span id="wsStatus">connecting</span>
              </span>
              <button id="themeToggle" class="text-app p-2 rounded-md hover:bg-muted" aria-label="Toggle theme">
                <svg id="themeIcon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>
              </button>
              ${userHtml}
            </div>
          </div>
        </div>
        <!-- Mobile drawer -->
        <div id="mobileDrawer" class="mobile-drawer md:hidden fixed top-14 left-0 w-3/4 max-w-xs h-[calc(100vh-3.5rem)] bg-card border-r border-app z-30 p-4">
          <div class="flex flex-col gap-1">${linksHtml}</div>
        </div>
      </nav>
    `;
  };

  Layout.mountNav = function (active) {
    const host = document.getElementById('nav');
    if (!host) return;
    host.innerHTML = Layout.renderNav(active);
    const themeBtn = document.getElementById('themeToggle');
    if (themeBtn) themeBtn.addEventListener('click', () => Layout.toggleTheme());
    const mBtn = document.getElementById('mobileMenuBtn');
    const drawer = document.getElementById('mobileDrawer');
    if (mBtn && drawer) {
      mBtn.addEventListener('click', () => drawer.classList.toggle('open'));
    }
    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async () => {
        try { await window.API.logout(); } catch (_) {}
        window.API.clearToken();
        window.location.href = '/login';
      });
    }
  };

  // ---------------- WebSocket ----------------
  let ws = null;
  let wsReconnectTimer = null;
  const wsListeners = new Set();

  function setWsStatus(text) {
    const el = document.getElementById('wsStatus');
    if (el) el.textContent = text;
  }

  Layout.connectWS = function () {
    if (ws) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    try {
      ws = new WebSocket(proto + '//' + location.host + '/ws');
    } catch (e) {
      setWsStatus('error');
      return;
    }
    ws.onopen = () => setWsStatus('live');
    ws.onclose = () => {
      setWsStatus('reconnecting');
      ws = null;
      if (!wsReconnectTimer) {
        wsReconnectTimer = setTimeout(() => {
          wsReconnectTimer = null;
          Layout.connectWS();
        }, 3000);
      }
    };
    ws.onerror = () => setWsStatus('error');
    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        wsListeners.forEach((cb) => {
          try { cb(msg); } catch (_) {}
        });
      } catch (_) {}
    };
  };

  Layout.onWSMessage = function (cb) {
    wsListeners.add(cb);
    return () => wsListeners.delete(cb);
  };

  // ---------------- Notifications ----------------
  Layout.notify = function (title, body) {
    if (!('Notification' in window)) return;
    if (Notification.permission === 'granted') {
      try { new Notification(title, { body }); } catch (_) {}
    } else if (Notification.permission !== 'denied') {
      Notification.requestPermission().then((p) => {
        if (p === 'granted') new Notification(title, { body });
      });
    }
  };

  Layout.playSound = function () {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.frequency.value = 880;
      osc.type = 'sine';
      gain.gain.setValueAtTime(0.05, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.5);
      osc.start(); osc.stop(ctx.currentTime + 0.5);
    } catch (_) {}
  };

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }
  Layout.escapeHtml = escapeHtml;

  // ---------------- Auth gate helper ----------------
  Layout.requireLogin = function () {
    if (!window.API.getToken()) {
      window.location.href = '/login?next=' + encodeURIComponent(location.pathname);
      return false;
    }
    return true;
  };

  Layout.redirectIfNoAdmin = function () {
    const u = window.API.getUser();
    if (!u || u.role !== 'admin') {
      alert('Admin access required');
      window.location.href = '/';
    }
  };

  // ---------------- Init on every page ----------------
  document.addEventListener('DOMContentLoaded', () => {
    Layout.applyTheme(Layout.getTheme());
  });

  window.Layout = Layout;
})();
