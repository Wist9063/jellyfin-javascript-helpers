// Ping row for the Playback Info panel. Docs: PlayerDiag/README.md
(function () {
  'use strict';
  if (window.__nfxPingLoaded) return;
  window.__nfxPingLoaded = true;

  // ---- Settings ----
  const DEFAULTS = {
    PING_EVERY_MS: 2000,   // time between pings while the panel is open
    TIMEOUT_MS: 5000,      // a ping slower than this counts as no response
    SAMPLES: 10,           // how many recent pings the average uses
    LABEL: 'Ping',
    // Color of the current ping: green up to GOOD_MS, yellow up to OK_MS, red above
    GOOD_MS: 50,
    OK_MS: 150,
    COLORS: { good: '#4ade80', ok: '#fbbf24', bad: '#f87171' },
    // Which section the row goes in: the first one that's showing wins
    SECTIONS: [/direct stream/i, /transcod/i, /playback/i],
    AT_TOP: true,          // true = right under the section title, false = end of the section
    // Optional: put it right under a specific row instead, e.g. 'player' or /^player:?$/i
    // for the "Player ... (Direct streaming)" row. null = use SECTIONS.
    AFTER_ROW: null
  };
  const LOG = '[nfx-ping]';

  const reg = (window.nfx = window.nfx || {});
  reg.scripts = reg.scripts || {};
  function debugOn() {
    if (window.nfxDebugOn) return true;
    try { return localStorage.getItem('nfxDebug') === '1'; } catch (e) { return false; }
  }
  function dbg() {
    if (!debugOn()) return;
    console.log.apply(console, [LOG].concat(Array.prototype.slice.call(arguments)));
  }
  reg.debug = reg.debug || function (on) {
    const v = on !== false;
    window.nfxDebugOn = v;
    try { localStorage.setItem('nfxDebug', v ? '1' : '0'); } catch (e) { /* private mode */ }
    console.log('[nfx] debug logging ' + (v ? 'on' : 'off'));
    return v;
  };
  reg.check = reg.check || function () {
    const out = {};
    Object.keys(reg.scripts).sort().forEach(function (n) {
      try { out[n] = reg.scripts[n].check(); } catch (e) { out[n] = { error: String(e) }; }
    });
    if (console.table) console.table(out); else console.log(out);
    return out;
  };
  reg.settings = reg.settings || function (name, log, defaults) {
    function kind(v) { return v === null ? 'null' : Array.isArray(v) ? 'list' : typeof v; }
    function merge(base, given, path) {
      const out = Object.assign({}, base);
      Object.keys(given).forEach(function (k) {
        if (!Object.prototype.hasOwnProperty.call(base, k)) {
          console.warn(log, 'unknown setting: ' + path + k);
          return;
        }
        const want = kind(base[k]);
        if (want !== 'null' && kind(given[k]) !== want) {
          console.warn(log, 'ignored setting ' + path + k + ': expected ' + want + ', got ' + kind(given[k]));
          return;
        }
        out[k] = want === 'object' ? merge(base[k], given[k], path + k + '.') : given[k];
      });
      return out;
    }
    const mine = window.nfxSettings ? window.nfxSettings[name] : undefined;
    if (mine !== undefined && kind(mine) !== 'object') {
      console.warn(log, 'ignored nfxSettings.' + name + ': expected object, got ' + kind(mine));
    }
    return merge(defaults, kind(mine) === 'object' ? mine : {}, '');
  };

  const {
    PING_EVERY_MS, TIMEOUT_MS, SAMPLES, LABEL, GOOD_MS, OK_MS, COLORS, SECTIONS, AT_TOP, AFTER_ROW
  } = reg.settings('ping', LOG, DEFAULTS);

  let statsEl = null;
  let watched = null;
  let observer = null;
  let pingTimer = null;
  let gen = 0;
  let samples = [];
  let nowText = 'measuring...';
  let avgText = '';
  let nowColor = '';

  function findStats() {
    const all = document.querySelectorAll('.playerStats-stats');
    let fallback = null;
    for (let i = 0; i < all.length; i++) {
      const s = all[i];
      if (!document.contains(s) || s.closest('.hide')) continue;
      if (s.getClientRects().length) return s;
      fallback = s;
    }
    return fallback;
  }

  function isHeader(n) {
    if (n.matches('.playerStats-stat-header, [class*="header"]')) return true;
    const l = n.querySelector('.playerStats-stat-label');
    const v = n.querySelector('.playerStats-stat-value');
    return !!l && /info\s*:?\s*$/i.test(l.textContent) && (!v || !v.textContent.trim());
  }

  function isAddedRow(n) { return /\bnfx-[a-z]+-row\b/.test(n.className || ''); }

  const moves = { at: 0, n: 0, frozen: false };
  function canMove() {
    if (moves.frozen) return false;
    const t = Date.now();
    if (t - moves.at > 1000) { moves.at = t; moves.n = 0; }
    if (++moves.n > 20) { moves.frozen = true; return false; }
    return true;
  }

  function isAfterRow(text) {
    if (typeof AFTER_ROW === 'string') return text.toLowerCase().includes(AFTER_ROW.toLowerCase());
    return text.search(AFTER_ROW) >= 0;
  }

  function placement(row) {
    if (AFTER_ROW) {
      const labels = statsEl.querySelectorAll('.playerStats-stat-label');
      for (let i = 0; i < labels.length; i++) {
        const r = labels[i].closest('.playerStats-stat');
        if (r && !isAddedRow(r) && !isHeader(r) && isAfterRow(labels[i].textContent.trim())) return r;
      }
    }
    const heads = [];
    const cands = statsEl.querySelectorAll('.playerStats-stat, [class*="header"]');
    for (let i = 0; i < cands.length; i++) {
      if (!isAddedRow(cands[i]) && isHeader(cands[i])) heads.push(cands[i]);
    }
    for (let s = 0; s < SECTIONS.length; s++) {
      for (let h = 0; h < heads.length; h++) {
        if (!SECTIONS[s].test(heads[h].textContent)) continue;
        if (AT_TOP) return heads[h];
        let last = heads[h];
        for (let n = last.nextElementSibling; n && !isHeader(n); n = n.nextElementSibling) {
          if (!isAddedRow(n)) last = n;
        }
        return last;
      }
    }
    return null;
  }

  function ensureRow() {
    const cur = findStats();
    if (cur) statsEl = cur;
    if (!statsEl) return;

    let row = statsEl.querySelector('.nfx-ping-row');
    if (!row) {
      row = document.createElement('div');
      row.className = 'playerStats-stat nfx-ping-row';
      const l = document.createElement('div');
      l.className = 'playerStats-stat-label';
      const v = document.createElement('div');
      v.className = 'playerStats-stat-value';
      const now = document.createElement('span');
      now.className = 'nfx-ping-now';
      now.style.transition = 'color .3s';
      const avg = document.createElement('span');
      avg.className = 'nfx-ping-avg';
      v.appendChild(now);
      v.appendChild(avg);
      row.appendChild(l);
      row.appendChild(v);
    }

    const attached = !!row.parentNode;
    const after = placement(row);
    if (after) {
      if (after.nextElementSibling !== row && (!attached || canMove())) after.after(row);
    } else if (statsEl.lastElementChild !== row && (!attached || canMove())) {
      statsEl.appendChild(row);
    }
    if (!row.parentNode) return;

    let colon = false;
    const labels = statsEl.querySelectorAll('.playerStats-stat-label');
    for (let i = 0; i < labels.length; i++) {
      const r = labels[i].closest('.playerStats-stat');
      if (r && !isAddedRow(r) && !isHeader(r)) { colon = /:\s*$/.test(labels[i].textContent); break; }
    }
    const label = row.querySelector('.playerStats-stat-label');
    const wantLabel = LABEL + (colon ? ':' : '');
    if (label.textContent !== wantLabel) label.textContent = wantLabel;

    const now = row.querySelector('.nfx-ping-now');
    const avg = row.querySelector('.nfx-ping-avg');
    if (now.textContent !== nowText) now.textContent = nowText;
    if (avg.textContent !== avgText) avg.textContent = avgText;
    if (now.__nfxColor !== nowColor) { now.style.color = nowColor; now.__nfxColor = nowColor; }
  }

  async function pingOnce() {
    const api = window.ApiClient;
    const url = api && api.getUrl ? api.getUrl('System/Ping') : '/System/Ping';
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const t = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS) : null;
    const start = performance.now();
    try {
      const res = await fetch(url, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
      const ms = performance.now() - start;
      await res.text();
      return res.ok ? ms : null;
    } catch (e) {
      return null;
    } finally {
      if (t) clearTimeout(t);
    }
  }

  async function loop(my) {
    if (my !== gen) return;
    if (!document.hidden) {
      const ms = await pingOnce();
      if (my !== gen) return;
      if (ms == null) {
        nowText = 'no response';
        avgText = '';
        nowColor = COLORS.bad;
      } else {
        samples.push(ms);
        if (samples.length > SAMPLES) samples.shift();
        const avg = samples.reduce(function (a, b) { return a + b; }, 0) / samples.length;
        nowText = Math.round(ms) + ' ms';
        avgText = ' (avg ' + Math.round(avg) + ' ms)';
        nowColor = ms <= GOOD_MS ? COLORS.good : ms <= OK_MS ? COLORS.ok : COLORS.bad;
      }
      dbg('ping', nowText);
      ensureRow();
    }
    pingTimer = setTimeout(function () { loop(my); }, Math.max(250, PING_EVERY_MS));
  }

  function panelOf(el) { return el.closest('.playerStats') || el.parentNode || el; }

  function start(el) {
    statsEl = el;
    moves.n = 0;
    moves.frozen = false;
    samples = [];
    nowText = 'measuring...';
    avgText = '';
    nowColor = '';
    watched = panelOf(el);
    observer = new MutationObserver(ensureRow);
    observer.observe(watched, { childList: true, subtree: true });
    ensureRow();
    loop(++gen);
  }

  function stop() {
    gen++;
    clearTimeout(pingTimer);
    pingTimer = null;
    if (observer) observer.disconnect();
    observer = null;
    statsEl = watched = null;
  }

  setInterval(function () {
    const el = findStats();
    if (!el) { stop(); return; }
    if (panelOf(el) === watched) { statsEl = el; return; }
    stop();
    start(el);
  }, 500);

  reg.scripts.ping = {
    check: function () {
      return {
        panelOpen: !!findStats(),
        row: !!document.querySelector('.nfx-ping-row'),
        value: nowText + avgText,
        every: PING_EVERY_MS + 'ms'
      };
    }
  };

  console.log(LOG, 'loaded');
})();