// Network speed row for the Playback Info panel. Needs JF_Base.js. Docs: PlayerDiag/README.md
(function waitForBase(tries) {
  'use strict';
  const base = window.nfx && window.nfx.base;
  if (!base || !(base.version >= 5)) {
    if (tries === 50) console.error('[nfx-network] needs the current JF_Base.js, see README.md');
    setTimeout(function () { waitForBase(tries + 1); }, 200);
    return;
  }
  if (window.__nfxNetworkLoaded) return;
  window.__nfxNetworkLoaded = true;

  // ---- Settings ----
  const DEFAULTS = {
    UPDATE_MS: 1000,       // how often the row refreshes while the panel is open
    SAMPLES: 8,            // how many recent video chunks the speed is averaged over
    MIN_BYTES: 200000,     // ignore tiny downloads (too short to time accurately)
    GOOD_RATIO: 2,         // green at or above 2x the stream's bitrate
    OK_RATIO: 1.2,         // yellow at or above 1.2x, red below
    COLORS: { good: '#4ade80', ok: '#fbbf24', bad: '#f87171' },
    LABEL: 'Network',
    // Where the row goes: right after the first of these rows that exists...
    FOLLOW: ['.nfx-buffer-row', '.nfx-ping-row'],
    // ...otherwise in the first of these sections that's showing
    SECTIONS: [/direct stream/i, /transcod/i, /playback/i],
    AT_TOP: true          // true = right under the section title, false = end of the section
  };
  const ROW_CLASS = 'nfx-network-row';
  const LOG = '[nfx-network]';

  const {
    UPDATE_MS, SAMPLES, MIN_BYTES, GOOD_RATIO, OK_RATIO, COLORS, LABEL, FOLLOW, SECTIONS, AT_TOP
  } = window.nfx.settings('network', LOG, DEFAULTS);

  const dbg = base.logger(LOG);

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

  document.addEventListener('seeking', function (e) {
    if (base.isMainVideo(e.target)) lastSeek = Date.now();
  }, true);
  document.addEventListener('loadstart', function (e) {
    if (base.isMainVideo(e.target) && Date.now() - lastSeek > 2000) {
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

  function streamMbps(panel) {
    const known = baseMbps();
    if (known) return known;
    if (!panel) return null;
    const rows = panel.querySelectorAll('.playerStats-stat:not([class*="nfx-"])');
    let container = null;
    for (let i = 0; i < rows.length; i++) {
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

  function measure(panel) {
    const v = base.mainVideo();
    const recent = samples.filter(function (s) { return s.at >= videoStart; });
    if (!recent.length) {
      let now = 'measuring...';
      if (!observing) now = 'not supported in this browser';
      else if (v && v.currentSrc && v.currentSrc.indexOf('blob:') !== 0 &&
               performance.now() - videoStart > 15000) now = 'not measurable in direct play';
      return { now: now, extra: '', color: '' };
    }
    let bytes = 0, ms = 0;
    for (let i = 0; i < recent.length; i++) { bytes += recent[i].bytes; ms += recent[i].ms; }
    const mbps = (bytes * 8) / (ms * 1000);
    const now = (mbps >= 100 ? Math.round(mbps) : mbps.toFixed(1)) + ' Mbps';
    const need = streamMbps(panel);
    if (!need) return { now: now, extra: '', color: '' };
    const ratio = mbps / need;
    return {
      now: now,
      extra: ' (' + ratio.toFixed(1) + 'x the stream)',
      color: ratio >= GOOD_RATIO ? COLORS.good : ratio >= OK_RATIO ? COLORS.ok : COLORS.bad
    };
  }

  const row = base.statsRow({
    rowClass: ROW_CLASS, label: LABEL, follow: FOLLOW, sections: SECTIONS, atTop: AT_TOP,
    every: UPDATE_MS, measure: measure
  });

  window.nfx.scripts.network = {
    check: function () {
      const panel = row.panel();
      return {
        panelOpen: !!panel,
        row: !!document.querySelector('.nfx-network-row'),
        value: row.value(),
        chunkSamples: samples.length,
        streamMbps: panel ? (streamMbps(panel) || '-') : '-',
        observing: observing
      };
    }
  };

  console.log(LOG, 'loaded');
})(0);
