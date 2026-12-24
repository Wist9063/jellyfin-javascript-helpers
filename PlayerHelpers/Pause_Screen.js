// Pause screen. Needs JF_Base.js. Docs: PlayerHelpers/README.md
(function waitForBase(tries) {
  'use strict';
  const base = window.nfx && window.nfx.base;
  if (!base || !(base.version >= 2)) {
    if (tries === 50) console.error('[nfx-pause] needs the current JF_Base.js, see README.md');
    setTimeout(function () { waitForBase(tries + 1); }, 200);
    return;
  }
  if (window.__nfxPauseLoaded) return;
  window.__nfxPauseLoaded = true;

  // ---- Settings ----
  const DELAY_MS = 5000;           // idle time before the screen appears
  const MOVE_THRESHOLD_PX = 10;    // mouse movement smaller than this is ignored
  const CLOCK_REFRESH_MS = 30000;  // how often "Ends at" updates while paused
  const LABEL = "You're watching";
  const PAUSED_TEXT = 'Paused';
  const ENDS_AT_TEXT = 'Ends at';
  const DOT = '\u2022';            // separator dot ('\u00B7' = smaller dot)
  const MAX_GENRES = 3;
  const PROGRESS_COLOR = null;     // null = match your theme's progress bars, or e.g. '#e50914'
  const SHOW = {                   // turn individual pieces on or off
    tagline: true,                 // tagline under the title (mostly movies)
    ratings: true,                 // star rating + critic score
    genres: true,                  // genre line
    progress: true,                // progress bar next to time left / ends at
    tracks: true                   // audio + subtitles in use (bottom left)
  };
  const LOG = '[nfx-pause]';
  const DEBUG = false;

  let timer = null;
  let clockTimer = null;
  let token = 0;
  let overlay = null;
  let activeVideo = null;
  let anchor = null;
  let endsRef = null;

  const cache = { id: null, promise: null, logo: null };
  const showGenreCache = {};

  const ICON_STAR = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="#f2b01e" ' +
    'd="M8 1.5l1.9 4.2 4.6.5-3.4 3.1 1 4.5L8 11.5l-4.1 2.3 1-4.5L1.5 6.2l4.6-.5z"/></svg>';
  const ICON_FRESH = '<svg viewBox="0 0 16 16" aria-hidden="true">' +
    '<circle cx="8" cy="9.3" r="6.2" fill="#fa320a"/><path fill="#00912d" ' +
    'd="M8 3.6c-.5-1.3-1.7-2.1-3.1-2 .9.5 1.5 1.2 1.7 2-.9.1-1.9.5-2.5 1.2 1.3-.1 2.7.1 3.9.7 ' +
    '1.2-.6 2.6-.8 3.9-.7-.6-.7-1.6-1.1-2.5-1.2.2-.8.8-1.5 1.7-2-1.4-.1-2.6.7-3.1 2z"/></svg>';
  const ICON_ROTTEN = '<svg viewBox="0 0 16 16" aria-hidden="true"><g fill="#0ac855">' +
    '<circle cx="8" cy="8.6" r="4.6"/><circle cx="3.9" cy="6.3" r="1.9"/>' +
    '<circle cx="12.3" cy="5.7" r="1.7"/><circle cx="12.9" cy="10.9" r="2"/>' +
    '<circle cx="4.4" cy="12" r="1.8"/><circle cx="8.5" cy="3.7" r="1.6"/>' +
    '<circle cx="1.5" cy="9.9" r=".9"/><circle cx="14.7" cy="3.1" r=".8"/>' +
    '<circle cx="10.2" cy="15" r=".9"/></g></svg>';

  const style = document.createElement('style');
  style.textContent = `
    #nfx-pause {
      position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 99999;
      display: flex; flex-direction: column; justify-content: center;
      padding: 0 6vw;
      color: #fff;
      background: linear-gradient(90deg,
        rgba(0,0,0,.88) 0%, rgba(0,0,0,.6) 40%, rgba(0,0,0,.2) 75%, rgba(0,0,0,.1) 100%);
      opacity: 0; pointer-events: none;
      transition: opacity .7s ease;
    }
    #nfx-pause.show { opacity: 1; pointer-events: auto; }
    #nfx-pause .nfx-content {
      max-width: min(42vw, 720px);
      transform: translateY(12px);
      transition: transform .7s ease;
    }
    #nfx-pause.show .nfx-content { transform: none; }
    #nfx-pause .nfx-label {
      font-size: clamp(.95rem, 1.2vw, 1.3rem);
      color: #b3b3b3; margin-bottom: .6em;
    }
    #nfx-pause .nfx-logo {
      display: block;
      max-width: min(38vw, 520px); max-height: 20vh;
      object-fit: contain; object-position: left center;
      margin-bottom: .8em;
    }
    #nfx-pause .nfx-title {
      font-size: clamp(2rem, 4.2vw, 4.2rem);
      font-weight: 700; line-height: 1.05; margin-bottom: .3em;
    }
    #nfx-pause .nfx-sub {
      font-size: clamp(1.05rem, 1.7vw, 1.75rem);
      font-weight: 700; margin-bottom: .5em;
    }
    #nfx-pause .nfx-tagline {
      font-size: clamp(1rem, 1.35vw, 1.4rem);
      font-style: italic; color: #d2d2d2; margin-bottom: .7em;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
      overflow: hidden;
    }
    #nfx-pause .nfx-meta {
      display: flex; flex-wrap: wrap; align-items: center; gap: .9em;
      font-size: clamp(.9rem, 1.1vw, 1.15rem);
      color: #d2d2d2; margin-bottom: .9em;
    }
    #nfx-pause .nfx-rating {
      border: 1px solid rgba(255,255,255,.5);
      padding: 0 .4em; border-radius: 2px;
    }
    #nfx-pause .nfx-chip { display: inline-flex; align-items: center; gap: .35em; }
    #nfx-pause .nfx-chip svg { width: 1.05em; height: 1.05em; flex: none; }
    #nfx-pause .nfx-genres {
      font-size: clamp(.9rem, 1.1vw, 1.15rem);
      color: #b3b3b3; margin-bottom: .9em;
    }
    #nfx-pause .nfx-meta + .nfx-genres { margin-top: -.35em; }
    #nfx-pause .nfx-dot { margin: 0 -.3em; color: #b3b3b3; }
    #nfx-pause .nfx-overview {
      font-size: clamp(.95rem, 1.25vw, 1.3rem);
      line-height: 1.45; color: #e5e5e5; margin: 0;
      display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical;
      overflow: hidden;
    }
    #nfx-pause .nfx-progress {
      display: flex; flex-wrap: wrap; align-items: center; gap: .9em;
      margin-top: 1.2em;
      font-size: clamp(.9rem, 1.1vw, 1.15rem); color: #d2d2d2;
    }
    #nfx-pause .nfx-bar {
      width: clamp(7rem, 13vw, 15rem); height: 4px; flex: none;
      background: rgba(255,255,255,.25); border-radius: 2px; overflow: hidden;
    }
    #nfx-pause .nfx-bar-fill { height: 100%; border-radius: inherit; }
    #nfx-pause .nfx-footer {
      position: absolute; left: 6vw; right: 5vw; bottom: 7vh;
      display: flex; align-items: baseline; justify-content: space-between; gap: 1.5em;
    }
    #nfx-pause .nfx-tracks {
      font-size: clamp(.85rem, 1vw, 1.05rem); color: #b3b3b3;
    }
    #nfx-pause .nfx-paused {
      margin-left: auto;
      font-size: clamp(1.2rem, 2.2vw, 2.4rem);
      color: rgba(255,255,255,.7); font-weight: 600;
    }
    @media (max-width: 800px) {
      #nfx-pause .nfx-content { max-width: 88vw; }
      #nfx-pause .nfx-logo { max-width: 70vw; }
      #nfx-pause { background: linear-gradient(0deg, rgba(0,0,0,.9) 0%, rgba(0,0,0,.55) 100%); }
    }
    @media (prefers-reduced-motion: reduce) {
      #nfx-pause, #nfx-pause .nfx-content { transition: none; transform: none; }
    }
  `;
  document.head.appendChild(style);

  const dbg = base.logger(LOG, DEBUG);

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function iconChip(svg, text, cls) {
    const s = el('span', 'nfx-chip ' + cls);
    s.innerHTML = svg;
    s.appendChild(document.createTextNode(text));
    return s;
  }

  function isMainVideo(v) {
    return !!v && v.tagName === 'VIDEO' &&
      (v.classList.contains('htmlvideoplayer') || !!v.closest('.videoPlayerContainer'));
  }

  function stillPaused() {
    return !!activeVideo && activeVideo.paused && !activeVideo.ended &&
      document.contains(activeVideo);
  }

  function overlayHost() {
    const fs = document.fullscreenElement || document.webkitFullscreenElement;
    return fs && fs.tagName !== 'VIDEO' ? fs : document.body;
  }

  function ensureOverlay() {
    if (!overlay) {
      overlay = el('div');
      overlay.id = 'nfx-pause';
      overlay.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        const v = activeVideo;
        hide();
        if (v && v.paused) {
          const p = v.play();
          if (p && p.catch) p.catch(function () {});
        }
      });
    }
    const host = overlayHost();
    if (overlay.parentNode !== host) host.appendChild(overlay);
    return overlay;
  }

  function applyThemeFont(o) {
    const ref = document.querySelector(
      '.videoOsdBottom, .osdTitle, .skinHeader, .mainAnimatedPage, .mainAnimatedPages'
    ) || document.body;
    const cs = getComputedStyle(ref);
    o.style.fontFamily = cs.fontFamily;
    o.style.letterSpacing = cs.letterSpacing;
  }

  function progressColor() {
    if (PROGRESS_COLOR) return PROGRESS_COLOR;
    const wrap = el('div', 'itemProgressBar');
    const probe = el('div', 'itemProgressBarForeground');
    wrap.style.cssText = 'position:absolute;visibility:hidden;width:10px;height:4px;';
    wrap.appendChild(probe);
    document.body.appendChild(wrap);
    const c = getComputedStyle(probe).backgroundColor;
    wrap.remove();
    return c && c !== 'transparent' && c !== 'rgba(0, 0, 0, 0)' ? c : '#e50914';
  }

  function logoUrl(item) {
    const api = window.ApiClient;
    if (item.ImageTags && item.ImageTags.Logo) {
      return api.getImageUrl(item.Id, { type: 'Logo', maxWidth: 700, tag: item.ImageTags.Logo });
    }
    if (item.ParentLogoItemId && item.ParentLogoImageTag) {
      return api.getImageUrl(item.ParentLogoItemId, { type: 'Logo', maxWidth: 700, tag: item.ParentLogoImageTag });
    }
    return null;
  }

  function showGenres(seriesId) {
    const api = window.ApiClient;
    if (!showGenreCache[seriesId]) {
      showGenreCache[seriesId] = Promise.resolve()
        .then(function () { return api.getItem(api.getCurrentUserId(), seriesId); })
        .then(function (s) { return (s && s.Genres) || []; })
        .catch(function () { delete showGenreCache[seriesId]; return []; });
    }
    return showGenreCache[seriesId];
  }

  function prefetch(itemId) {
    const api = window.ApiClient;
    if (!api || !itemId) return Promise.resolve(null);
    if (cache.id === itemId && cache.promise) return cache.promise;
    cache.id = itemId;
    cache.promise = Promise.resolve()
      .then(function () { return base.itemPromise(itemId); })
      .then(function (item) {
        if (!item) throw new Error('empty answer');
        const url = logoUrl(item);
        if (url) { cache.logo = new Image(); cache.logo.src = url; }
        const needsShowGenres = SHOW.genres && item.Type === 'Episode' && item.SeriesId &&
          !(item.Genres && item.Genres.length);
        if (!needsShowGenres) return item;
        return showGenres(item.SeriesId).then(function (g) { item.__genres = g; return item; });
      })
      .catch(function (e) {
        console.warn(LOG, 'could not load item', e);
        if (cache.id === itemId) { cache.id = null; cache.promise = null; }
        return null;
      });
    return cache.promise;
  }

  async function getNowPlaying() {
    const st = base.state();
    const now = st.id ? st : await base.lookup();
    const item = now && await prefetch(now.id);
    return item ? {
      item: item, ticks: base.position(activeVideo, now.ticks),
      audioIndex: now.audioIndex, subIndex: now.subIndex, sourceId: now.sourceId
    } : null;
  }

  function langName(stream) {
    const code = (stream.Language || '').toLowerCase();
    if (!code || code === 'und' || code === 'zxx') return '';
    try {
      if (typeof Intl !== 'undefined' && Intl.DisplayNames) {
        const name = new Intl.DisplayNames([navigator.language || 'en'], { type: 'language' }).of(code);
        if (name && name.toLowerCase() !== code) return name;
      }
    } catch (e) { /* unknown code */ }
    return '';
  }

  function cleanDisplayTitle(stream) {
    return (stream.DisplayTitle || '').replace(/\s-\s(Default|External|Forced)\b/gi, '');
  }

  function layoutName(stream) {
    let l = (stream.ChannelLayout || '').split('(')[0].trim();
    if (!l && stream.Channels) {
      l = { 1: 'mono', 2: 'stereo', 6: '5.1', 8: '7.1' }[stream.Channels] || (stream.Channels + 'ch');
    }
    if (l === 'mono' || l === 'stereo') l = l.charAt(0).toUpperCase() + l.slice(1);
    return l;
  }

  function describeAudio(a) {
    const name = langName(a);
    let text = name ? name + (layoutName(a) ? ' ' + layoutName(a) : '') : cleanDisplayTitle(a);
    if (a.Title && /commentary/i.test(a.Title)) text += ' (Commentary)';
    return text;
  }

  function describeSub(s) {
    const name = langName(s);
    let text = name ? name + ' subtitles' : (cleanDisplayTitle(s) || 'Subtitles');
    if (s.IsForced) text += ' (forced)';
    if (s.IsHearingImpaired) text += ' (SDH)';
    return text;
  }

  function tracksText(np) {
    const item = np.item;
    const sources = item.MediaSources || [];
    let src = null;
    for (let i = 0; i < sources.length; i++) {
      if (sources[i].Id === np.sourceId) { src = sources[i]; break; }
    }
    if (!src) src = sources[0] || null;
    const streams = (src && src.MediaStreams) || item.MediaStreams || [];
    function find(type, index) {
      for (let i = 0; i < streams.length; i++) {
        if (streams[i].Type === type && streams[i].Index === index) return streams[i];
      }
      return null;
    }
    let audioIndex = np.audioIndex;
    if (audioIndex == null && src) audioIndex = src.DefaultAudioStreamIndex;
    const audio = audioIndex != null ? find('Audio', audioIndex) : null;
    const sub = np.subIndex != null && np.subIndex >= 0 ? find('Subtitle', np.subIndex) : null;
    const parts = [];
    if (audio) parts.push(describeAudio(audio));
    if (sub) parts.push(describeSub(sub));
    return parts.filter(Boolean).join(' ' + DOT + ' ');
  }

  function formatLeft(sec) {
    const mins = Math.max(1, Math.round(sec / 60));
    if (mins < 60) return mins + ' min left';
    return Math.floor(mins / 60) + 'h ' + (mins % 60) + 'm left';
  }

  function updateEndsAt() {
    if (!endsRef) return;
    const rate = activeVideo && activeVideo.playbackRate > 0 ? activeVideo.playbackRate : 1;
    const end = new Date(Date.now() + (endsRef.remainingSec / rate) * 1000);
    endsRef.el.textContent = ENDS_AT_TEXT + ' ' +
      end.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  function appendTime(container, remainingSec) {
    if (remainingSec < 60) return;
    container.appendChild(el('span', 'nfx-left', formatLeft(remainingSec)));
    container.appendChild(el('span', 'nfx-dot', DOT));
    const ends = el('span', 'nfx-ends');
    container.appendChild(ends);
    endsRef = { el: ends, remainingSec: remainingSec };
    updateEndsAt();
  }

  function render(np) {
    const item = np.item;
    const ticks = np.ticks;
    const o = ensureOverlay();
    applyThemeFont(o);
    o.textContent = '';
    endsRef = null;

    const isEp = item.Type === 'Episode';
    const title = isEp ? (item.SeriesName || item.Name) : item.Name;
    const runtime = item.RunTimeTicks || 0;
    const remainingSec = runtime ? Math.max(0, (runtime - ticks) / 1e7) : 0;
    const box = el('div', 'nfx-content');

    box.appendChild(el('div', 'nfx-label', LABEL));

    const logo = logoUrl(item);
    if (logo) {
      const img = el('img', 'nfx-logo');
      img.alt = title;
      img.src = logo;
      img.onerror = function () { img.replaceWith(el('div', 'nfx-title', title)); };
      box.appendChild(img);
    } else {
      box.appendChild(el('div', 'nfx-title', title));
    }

    if (isEp) {
      const s = item.ParentIndexNumber, e = item.IndexNumber;
      const code = (s != null && e != null) ? 'Season ' + s + ': Ep. ' + e : '';
      const name = item.Name ? '\u201C' + item.Name + '\u201D' : '';
      const sub = [code, name].filter(Boolean).join(' ');
      if (sub) box.appendChild(el('div', 'nfx-sub', sub));
    }

    if (SHOW.tagline && item.Taglines && item.Taglines[0]) {
      box.appendChild(el('div', 'nfx-tagline', item.Taglines[0]));
    }

    const meta = el('div', 'nfx-meta');
    if (!isEp && item.ProductionYear) meta.appendChild(el('span', null, String(item.ProductionYear)));
    if (item.OfficialRating) meta.appendChild(el('span', 'nfx-rating', item.OfficialRating));
    if (SHOW.ratings && typeof item.CommunityRating === 'number') {
      meta.appendChild(iconChip(ICON_STAR, item.CommunityRating.toFixed(1), 'nfx-stars'));
    }
    if (SHOW.ratings && typeof item.CriticRating === 'number') {
      const fresh = item.CriticRating >= 60;
      meta.appendChild(iconChip(fresh ? ICON_FRESH : ICON_ROTTEN,
        Math.round(item.CriticRating) + '%', 'nfx-critic'));
    }
    if (!SHOW.progress && runtime) appendTime(meta, remainingSec);
    if (meta.children.length) box.appendChild(meta);

    const genres = (item.Genres && item.Genres.length ? item.Genres : item.__genres) || [];
    if (SHOW.genres && genres.length) {
      box.appendChild(el('div', 'nfx-genres', genres.slice(0, MAX_GENRES).join(', ')));
    }

    if (item.Overview) {
      box.appendChild(el('p', 'nfx-overview', item.Overview.replace(/<[^>]*>/g, '')));
    }

    if (SHOW.progress && runtime) {
      const prog = el('div', 'nfx-progress');
      const bar = el('div', 'nfx-bar');
      const fill = el('div', 'nfx-bar-fill');
      const pct = Math.min(100, Math.max(0, (ticks / runtime) * 100));
      fill.style.width = pct.toFixed(1) + '%';
      fill.style.background = progressColor();
      bar.appendChild(fill);
      prog.appendChild(bar);
      appendTime(prog, remainingSec);
      box.appendChild(prog);
    }

    const footer = el('div', 'nfx-footer');
    footer.appendChild(el('div', 'nfx-tracks', SHOW.tracks ? tracksText(np) : ''));
    footer.appendChild(el('div', 'nfx-paused', PAUSED_TEXT));

    o.appendChild(box);
    o.appendChild(footer);
  }

  function somethingOpen() {
    return !!document.querySelector('#nfx-eps.show, .dialogContainer .dialog');
  }

  async function show() {
    const my = ++token;
    if (!stillPaused()) return;
    if (somethingOpen()) { dbg('a menu is open, waiting'); arm(); return; }
    const np = await getNowPlaying();
    if (my !== token || !np || !stillPaused()) return;
    dbg('showing', np.item && np.item.Name, 'at', Math.round(np.ticks / 1e7) + 's');
    render(np);
    clearInterval(clockTimer);
    clockTimer = setInterval(updateEndsAt, CLOCK_REFRESH_MS);
    void overlay.offsetWidth;
    overlay.classList.add('show');
  }

  function hide() {
    token++;
    clearTimeout(timer); timer = null;
    clearInterval(clockTimer); clockTimer = null;
    if (overlay) overlay.classList.remove('show');
  }

  function arm() {
    clearTimeout(timer);
    timer = setTimeout(function () { timer = null; show(); }, DELAY_MS);
  }

  function onActivity() {
    if (!stillPaused()) return;
    hide();
    arm();
  }

  document.addEventListener('pause', function (e) {
    if (!isMainVideo(e.target) || e.target.ended) return;
    activeVideo = e.target;
    arm();
  }, true);

  ['play', 'ended'].forEach(function (t) {
    document.addEventListener(t, function (e) { if (isMainVideo(e.target)) hide(); }, true);
  });

  document.addEventListener('playing', function (e) {
    if (!isMainVideo(e.target)) return;
    hide();
    activeVideo = e.target;
  }, true);

  document.addEventListener('emptied', function (e) {
    if (!isMainVideo(e.target)) return;
    hide();
  }, true);

  document.addEventListener('mousemove', function (e) {
    if (!anchor) { anchor = { x: e.clientX, y: e.clientY }; return; }
    const dx = e.clientX - anchor.x;
    const dy = e.clientY - anchor.y;
    if (dx * dx + dy * dy < MOVE_THRESHOLD_PX * MOVE_THRESHOLD_PX) return;
    anchor = { x: e.clientX, y: e.clientY };
    onActivity();
  }, { passive: true, capture: true });

  ['keydown', 'touchstart', 'wheel'].forEach(function (t) {
    document.addEventListener(t, onActivity, { passive: true, capture: true });
  });

  document.addEventListener('viewshow', function () {
    hide();
    activeVideo = null;
  });

  ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (t) {
    document.addEventListener(t, function () { if (overlay) ensureOverlay(); });
  });

  function onItem(st) { if (st.id && st.item) prefetch(st.id); }
  base.on(onItem);
  onItem(base.state());

  window.nfx.scripts.pause = {
    check: function () {
      return {
        player: !!document.querySelector('video.htmlvideoplayer'),
        paused: stillPaused(),
        shown: !!overlay && overlay.classList.contains('show'),
        item: cache.id || base.state().id || '-',
        idleDelayMs: DELAY_MS
      };
    }
  };

  console.log(LOG, 'loaded v3');
})(0);
