// Buffer row for the Playback Info panel. Needs JF_Base.js. Docs: PlayerDiag/README.md
(function waitForBase(tries) {
  'use strict';
  const base = window.nfx && window.nfx.base;
  if (!base || !(base.version >= 5)) {
    if (tries === 50) console.error('[nfx-buffer] needs the current JF_Base.js, see README.md');
    setTimeout(function () { waitForBase(tries + 1); }, 200);
    return;
  }
  if (window.__nfxBufferLoaded) return;
  window.__nfxBufferLoaded = true;

  // ---- Settings ----
  const DEFAULTS = {
    UPDATE_MS: 1000,       // how often the row refreshes while the panel is open
    GOOD_S: 10,            // green at or above this many seconds ahead
    OK_S: 4,               // yellow at or above this, red below
    COLORS: { good: '#4ade80', ok: '#fbbf24', bad: '#f87171' },
    LABEL: 'Buffer',
    // Where the row goes: right after the first of these rows that exists...
    FOLLOW: ['.nfx-ping-row'],
    // ...otherwise in the first of these sections that's showing
    SECTIONS: [/direct stream/i, /transcod/i, /playback/i],
    AT_TOP: true          // true = right under the section title, false = end of the section
  };
  const ROW_CLASS = 'nfx-buffer-row';
  const LOG = '[nfx-buffer]';

  const {
    UPDATE_MS, GOOD_S, OK_S, COLORS, LABEL, FOLLOW, SECTIONS, AT_TOP
  } = window.nfx.settings('buffer', LOG, DEFAULTS);

  const dbg = base.logger(LOG);

  let stalls = 0;
  let playedOnce = false;
  let lastSeek = 0;
  let itemId = base.state().id;

  base.on(function (st) {
    if (st.id !== itemId) { itemId = st.id; stalls = 0; }
  });

  document.addEventListener('seeking', function (e) {
    if (base.isMainVideo(e.target)) lastSeek = Date.now();
  }, true);
  document.addEventListener('playing', function (e) {
    if (base.isMainVideo(e.target)) playedOnce = true;
  }, true);
  document.addEventListener('waiting', function (e) {
    if (base.isMainVideo(e.target) && playedOnce && Date.now() - lastSeek > 2000) {
      stalls++;
      dbg('stall', stalls, '- buffer was', row.value());
    }
  }, true);
  document.addEventListener('loadstart', function (e) {
    if (!base.isMainVideo(e.target) || Date.now() - lastSeek <= 2000) return;
    playedOnce = false;
  }, true);

  function secondsAhead() {
    const v = base.mainVideo();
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
    if (s == null) return { now: 'no video', extra: '', color: '' };
    return {
      now: formatAhead(s),
      extra: stalls ? ' (' + stalls + (stalls === 1 ? ' stall)' : ' stalls)') : '',
      color: s >= GOOD_S ? COLORS.good : s >= OK_S ? COLORS.ok : COLORS.bad
    };
  }

  const row = base.statsRow({
    rowClass: ROW_CLASS, label: LABEL, follow: FOLLOW, sections: SECTIONS, atTop: AT_TOP,
    every: UPDATE_MS, measure: measure
  });

  window.nfx.scripts.buffer = {
    check: function () {
      return {
        panelOpen: !!row.panel(),
        row: !!document.querySelector('.nfx-buffer-row'),
        value: row.value(),
        stalls: stalls
      };
    }
  };

  console.log(LOG, 'loaded');
})(0);
