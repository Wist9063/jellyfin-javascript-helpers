// Billboard for the Home page. Docs: UIHelper/README.md
(function () {
  'use strict';
  if (window.__nfxBillboardLoaded) return;
  window.__nfxBillboardLoaded = true;

  // ---- Settings ----
  const DEFAULTS = {
    TYPES: ['Movie', 'Series'],    // what can be featured
    SLIDES: 6,                     // how many titles to rotate through (1 = no rotation)
    SECONDS: 10,                   // time on each title (0 = no rotation)
    UNWATCHED_ONLY: true,          // skip movies/shows you've finished
    MIN_RATING: 0,                 // only titles rated at least this (e.g. 6.5); 0 = any
    PREFER_LOGOS: true,            // pick titles that have a logo image first
    RESHUFFLE_MIN: 30,             // keep the same picks for this long when you come back to Home
    TEXT: {
      region: 'Featured',
      movie: 'Film',
      series: 'Series',
      play: 'Play',
      resume: 'Resume',
      info: 'More Info',
      left: ' left',
      season: ' Season',
      seasons: ' Seasons',
      show: 'Show ',
      of: ' of '
    }
  };
  // With Data Saver on (phones on cellular), only one title is shown and nothing is preloaded.
  const SAVE_DATA = !!(navigator.connection && navigator.connection.saveData);
  const LOG = '[nfx-billboard]';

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
    TYPES, SLIDES, SECONDS, UNWATCHED_ONLY, MIN_RATING, PREFER_LOGOS, RESHUFFLE_MIN, TEXT
  } = reg.settings('billboard', LOG, DEFAULTS);
  const SLIDE_MS = Math.min(SECONDS, 86400) * 1000;

  const PLAY_PATH = 'M8 5v14l11-7z';
  const INFO_PATH = 'M11 7h2v2h-2zm0 4h2v6h-2zm1-9C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 ' +
    '10-10S17.52 2 12 2m0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8';
  function icon(d) {
    return '<svg class="nfx-bb-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
      '<path fill="currentColor" d="' + d + '"></path></svg>';
  }

  const style = document.createElement('style');
  style.id = 'nfx-bb-style';
  style.textContent = [
    '#nfx-bb{--bb-bg:var(--jf-palette-background-default,#101010);--bb-pad:max(env(safe-area-inset-left),3.3%);',
    '  --bb-overlap:clamp(0px,6vw,110px);position:relative;z-index:0;width:100%;',
    '  height:clamp(420px,56.25vw,86vh);overflow:hidden;background:var(--bb-bg);color:#fff;',
    '  margin-bottom:calc(-1 * var(--bb-overlap));user-select:none;-webkit-user-select:none}',
    '#homeTab.nfx-bb-on>.sections{position:relative;z-index:1}',
    '#nfx-bb.nfx-bb-empty{display:none}',
    '#nfx-bb [hidden]{display:none!important}',
    '#nfx-bb .nfx-bb-blur{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;',
    '  object-position:center 20%;opacity:0;transition:opacity .4s ease}',
    '#nfx-bb .nfx-bb-blur.on{opacity:1}',
    '#nfx-bb .nfx-bb-pic{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;',
    '  object-position:center 20%;opacity:0;visibility:hidden;transform-origin:60% 40%;',
    '  transition:opacity .9s ease,visibility 0s linear .9s}',
    '#nfx-bb .nfx-bb-pic.on{opacity:1;visibility:visible;transition:opacity .9s ease,visibility 0s;',
    '  will-change:transform;animation:nfxBbZoom var(--bb-zoom,12s) linear forwards}',
    '#nfx-bb.paused .nfx-bb-pic.on,#nfx-bb.paused .nfx-bb-dot.on i{animation-play-state:paused}',
    '@keyframes nfxBbZoom{from{transform:scale(1)}to{transform:scale(1.07)}}',
    '@keyframes nfxBbIn{from{opacity:0}to{opacity:1}}',
    '#nfx-bb .nfx-bb-shade{position:absolute;inset:0;pointer-events:none;background:',
    '  linear-gradient(180deg,rgba(0,0,0,0) 58%,var(--bb-bg) 100%),',
    '  linear-gradient(77deg,rgba(0,0,0,.72) 0%,rgba(0,0,0,.35) 38%,rgba(0,0,0,0) 70%),',
    '  linear-gradient(180deg,rgba(0,0,0,.55) 0,rgba(0,0,0,0) 140px)}',
    '#nfx-bb .nfx-bb-info{position:absolute;left:var(--bb-pad);bottom:calc(var(--bb-overlap) + 9%);',
    '  width:min(40%,640px);z-index:2;transition:opacity .45s ease,transform .45s ease}',
    '#nfx-bb .nfx-bb-info.out{opacity:0;transform:translateY(8px)}',
    '#nfx-bb .nfx-bb-kind{display:flex;align-items:center;gap:.5em;margin:0 0 .9em;font-size:clamp(.7rem,.85vw,.9rem);',
    '  font-weight:700;letter-spacing:.28em;text-transform:uppercase;color:rgba(255,255,255,.85)}',
    '#nfx-bb .nfx-bb-kind::before{content:"";width:.28em;height:1.3em;border-radius:1px;',
    '  background:linear-gradient(180deg,#aa5cc3,#00a4dc)}',
    '#nfx-bb .nfx-bb-logo{display:block;max-width:min(100%,520px);max-height:clamp(70px,12vw,190px);animation:nfxBbIn .35s ease;',
    '  margin:0 0 1rem;object-fit:contain;object-position:left bottom;filter:drop-shadow(0 2px 12px rgba(0,0,0,.45))}',
    '#nfx-bb .nfx-bb-name{margin:0 0 .9rem;font-size:clamp(2rem,4.4vw,4.6rem);font-weight:800;line-height:1.02;',
    '  letter-spacing:-.01em;text-shadow:0 2px 16px rgba(0,0,0,.5)}',
    '#nfx-bb .nfx-bb-meta{display:flex;flex-wrap:wrap;align-items:center;gap:.25em .9em;margin:0 0 .8rem;',
    '  font-size:clamp(.85rem,1.05vw,1.1rem);font-weight:600;color:rgba(255,255,255,.9);text-shadow:0 1px 6px rgba(0,0,0,.6)}',
    '#nfx-bb .nfx-bb-meta .star{color:#f5c518}',
    '#nfx-bb .nfx-bb-meta .rate{padding:0 .45em;border:1px solid rgba(255,255,255,.55);border-radius:3px;',
    '  font-size:.85em;line-height:1.5;display:none}',
    '#nfx-bb .nfx-bb-meta .genres{font-weight:400;color:rgba(255,255,255,.75)}',
    '#nfx-bb .nfx-bb-overview{margin:0 0 1.1rem;font-size:clamp(.95rem,1.2vw,1.3rem);line-height:1.45;',
    '  color:rgba(255,255,255,.92);text-shadow:0 1px 8px rgba(0,0,0,.6);display:-webkit-box;',
    '  -webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}',
    '#nfx-bb .nfx-bb-next{display:flex;align-items:center;gap:.8em;margin:0 0 1.2rem;font-size:clamp(.8rem,.95vw,1rem);',
    '  color:rgba(255,255,255,.85)}',
    '#nfx-bb .nfx-bb-next:empty{display:none}',
    '#nfx-bb .nfx-bb-bar{flex:0 0 clamp(90px,9vw,160px);height:3px;background:rgba(255,255,255,.3);border-radius:2px;overflow:hidden}',
    '#nfx-bb .nfx-bb-bar i{display:block;height:100%;background:var(--jf-palette-primary-main,#00a4dc)}',
    '#nfx-bb .nfx-bb-actions{display:flex;flex-wrap:wrap;gap:.75rem;margin:0}',
    '#nfx-bb .nfx-bb-btn{display:inline-flex;align-items:center;gap:.45em;margin:0;border:0;border-radius:4px;',
    '  padding:.5em 1.6em .5em 1.15em;font:inherit;font-size:clamp(1rem,1.25vw,1.35rem);font-weight:700;',
    '  line-height:1.5;cursor:pointer;white-space:nowrap;transition:background-color .15s ease,transform .15s ease}',
    '#nfx-bb .nfx-bb-btn:active{transform:scale(.97)}',
    '#nfx-bb .nfx-bb-ico{width:1.5em;height:1.5em;flex:none}',
    '#nfx-bb .nfx-bb-play{background:#fff;color:#000}',
    '#nfx-bb .nfx-bb-play:hover{background:rgba(255,255,255,.78)}',
    '#nfx-bb .nfx-bb-more{background:rgba(109,109,110,.7);color:#fff}',
    '#nfx-bb .nfx-bb-more:hover{background:rgba(109,109,110,.45)}',
    '#nfx-bb .nfx-bb-btn:focus-visible{outline:3px solid #fff;outline-offset:3px}',
    '#nfx-bb .nfx-bb-side{position:absolute;right:0;bottom:calc(var(--bb-overlap) + 9%);z-index:2;',
    '  display:flex;align-items:center;gap:1.4rem}',
    '#nfx-bb .nfx-bb-dots{display:flex;gap:6px}',
    '#nfx-bb .nfx-bb-dot{position:relative;width:clamp(16px,1.8vw,28px);height:16px;margin:0;padding:0;border:0;',
    '  background:none;cursor:pointer}',
    '#nfx-bb .nfx-bb-dot::before,#nfx-bb .nfx-bb-dot i{content:"";position:absolute;left:0;right:0;top:6.5px;height:3px;',
    '  border-radius:2px;background:rgba(255,255,255,.35)}',
    '#nfx-bb .nfx-bb-dot i{background:#fff;transform:scaleX(0);transform-origin:left center}',
    '#nfx-bb .nfx-bb-dot.done i{transform:scaleX(1)}',
    '#nfx-bb .nfx-bb-dot.on i{animation:nfxBbFill var(--bb-sec,10s) linear forwards}',
    '@keyframes nfxBbFill{from{transform:scaleX(0)}to{transform:scaleX(1)}}',
    '#nfx-bb .nfx-bb-dot:focus-visible{outline:2px solid #fff;outline-offset:2px}',
    '#nfx-bb .nfx-bb-rating{min-width:5.5em;padding:.45em 2.2em .45em .8em;border-left:3px solid #dcdcdc;',
    '  background:rgba(51,51,51,.6);font-size:clamp(.85rem,1.1vw,1.15rem);font-weight:600;letter-spacing:.02em}',
    '#nfx-bb .nfx-bb-rating:empty{visibility:hidden}',
    '@media (max-width:600px),(max-aspect-ratio:4/5){',
    '  #nfx-bb{--bb-overlap:0px;height:min(150vw,74vh);min-height:420px}',
    '  #nfx-bb .nfx-bb-pic,#nfx-bb .nfx-bb-blur{object-position:center top}',
    '  #nfx-bb .nfx-bb-shade{background:linear-gradient(180deg,rgba(0,0,0,0) 40%,rgba(0,0,0,.55) 70%,var(--bb-bg) 100%),',
    '    linear-gradient(180deg,rgba(0,0,0,.5) 0,rgba(0,0,0,0) 120px)}',
    '  #nfx-bb .nfx-bb-info{left:5%;right:5%;width:auto;bottom:2.2rem;text-align:center}',
    '  #nfx-bb .nfx-bb-kind{justify-content:center;margin-bottom:.6em}',
    '  #nfx-bb .nfx-bb-logo{margin:0 auto .8rem;max-width:78%;max-height:110px;object-position:center bottom}',
    '  #nfx-bb .nfx-bb-meta{justify-content:center}',
    '  #nfx-bb .nfx-bb-meta .rate{display:inline-block}',
    '  #nfx-bb .nfx-bb-overview{display:none}',
    '  #nfx-bb .nfx-bb-next{justify-content:center}',
    '  #nfx-bb .nfx-bb-actions{flex-wrap:nowrap}',
    '  #nfx-bb .nfx-bb-btn{flex:1 1 0;justify-content:center;padding:.55em .8em;font-size:1rem}',
    '  #nfx-bb .nfx-bb-side{left:0;right:0;bottom:.7rem;justify-content:center}',
    '  #nfx-bb .nfx-bb-rating{display:none}',
    '  #nfx-bb .nfx-bb-dot{width:14px}',
    '}',
    '@media (prefers-reduced-motion:reduce){',
    '  #nfx-bb .nfx-bb-pic.on{animation:none}',
    '  #nfx-bb .nfx-bb-pic,#nfx-bb .nfx-bb-info{transition-duration:.01s}',
    '}'
  ].join('\n');

  let root = null;
  let picks = [];
  let picksUser = null;
  let lastUser = null;
  let picksAt = 0;
  let loading = null;
  let index = -1;
  let timer = null;
  let slideStarted = 0;
  let remaining = 0;
  let hovering = false;
  let focused = false;
  let wasOnHome = false;
  let inView = true;
  let switching = false;
  let nativeActions = null;
  let lastError = null;
  let failedAt = 0;
  let nextUp = {};
  const logoReady = {};
  let prefetchT = null;

  function api() { return window.ApiClient; }
  function userId() { const a = api(); return a && a.getCurrentUserId && a.getCurrentUserId(); }
  function serverId() {
    const a = api();
    try { return (a.serverId && a.serverId()) || (a.serverInfo && a.serverInfo().Id) || ''; } catch (e) { return ''; }
  }
  function attr(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  }
  function minutesText(ticks) {
    const m = Math.max(1, Math.round(ticks / 6e8));
    const h = Math.floor(m / 60);
    return h ? h + 'h ' + (m % 60) + 'm' : m + 'm';
  }
  function estimateHeight() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w <= 600 || w / h <= 0.8) return Math.max(420, Math.min(1.5 * w, 0.74 * h));
    return Math.max(420, Math.min(0.5625 * w, 0.86 * h));
  }
  function backdropWidth() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const h = (root && root.offsetHeight) || estimateHeight();
    const need = Math.max(window.innerWidth, h * 16 / 9) * dpr;
    return Math.min(2560, Math.ceil(need / 320) * 320);
  }
  function imageUrl(item, kind) {
    const a = api();
    const tags = item.ImageTags || {};
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (kind === 'Backdrop') {
      const tag = (item.BackdropImageTags || [])[0];
      if (!tag) return null;
      return a.getImageUrl(item.Id, { type: 'Backdrop', index: 0, tag: tag, quality: 85, maxWidth: backdropWidth() });
    }
    if (!tags[kind]) return null;
    if (kind === 'Logo') return a.getImageUrl(item.Id, { type: 'Logo', tag: tags.Logo, quality: 90, maxWidth: 800 });
    return a.getImageUrl(item.Id, { type: 'Primary', tag: tags.Primary, quality: 85,
      maxHeight: Math.min(1600, Math.round(window.innerHeight * dpr)) });
  }
  function pictureFor(item) {
    return imageUrl(item, 'Backdrop') || imageUrl(item, 'Primary');
  }
  function preload(src) {
    return new Promise(function (resolve) {
      if (!src) return resolve(false);
      const img = new Image();
      const done = function (ok) { clearTimeout(t); resolve(ok); };
      const t = setTimeout(function () { done(false); }, 15000);
      img.onload = function () {
        if (img.decode) img.decode().then(function () { done(true); }, function () { done(true); });
        else done(true);
      };
      img.onerror = function () { done(false); };
      img.src = src;
    });
  }

  function randomPicks(uid) {
    const q = {
      IncludeItemTypes: TYPES.join(','),
      Recursive: true,
      SortBy: 'Random',
      Limit: Math.max(SLIDES * 4, 12),
      ImageTypes: 'Backdrop',
      HasOverview: true,
      Fields: 'Overview,Genres,ChildCount',
      EnableUserData: true,
      EnableImageTypes: 'Primary,Backdrop,Logo',
      ImageTypeLimit: 1,
      EnableTotalRecordCount: false
    };
    if (UNWATCHED_ONLY) q.IsPlayed = false;
    if (MIN_RATING > 0) q.MinCommunityRating = MIN_RATING;
    return api().getItems(uid, q).then(function (res) {
      let list = ((res && res.Items) || []).filter(function (it) {
        return it.BackdropImageTags && it.BackdropImageTags.length;
      });
      if (PREFER_LOGOS) {
        list = list.filter(hasLogo).concat(list.filter(function (it) { return !hasLogo(it); }));
      }
      return list.slice(0, SAVE_DATA ? 1 : Math.max(1, SLIDES));
    });
  }
  function hasLogo(it) { return !!(it.ImageTags && it.ImageTags.Logo); }

  const KEEP = ['Id', 'Name', 'Type', 'ServerId', 'IsFolder', 'MediaType', 'ProductionYear', 'OfficialRating',
    'CommunityRating', 'RunTimeTicks', 'Genres', 'Overview', 'ChildCount'];
  function slim(it) {
    const o = {};
    KEEP.forEach(function (k) { if (it[k] != null) o[k] = it[k]; });
    const t = it.ImageTags || {};
    o.ImageTags = {};
    if (t.Primary) o.ImageTags.Primary = t.Primary;
    if (t.Logo) o.ImageTags.Logo = t.Logo;
    o.BackdropImageTags = (it.BackdropImageTags || []).slice(0, 1);
    const tag = o.BackdropImageTags[0];
    const bh = it.ImageBlurHashes && it.ImageBlurHashes.Backdrop;
    if (tag && bh && bh[tag]) { o.ImageBlurHashes = { Backdrop: {} }; o.ImageBlurHashes.Backdrop[tag] = bh[tag]; }
    const u = it.UserData || {};
    o.UserData = { PlaybackPositionTicks: u.PlaybackPositionTicks || 0, Played: !!u.Played };
    return o;
  }
  function savedKey(uid) { return 'nfx-bb-picks:' + uid; }
  function readSaved(uid) {
    try {
      const v = JSON.parse(localStorage.getItem(savedKey(uid)) || 'null');
      return v && Array.isArray(v.items) && v.items.length ? v.items : null;
    } catch (e) { return null; }
  }
  function writeSaved(uid, list) {
    try { localStorage.setItem(savedKey(uid), JSON.stringify({ at: Date.now(), items: list.map(slim) })); } catch (e) { /* full or private */ }
  }

  function reset() {
    clearTimeout(timer);
    clearTimeout(prefetchT);
    timer = null;
    picks = [];
    picksUser = null;
    loading = null;
    lastError = null;
    nextUp = {};
    index = -1;
    switching = hovering = focused = false;
    inView = true;
    if (io) io.disconnect();
    io = null;
    if (root) root.remove();
    root = null;
  }

  function fetchPicks() {
    const uid = userId();
    if (!uid) return Promise.resolve([]);
    if (picks.length && picksUser === uid && Date.now() - picksAt < RESHUFFLE_MIN * 60e3) return Promise.resolve(picks);
    if (loading) return loading;
    const saved = readSaved(uid);
    const first = saved ? Promise.resolve(saved.slice(0, SAVE_DATA ? 1 : Math.max(1, SLIDES))) : randomPicks(uid);
    const mine = loading = first.then(function (list) {
      if (userId() !== uid) return [];
      picks = list;
      picksUser = uid;
      picksAt = Date.now();
      lastError = null;
      dbg(saved ? 'saved picks' : 'new picks', picks.map(function (it) { return it.Name; }));
      if (saved) refreshPicks(uid);
      clearTimeout(prefetchT);
      prefetchT = setTimeout(function () { prefetchNext(uid); }, 8000);
      return picks;
    }).catch(function (e) {
      if (userId() !== uid) return [];
      lastError = String((e && e.status) || e);
      failedAt = Date.now();
      console.warn(LOG, 'could not load featured titles', e);
      return [];
    }).then(function (r) { if (loading === mine) loading = null; return r; });
    return loading;
  }

  function prefetchNext(uid) {
    if (userId() !== uid) return;
    randomPicks(uid).then(function (list) {
      if (userId() !== uid) return;
      if (!list.length) {
        try { localStorage.removeItem(savedKey(uid)); } catch (e) { /* private mode */ }
        return;
      }
      writeSaved(uid, list);
      dbg('next visit will show', list.map(function (it) { return it.Name; }));
      if (!SAVE_DATA) { preload(pictureFor(list[0])); preload(imageUrl(list[0], 'Logo')); }
    }).catch(function (e) { dbg('prefetch failed', e); });
  }

  function refreshPicks(uid) {
    nextUp = {};
    const ids = picks.map(function (it) { return it.Id; });
    api().getItems(uid, { Ids: ids.join(','), Fields: 'Overview,Genres,ChildCount', EnableUserData: true,
      EnableImageTypes: 'Primary,Backdrop,Logo', ImageTypeLimit: 1, EnableTotalRecordCount: false })
      .then(function (res) {
        if (userId() !== uid || picksUser !== uid) return;
        const fresh = {};
        ((res && res.Items) || []).forEach(function (it) { fresh[it.Id] = it; });
        const showingId = picks[index] && picks[index].Id;
        const kept = picks.map(function (it) { return fresh[it.Id] || null; }).filter(function (it) {
          return it && (it.Id === showingId || !(UNWATCHED_ONLY && it.UserData && it.UserData.Played));
        });
        if (!kept.length) {
          try { localStorage.removeItem(savedKey(uid)); } catch (e) { /* private mode */ }
          reset();
          return;
        }
        const changed = kept.length !== picks.length;
        picks = kept;
        if (showingId) index = picks.findIndex(function (it) { return it.Id === showingId; });
        if (root && changed) renderDots(true);
        if (showingId && index < 0) { show(0); return; }
        const cur = picks[index];
        if (!root || !cur || switching) return;
        return loadNextUp(cur).then(function (ep) {
          if (root && !switching && picks[index] === cur) fillInfo(cur, ep);
        });
      }).catch(function (e) { dbg('refresh failed', e); });
  }

  function loadNextUp(item) {
    if (item.Type !== 'Series') return Promise.resolve(null);
    if (Object.prototype.hasOwnProperty.call(nextUp, item.Id)) return Promise.resolve(nextUp[item.Id]);
    const a = api();
    const cache = nextUp;
    if (!a.getNextUpEpisodes) return Promise.resolve(null);
    return a.getNextUpEpisodes({ SeriesId: item.Id, UserId: userId(), Limit: 1, EnableUserData: true,
      Fields: 'Overview', EnableTotalRecordCount: false })
      .then(function (r) { cache[item.Id] = (r && r.Items && r.Items[0]) || null; return cache[item.Id]; })
      .catch(function () { cache[item.Id] = null; return null; });
  }

  function build() {
    const el = document.createElement('section');
    el.id = 'nfx-bb';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-roledescription', 'carousel');
    el.setAttribute('aria-label', TEXT.region);
    el.style.setProperty('--bb-sec', SECONDS + 's');
    el.style.setProperty('--bb-zoom', (SECONDS + 3) + 's');
    el.innerHTML =
      '<canvas class="nfx-bb-blur" width="32" height="18" aria-hidden="true"></canvas>' +
      '<img class="nfx-bb-pic" alt="" decoding="async"><img class="nfx-bb-pic" alt="" decoding="async">' +
      '<div class="nfx-bb-shade"></div>' +
      '<div class="nfx-bb-info out">' +
      '  <div class="nfx-bb-kind"></div>' +
      '  <img class="nfx-bb-logo" alt="" hidden><h2 class="nfx-bb-name" hidden></h2>' +
      '  <div class="nfx-bb-meta"></div>' +
      '  <p class="nfx-bb-overview"></p>' +
      '  <div class="nfx-bb-next"></div>' +
      '  <div is="emby-itemscontainer" class="nfx-bb-actions" data-multiselect="false">' +
      '    <button type="button" class="nfx-bb-btn nfx-bb-play itemAction" data-action="resume">' +
             icon(PLAY_PATH) + '<span></span></button>' +
      '    <button type="button" class="nfx-bb-btn nfx-bb-more itemAction" data-action="link">' +
             icon(INFO_PATH) + '<span>' + attr(TEXT.info) + '</span></button>' +
      '  </div>' +
      '</div>' +
      '<div class="nfx-bb-side"><div class="nfx-bb-dots"></div><div class="nfx-bb-rating"></div></div>';

    el.addEventListener('mouseover', function (e) {
      const over = !!(e.target.closest && e.target.closest('.nfx-bb-info, .nfx-bb-side'));
      if (over !== hovering) { hovering = over; updatePause(); }
    });
    el.addEventListener('mouseleave', function () { if (hovering) { hovering = false; updatePause(); } });
    el.addEventListener('focusin', function (e) {
      let kb = true;
      try { kb = e.target.matches(':focus-visible'); } catch (err) { /* old browser */ }
      if (kb) { focused = true; updatePause(); }
    });
    el.addEventListener('focusout', function () { if (focused) { focused = false; updatePause(); } });
    el.querySelector('.nfx-bb-dots').addEventListener('click', function (e) {
      const dot = e.target.closest && e.target.closest('.nfx-bb-dot');
      if (dot) show(+dot.getAttribute('data-i'));
    });
    el.querySelector('.nfx-bb-actions').addEventListener('click', fallbackClick);
    swipe(el);
    return el;
  }

  function swipe(el) {
    let x0 = null;
    let y0 = null;
    el.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { x0 = null; return; }
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
    }, { passive: true });
    el.addEventListener('touchend', function (e) {
      if (x0 == null || picks.length < 2) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - x0;
      const dy = t.clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        show((index + (dx < 0 ? 1 : -1) + picks.length) % picks.length);
      }
    }, { passive: true });
  }

  function renderDots(keep) {
    const box = root.querySelector('.nfx-bb-dots');
    if (picks.length < 2) { box.innerHTML = ''; return; }
    let html = '';
    for (let i = 0; i < picks.length; i++) {
      html += '<button type="button" class="nfx-bb-dot" data-i="' + i + '" aria-label="' +
        attr(TEXT.show + (i + 1) + TEXT.of + picks.length) + '"><i></i></button>';
    }
    box.innerHTML = html;
    if (keep && index >= 0) {
      const spent = SLIDE_MS - remaining + (timer ? Date.now() - slideStarted : 0);
      box.querySelectorAll('.nfx-bb-dot').forEach(function (d, n) {
        d.classList.toggle('done', n < index);
        if (n === index) {
          d.classList.add('on');
          d.setAttribute('aria-current', 'true');
          d.firstChild.style.animationDelay = (-Math.max(0, spent) / 1000) + 's';
        }
      });
    }
  }

  function fillInfo(item, ep) {
    const info = root.querySelector('.nfx-bb-info');
    const series = item.Type === 'Series';
    info.querySelector('.nfx-bb-kind').textContent = series ? TEXT.series : TEXT.movie;

    const logo = info.querySelector('.nfx-bb-logo');
    const name = info.querySelector('.nfx-bb-name');
    const logoSrc = imageUrl(item, 'Logo');
    name.textContent = item.Name || '';
    logo.alt = item.Name || '';
    logo.onload = logo.onerror = null;
    if (logoSrc && logoReady[logoSrc]) {
      logo.src = logoSrc; logo.hidden = false; name.hidden = true;
    } else if (logoSrc) {
      logo.hidden = true; name.hidden = false;
      logo.onload = function () {
        logoReady[logoSrc] = true;
        if (logo.getAttribute('src') === logoSrc) { logo.hidden = false; name.hidden = true; }
      };
      logo.onerror = function () { logo.hidden = true; name.hidden = false; };
      logo.src = logoSrc;
    } else {
      logo.hidden = true; logo.removeAttribute('src'); name.hidden = false;
    }

    const meta = info.querySelector('.nfx-bb-meta');
    meta.innerHTML = '';
    const add = function (text, cls) {
      if (!text) return;
      const s = document.createElement('span');
      if (cls) s.className = cls;
      s.textContent = text;
      meta.appendChild(s);
      return s;
    };
    add(item.ProductionYear);
    if (series && item.ChildCount) add(item.ChildCount + (item.ChildCount === 1 ? TEXT.season : TEXT.seasons));
    else if (!series && item.RunTimeTicks) add(minutesText(item.RunTimeTicks));
    if (item.CommunityRating) {
      const r = add(' ' + item.CommunityRating.toFixed(1));
      const star = document.createElement('span');
      star.className = 'star';
      star.textContent = '\u2605';
      r.insertBefore(star, r.firstChild);
    }
    add(item.OfficialRating, 'rate');
    add((item.Genres || []).slice(0, 3).join(' \u2022 '), 'genres');

    info.querySelector('.nfx-bb-overview').textContent = item.Overview || '';

    const next = info.querySelector('.nfx-bb-next');
    next.innerHTML = '';
    const target = series ? ep : item;
    const ud = (target && target.UserData) || {};
    const pos = ud.PlaybackPositionTicks || 0;
    let label = '';
    if (series && ep) {
      label = 'S' + (ep.ParentIndexNumber || 1) + ':E' + (ep.IndexNumber || 1) + (ep.Name ? ' \u00b7 ' + ep.Name : '');
    }
    if (pos > 0 && target.RunTimeTicks) {
      const bar = document.createElement('div');
      bar.className = 'nfx-bb-bar';
      bar.innerHTML = '<i></i>';
      bar.firstChild.style.width = Math.min(100, (pos / target.RunTimeTicks) * 100).toFixed(1) + '%';
      next.appendChild(bar);
      label += (label ? ' \u00b7 ' : '') + minutesText(target.RunTimeTicks - pos) + TEXT.left;
    }
    if (label) {
      const s = document.createElement('span');
      s.textContent = label;
      next.appendChild(s);
    }

    const play = info.querySelector('.nfx-bb-play');
    const more = info.querySelector('.nfx-bb-more');
    const sid = item.ServerId || serverId();
    const playItem = (series && ep) ? ep : item;
    setCard(play, playItem, sid);
    play.setAttribute('data-positionticks', String(pos));
    play.querySelector('span').textContent = pos > 0 ? TEXT.resume : TEXT.play;
    play.setAttribute('aria-label', (pos > 0 ? TEXT.resume : TEXT.play) + ' ' + (item.Name || ''));
    setCard(more, item, sid);
    more.setAttribute('aria-label', TEXT.info + ': ' + (item.Name || ''));

    root.querySelector('.nfx-bb-rating').textContent = item.OfficialRating || '';
  }

  function setCard(btn, it, sid) {
    btn.setAttribute('data-id', it.Id);
    btn.setAttribute('data-serverid', sid);
    btn.setAttribute('data-type', it.Type);
    btn.setAttribute('data-mediatype', it.MediaType || (it.Type === 'Series' ? '' : 'Video'));
    btn.setAttribute('data-isfolder', it.IsFolder ? 'true' : 'false');
    if (it.SeriesId) btn.setAttribute('data-seriesid', it.SeriesId); else btn.removeAttribute('data-seriesid');
  }

  function fallbackClick(e) {
    if (nativeActions) return;
    const btn = e.target.closest && e.target.closest('.nfx-bb-btn');
    if (!btn) return;
    e.preventDefault();
    const id = btn.getAttribute('data-id');
    if (btn.classList.contains('nfx-bb-more')) {
      location.hash = '#/details?id=' + encodeURIComponent(id) + '&serverId=' + encodeURIComponent(btn.getAttribute('data-serverid'));
      return;
    }
    const a = api();
    const ticks = +btn.getAttribute('data-positionticks') || 0;
    const deviceId = a.deviceId && a.deviceId();
    a.getSessions({ deviceId: deviceId }).then(function (list) {
      const own = (list || []).filter(function (s) { return deviceId && s.DeviceId === deviceId; })[0];
      if (!own) throw new Error('no session for this browser');
      return a.sendPlayCommand(own.Id, { ItemIds: id, PlayCommand: 'PlayNow', StartPositionTicks: ticks });
    }).catch(function (err) {
      console.warn(LOG, 'play failed, opening the details page instead', err);
      location.hash = '#/details?id=' + encodeURIComponent(id) + '&serverId=' + encodeURIComponent(btn.getAttribute('data-serverid'));
    });
  }

  const B83 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';
  function d83(str) {
    let v = 0;
    for (let k = 0; k < str.length; k++) v = v * 83 + B83.indexOf(str.charAt(k));
    return v;
  }
  function toLinear(v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
  function toSrgb(v) {
    v = Math.max(0, Math.min(1, v));
    return Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255);
  }
  function signPow(v, e) { return (v < 0 ? -1 : 1) * Math.pow(Math.abs(v), e); }
  function blurPixels(hash, w, h) {
    if (!hash || hash.length < 6) return null;
    const size = d83(hash.charAt(0));
    const ny = Math.floor(size / 9) + 1;
    const nx = (size % 9) + 1;
    if (hash.length !== 4 + 2 * nx * ny) return null;
    const max = (d83(hash.charAt(1)) + 1) / 166;
    const colors = [];
    for (let c = 0; c < nx * ny; c++) {
      const v = c === 0 ? d83(hash.substring(2, 6)) : d83(hash.substring(4 + c * 2, 6 + c * 2));
      if (c === 0) colors.push([toLinear(v >> 16), toLinear((v >> 8) & 255), toLinear(v & 255)]);
      else {
        colors.push([signPow((Math.floor(v / 361) - 9) / 9, 2) * max,
          signPow((Math.floor(v / 19) % 19 - 9) / 9, 2) * max,
          signPow((v % 19 - 9) / 9, 2) * max]);
      }
    }
    const px = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let r = 0;
        let g = 0;
        let bl = 0;
        for (let j = 0; j < ny; j++) {
          for (let i = 0; i < nx; i++) {
            const f = Math.cos(Math.PI * x * i / w) * Math.cos(Math.PI * y * j / h);
            const col = colors[i + j * nx];
            r += col[0] * f; g += col[1] * f; bl += col[2] * f;
          }
        }
        const o = 4 * (x + y * w);
        px[o] = toSrgb(r); px[o + 1] = toSrgb(g); px[o + 2] = toSrgb(bl); px[o + 3] = 255;
      }
    }
    return px;
  }
  function paintBlur(item) {
    const c = root && root.querySelector('.nfx-bb-blur');
    const ctx = c && c.getContext && c.getContext('2d');
    if (!ctx) return;
    const tag = (item.BackdropImageTags || [])[0];
    const all = item.ImageBlurHashes && item.ImageBlurHashes.Backdrop;
    let px = null;
    try { px = blurPixels(tag && all && all[tag], c.width, c.height); } catch (e) { px = null; }
    if (px && window.ImageData) ctx.putImageData(new ImageData(px, c.width, c.height), 0, 0);
    else { ctx.fillStyle = '#1b1b1b'; ctx.fillRect(0, 0, c.width, c.height); }
    c.classList.add('on');
  }

  function capped(promise, ms, fallback) {
    return Promise.race([promise, new Promise(function (r) { setTimeout(function () { r(fallback); }, ms); })]);
  }

  function swapPicture(src, i) {
    if (!root || !src) return;
    const pics = root.querySelectorAll('.nfx-bb-pic');
    const cur = root.querySelector('.nfx-bb-pic.on');
    const nxt = cur === pics[0] ? pics[1] : pics[0];
    if (nxt.getAttribute('src') !== src) nxt.src = src;
    const ready = nxt.decode ? nxt.decode().catch(function () { /* show it anyway */ }) : null;
    Promise.resolve(ready).then(function () {
      if (!root || index !== i) return;
      nxt.classList.remove('on');
      void nxt.offsetWidth;
      nxt.classList.add('on');
      if (cur && cur !== nxt) cur.classList.remove('on');
    });
  }

  function show(i) {
    if (!root || !picks.length || switching) return;
    i = ((i % picks.length) + picks.length) % picks.length;
    if (i === index && root.querySelector('.nfx-bb-pic.on')) { schedule(SLIDE_MS); return; }
    const board = root;
    let item = picks[i];
    const src = pictureFor(item);
    const logoSrc = imageUrl(item, 'Logo');
    const info = root.querySelector('.nfx-bb-info');
    const firstPaint = index < 0;
    switching = true;
    clearTimeout(timer);
    if (!firstPaint) info.classList.add('out');

    let picOk = false;
    const pic = preload(src).then(function (ok) { picOk = ok; return ok; });
    const logo = preload(logoSrc).then(function (ok) { if (ok) logoReady[logoSrc] = true; });
    const wait = firstPaint ? 600 : 1500;
    Promise.all([capped(logo, wait), capped(loadNextUp(item), wait, null), capped(pic, firstPaint ? 0 : wait)])
      .then(function (r) {
        if (root !== board) return;
        switching = false;
        if (!root.isConnected) return;
        const at = picks.findIndex(function (it) { return it.Id === item.Id; });
        if (at < 0) { index = -1; show(i); return; }
        i = at;
        item = picks[at];
        index = i;
        paintBlur(item);
        if (picOk) swapPicture(src, i);
        else {
          const cur = root.querySelector('.nfx-bb-pic.on');
          if (cur) cur.classList.remove('on');
          pic.then(function (ok) { if (ok && root === board) swapPicture(src, i); });
        }
        fillInfo(item, Object.prototype.hasOwnProperty.call(nextUp, item.Id) ? nextUp[item.Id] : r[1]);
        void info.offsetWidth;
        info.classList.remove('out');
        const dots = root.querySelectorAll('.nfx-bb-dot');
        dots.forEach(function (d) { d.classList.remove('on'); d.firstChild.style.animationDelay = ''; });
        void root.offsetWidth;
        dots.forEach(function (d, n) {
          d.classList.toggle('done', n < i);
          d.classList.toggle('on', n === i);
          if (n === i) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current');
        });
        schedule(SLIDE_MS);
        if (item.Type === 'Series' && r[1] === null) {
          loadNextUp(item).then(function (ep) { if (ep && root === board && index === i) fillInfo(item, ep); });
        }
        if (picks.length > 1 && !SAVE_DATA) {
          const n = picks[(i + 1) % picks.length];
          preload(pictureFor(n));
          const ln = imageUrl(n, 'Logo');
          preload(ln).then(function (ok) { if (ok) logoReady[ln] = true; });
        }
        dbg('showing', i, item.Name, picOk ? '' : '(blur first)');
      });
  }

  function schedule(ms) {
    clearTimeout(timer);
    timer = null;
    remaining = ms;
    slideStarted = Date.now();
    if (picks.length < 2 || !(SECONDS > 0)) return;
    if (isPaused()) return;
    timer = setTimeout(function () { show(index + 1); }, ms);
  }

  function pauseReason() {
    if (hovering) return 'mouse over the text';
    if (focused) return 'keyboard focus';
    if (!inView) return 'scrolled away';
    if (document.hidden) return 'tab hidden';
    if (!onHome()) return 'not on Home';
    if (document.querySelector('.dialogContainer .dialog')) return 'dialog open';
    return '';
  }
  function isPaused() { return !!pauseReason(); }

  function updatePause() {
    if (!root) return;
    const p = isPaused();
    const was = root.classList.contains('paused');
    root.classList.toggle('paused', p);
    if (p && !was) {
      if (timer) { remaining = Math.max(0, remaining - (Date.now() - slideStarted)); clearTimeout(timer); timer = null; }
    } else if (!p && was) {
      if (!switching && picks.length > 1 && SECONDS > 0) {
        slideStarted = Date.now();
        timer = setTimeout(function () { show(index + 1); }, Math.max(400, remaining));
      }
    }
  }

  function homeTab() {
    return document.querySelector('#indexPage:not(.hide) #homeTab.is-active') ||
      document.querySelector('#indexPage:not(.hide) #homeTab:not(.hide)');
  }
  function onHome() {
    const t = homeTab();
    return !!(t && root && t.contains(root));
  }

  function place() {
    if (!root || !root.isConnected) return;
    root.style.marginTop = '0px';
    const top = root.getBoundingClientRect().top + window.pageYOffset;
    root.style.marginTop = top > 0 ? (-top) + 'px' : '0px';
  }

  let io = null;
  function mount(tab) {
    const returning = !wasOnHome;
    if (!root) root = build();
    const board = root;
    tab.insertBefore(root, tab.firstChild);
    tab.classList.add('nfx-bb-on');
    place();
    setTimeout(function () {
      const box = root && root.querySelector('.nfx-bb-actions');
      nativeActions = !!(box && box.classList.contains('itemsContainer'));
      dbg('native actions', nativeActions);
    }, 300);
    if (!io && window.IntersectionObserver) {
      io = new IntersectionObserver(function (entries) {
        inView = entries[entries.length - 1].intersectionRatio > 0.35;
        updatePause();
      }, { threshold: [0, 0.35, 0.6] });
      io.observe(root);
    }
    fetchPicks().then(function (list) {
      if (root !== board) return;
      if (!list.length) { root.classList.add('nfx-bb-empty'); tab.classList.remove('nfx-bb-on'); return; }
      root.classList.remove('nfx-bb-empty');
      tab.classList.add('nfx-bb-on');
      if (root.getAttribute('data-for') !== picksUser + ':' + picksAt) {
        root.setAttribute('data-for', picksUser + ':' + picksAt);
        index = -1;
        renderDots();
        show(0);
      } else {
        if (index < 0) show(0);
        updatePause();
        if (returning) setTimeout(function () { if (picks.length) refreshPicks(picksUser); }, 1000);
      }
      place();
    });
  }

  function tick() {
    if (!document.getElementById('nfx-bb-style') && document.head) document.head.appendChild(style);
    const uid = userId();
    if (uid !== lastUser) { lastUser = uid; reset(); }
    if (!uid) return;
    if (!loading && (lastError ? Date.now() - failedAt >= 30e3 : picksUser !== uid)) {
      fetchPicks().then(function (list) {
        const now = homeTab();
        if (list.length && now && root && root.classList.contains('nfx-bb-empty')) mount(now);
        if (list.length && !SAVE_DATA && index < 0) {
          preload(pictureFor(list[0]));
          const l = imageUrl(list[0], 'Logo');
          preload(l).then(function (ok) { if (ok) logoReady[l] = true; });
        }
      });
    }
    const tab = homeTab();
    const home = !!tab;
    if (tab && (!root || !tab.contains(root) || tab.firstElementChild !== root || !wasOnHome)) mount(tab);
    wasOnHome = home;
    updatePause();
  }

  let resizeT = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeT);
    resizeT = setTimeout(place, 200);
  });
  document.addEventListener('visibilitychange', updatePause);
  window.addEventListener('hashchange', function () { setTimeout(tick, 50); });
  setInterval(tick, 1000);
  tick();

  reg.scripts.billboard = {
    check: function () {
      return {
        signedIn: !!userId(),
        onHome: onHome(),
        slides: picks.length,
        showing: picks[index] ? picks[index].Name : null,
        paused: !!(root && root.classList.contains('paused')),
        pausedBy: pauseReason(),
        jellyfinButtons: nativeActions,
        dataSaver: SAVE_DATA,
        imageWidth: backdropWidth(),
        mediaBarPluginToo: !!document.getElementById('slides-container'),
        error: lastError
      };
    }
  };
})();
