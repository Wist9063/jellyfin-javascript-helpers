// Buffer row for the Playback Info panel. Needs JF_Base.js. Docs: PlayerDiag/README.md
(function waitForBase(tries) {
  'use strict';
  const base = window.nfx && window.nfx.base;
  if (!base || !(base.version >= 2)) {
    if (tries === 50) console.error('[nfx-buffer] needs the current JF_Base.js, see README.md');
    setTimeout(function () { waitForBase(tries + 1); }, 200);
    return;
  }
  if (window.__nfxBufferLoaded) return;
  window.__nfxBufferLoaded = true;

  // ---- Settings ----
  const UPDATE_MS = 1000;       // how often the row refreshes while the panel is open
  const GOOD_S = 10;            // green at or above this many seconds ahead
  const OK_S = 4;               // yellow at or above this, red below
  const COLORS = { good: '#4ade80', ok: '#fbbf24', bad: '#f87171' };
  const LABEL = 'Buffer';
  // Where the row goes: right after the first of these rows that exists...
  const FOLLOW = ['.nfx-ping-row'];
  // ...otherwise in the first of these sections that's showing
  const SECTIONS = [/direct stream/i, /transcod/i, /playback/i];
  const AT_TOP = true;          // true = right under the section title, false = end of the section
  const ROW_CLASS = 'nfx-buffer-row';
  const LOG = '[nfx-buffer]';
  const DEBUG = false;

  const dbg = base.logger(LOG, DEBUG);

  let statsEl = null;
  let observer = null;
  let updateTimer = null;
  let nowText = 'measuring...';
  let extraText = '';
  let nowColor = '';
  const moves = { at: 0, n: 0, frozen: false };

  let stalls = 0;
  let playedOnce = false;
  let lastSeek = 0;
  let itemId = base.state().id;

  base.on(function (st) {
    if (st.id !== itemId) { itemId = st.id; stalls = 0; }
  });

  function isMainVideo(v) {
    return !!v && v.tagName === 'VIDEO' &&
      (v.classList.contains('htmlvideoplayer') || !!v.closest('.videoPlayerContainer'));
  }

  document.addEventListener('seeking', function (e) {
    if (isMainVideo(e.target)) lastSeek = Date.now();
  }, true);
  document.addEventListener('playing', function (e) {
    if (isMainVideo(e.target)) playedOnce = true;
  }, true);
  document.addEventListener('waiting', function (e) {
    if (isMainVideo(e.target) && playedOnce && Date.now() - lastSeek > 2000) {
      stalls++;
      dbg('stall', stalls, '- buffer was', nowText);
    }
  }, true);
  document.addEventListener('loadstart', function (e) {
    if (!isMainVideo(e.target) || Date.now() - lastSeek <= 2000) return;
    playedOnce = false;
  }, true);

  function secondsAhead() {
    const v = document.querySelector('video.htmlvideoplayer');
    if (!v || !v.buffered) return null;
    const t = v.currentTime;
    const b = v.buffered;
    for (let i = 0; i < b.length; i++) {
      if (b.start(i) <= t + 0.5 && b.end(i) >= t) return Math.max(0, b.end(i) - t);
    }
    return 0;
  }

  function formatAhead(s) {
    const r = Math.round(s);
    if (r < 60) return r + ' s ahead';
    return Math.floor(r / 60) + 'm ' + (r % 60) + 's ahead';
  }

  function measure() {
    const s = secondsAhead();
    if (s == null) {
      nowText = 'no video'; extraText = ''; nowColor = '';
      return;
    }
    nowText = formatAhead(s);
    extraText = stalls ? ' (' + stalls + (stalls === 1 ? ' stall)' : ' stalls)') : '';
    nowColor = s >= GOOD_S ? COLORS.good : s >= OK_S ? COLORS.ok : COLORS.bad;
  }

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

  function placement(row) {
    for (let i = 0; i < FOLLOW.length; i++) {
      const f = statsEl.querySelector(FOLLOW[i]);
      if (f && f !== row) return f;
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
          if (n !== row && !isAddedRow(n)) last = n;
        }
        return last;
      }
    }
    return null;
  }

  function canMove() {
    if (moves.frozen) return false;
    const t = Date.now();
    if (t - moves.at > 1000) { moves.at = t; moves.n = 0; }
    if (++moves.n > 20) { moves.frozen = true; return false; }
    return true;
  }

  function ensureRow() {
    const cur = findStats();
    if (cur) statsEl = cur;
    if (!statsEl) return;

    let row = statsEl.querySelector('.' + ROW_CLASS);
    if (!row) {
      row = document.createElement('div');
      row.className = 'playerStats-stat ' + ROW_CLASS;
      const l = document.createElement('div');
      l.className = 'playerStats-stat-label';
      const v = document.createElement('div');
      v.className = 'playerStats-stat-value';
      const now = document.createElement('span');
      now.className = 'nfx-now';
      now.style.transition = 'color .3s';
      const extra = document.createElement('span');
      extra.className = 'nfx-extra';
      v.appendChild(now);
      v.appendChild(extra);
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

    const now = row.querySelector('.nfx-now');
    const extra = row.querySelector('.nfx-extra');
    if (now.textContent !== nowText) now.textContent = nowText;
    if (extra.textContent !== extraText) extra.textContent = extraText;
    if (now.__nfxColor !== nowColor) { now.style.color = nowColor; now.__nfxColor = nowColor; }
  }

  function update() { measure(); ensureRow(); }

  function start(el) {
    statsEl = el;
    moves.n = 0;
    moves.frozen = false;
    const root = el.closest('.playerStats') || el.parentNode || el;
    observer = new MutationObserver(ensureRow);
    observer.observe(root, { childList: true, subtree: true });
    update();
    updateTimer = setInterval(update, UPDATE_MS);
  }

  function stop() {
    clearInterval(updateTimer);
    updateTimer = null;
    if (observer) observer.disconnect();
    observer = null;
    statsEl = null;
  }

  setInterval(function () {
    const el = findStats();
    if (el === statsEl) return;
    if (!el) { stop(); return; }
    if (statsEl && el.closest('.playerStats') === statsEl.closest('.playerStats')) {
      statsEl = el;
      return;
    }
    stop();
    start(el);
  }, 500);

  window.nfx.scripts.buffer = {
    check: function () {
      return {
        panelOpen: !!findStats(),
        row: !!document.querySelector('.nfx-buffer-row'),
        value: nowText + extraText,
        stalls: stalls
      };
    }
  };

  console.log(LOG, 'loaded');
})(0);
