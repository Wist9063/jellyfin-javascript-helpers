// Network speed row for the Playback Info panel. Needs JF_Base.js. Docs: PlayerDiag/README.md
(function waitForBase(tries) {
  'use strict';
  const base = window.nfx && window.nfx.base;
  if (!base || !(base.version >= 2)) {
    if (tries === 50) console.error('[nfx-network] needs the current JF_Base.js, see README.md');
    setTimeout(function () { waitForBase(tries + 1); }, 200);
    return;
  }
  if (window.__nfxNetworkLoaded) return;
  window.__nfxNetworkLoaded = true;

  // ---- Settings ----
  const UPDATE_MS = 1000;       // how often the row refreshes while the panel is open
  const SAMPLES = 8;            // how many recent video chunks the speed is averaged over
  const MIN_BYTES = 200000;     // ignore tiny downloads (too short to time accurately)
  const GOOD_RATIO = 2;         // green at or above 2x the stream's bitrate
  const OK_RATIO = 1.2;         // yellow at or above 1.2x, red below
  const COLORS = { good: '#4ade80', ok: '#fbbf24', bad: '#f87171' };
  const LABEL = 'Network';
  // Where the row goes: right after the first of these rows that exists...
  const FOLLOW = ['.nfx-buffer-row', '.nfx-ping-row'];
  // ...otherwise in the first of these sections that's showing
  const SECTIONS = [/direct stream/i, /transcod/i, /playback/i];
  const AT_TOP = true;          // true = right under the section title, false = end of the section
  const ROW_CLASS = 'nfx-network-row';
  const LOG = '[nfx-network]';
  const DEBUG = false;

  const dbg = base.logger(LOG, DEBUG);

  let statsEl = null;
  let observer = null;
  let updateTimer = null;
  let nowText = 'measuring...';
  let extraText = '';
  let nowColor = '';
  const moves = { at: 0, n: 0, frozen: false };

  let samples = [];
  let videoStart = 0;
  let lastSeek = 0;

  function isVideoChunk(url) {
    let path;
    try { path = new URL(url, location.href).pathname; } catch (e) { return false; }
    return /\/videos\//i.test(path) &&
      !/\.m3u8$|subtitles|trickplay|attachments|\/images\/|\.(vtt|srt|ass|jpg|jpeg|png|webp)$/i.test(path);
  }

  function onEntries(list) {
    const entries = list.getEntries();
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (!isVideoChunk(e.name)) continue;
      const bytes = e.encodedBodySize || e.transferSize || 0;
      const ms = e.responseEnd - e.responseStart;
      if (bytes < MIN_BYTES || isNaN(ms) || ms <= 5) continue;
      samples.push({ bytes: bytes, ms: ms, at: e.responseEnd });
      dbg('chunk', Math.round(bytes / 1024) + 'KB in', Math.round(ms) + 'ms');
      if (samples.length > SAMPLES) samples.shift();
    }
  }

  let observing = false;
  try {
    if (typeof PerformanceObserver === 'function') {
      new PerformanceObserver(onEntries).observe({ type: 'resource', buffered: true });
      observing = true;
    }
  } catch (e) { /* older browser */ }

  function isMainVideo(v) {
    return !!v && v.tagName === 'VIDEO' &&
      (v.classList.contains('htmlvideoplayer') || !!v.closest('.videoPlayerContainer'));
  }
  document.addEventListener('seeking', function (e) {
    if (isMainVideo(e.target)) lastSeek = Date.now();
  }, true);
  document.addEventListener('loadstart', function (e) {
    if (isMainVideo(e.target) && Date.now() - lastSeek > 2000) {
      samples = [];
      videoStart = performance.now();
    }
  }, true);

  function parseMbps(s) {
    const m = /([\d.]+)\s*(g|m|k)bps/i.exec(s || '');
    if (!m) return null;
    const n = parseFloat(m[1]);
    const u = m[2].toLowerCase();
    return u === 'g' ? n * 1000 : u === 'm' ? n : n / 1000;
  }

  function baseMbps() {
    const st = base.state();
    if (!st.item || !/^Direct/.test(st.playMethod || '')) return null;
    const sources = st.item.MediaSources || [];
    const src = sources.find(function (s) { return s.Id === st.sourceId; }) || sources[0];
    return src && src.Bitrate ? src.Bitrate / 1e6 : null;
  }

  function streamMbps() {
    const known = baseMbps();
    if (known) return known;
    if (!statsEl) return null;
    const rows = statsEl.querySelectorAll('.playerStats-stat');
    let container = null;
    for (let i = 0; i < rows.length; i++) {
      if (isAddedRow(rows[i])) continue;
      const l = rows[i].querySelector('.playerStats-stat-label');
      const v = rows[i].querySelector('.playerStats-stat-value');
      if (!l || !v) continue;
      const label = l.textContent.trim();
      if (/^bitrate/i.test(label)) {
        const b = parseMbps(v.textContent);
        if (b) return b;
      }
      if (container == null && /^container/i.test(label)) container = parseMbps(v.textContent);
    }
    return container;
  }

  function measure() {
    const v = document.querySelector('video.htmlvideoplayer');
    const recent = samples.filter(function (s) { return s.at >= videoStart; });
    if (!recent.length) {
      nowColor = '';
      extraText = '';
      if (!observing) nowText = 'not supported in this browser';
      else if (v && v.currentSrc && v.currentSrc.indexOf('blob:') !== 0 &&
               performance.now() - videoStart > 15000) nowText = 'not measurable in direct play';
      else nowText = 'measuring...';
      return;
    }
    let bytes = 0, ms = 0;
    for (let i = 0; i < recent.length; i++) { bytes += recent[i].bytes; ms += recent[i].ms; }
    const mbps = (bytes * 8) / (ms * 1000);
    nowText = (mbps >= 100 ? Math.round(mbps) : mbps.toFixed(1)) + ' Mbps';
    const need = streamMbps();
    if (need) {
      const ratio = mbps / need;
      extraText = ' (' + ratio.toFixed(1) + 'x the stream)';
      nowColor = ratio >= GOOD_RATIO ? COLORS.good : ratio >= OK_RATIO ? COLORS.ok : COLORS.bad;
    } else {
      extraText = '';
      nowColor = '';
    }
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

  function update() {
    const cur = findStats();
    if (cur) statsEl = cur;
    measure();
    ensureRow();
  }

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

  window.nfx.scripts.network = {
    check: function () {
      return {
        panelOpen: !!findStats(),
        row: !!document.querySelector('.nfx-network-row'),
        value: nowText + extraText,
        chunkSamples: samples.length,
        streamMbps: statsEl ? (streamMbps() || '-') : '-',
        observing: observing
      };
    }
  };

  console.log(LOG, 'loaded');
})(0);
