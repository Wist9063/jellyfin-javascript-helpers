// Shared base for the player scripts. Docs: README.md
(function () {
  'use strict';
  if (window.nfx && window.nfx.base) return;

  const LOG = '[nfx-base]';
  const reg = (window.nfx = window.nfx || {});
  reg.scripts = reg.scripts || {};

  function debugOn() {
    if (window.nfxDebugOn) return true;
    try { return localStorage.getItem('nfxDebug') === '1'; } catch (e) { return false; }
  }
  function logger(prefix) {
    return function () {
      if (!debugOn()) return;
      console.log.apply(console, [prefix].concat(Array.prototype.slice.call(arguments)));
    };
  }
  const dbg = logger(LOG);
  reg.debug = function (on) {
    const v = on !== false;
    window.nfxDebugOn = v;
    try { localStorage.setItem('nfxDebug', v ? '1' : '0'); } catch (e) { /* private mode */ }
    console.log('[nfx] debug logging ' + (v ? 'on' : 'off') +
      ' - reload the page to catch startup messages');
    return v;
  };
  reg.check = function () {
    const out = {};
    Object.keys(reg.scripts).sort().forEach(function (name) {
      try { out[name] = reg.scripts[name].check(); }
      catch (e) { out[name] = { error: String(e && e.message || e) }; }
    });
    Object.keys(window.nfxSettings || {}).forEach(function (name) {
      if (!reg.scripts[name]) console.warn('[nfx] nfxSettings.' + name + ' matches no installed script');
    });
    if (console.table) console.table(out); else console.log(out);
    return out;
  };
  reg.settings = function (name, log, defaults) {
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

  const state = {
    id: null, ticks: null, videoTime: null, video: null,
    audioIndex: null, subIndex: null, sourceId: null, playMethod: null
  };
  let details = null;
  const itemCache = {};
  const itemOrder = [];
  const CACHE_ITEMS = 20;
  const subs = [];
  let hookedApi = null;
  let sessionId = null;

  function pickVisible(sel) {
    const all = document.querySelectorAll(sel);
    let fallback = null;
    for (let i = 0; i < all.length; i++) {
      if (all[i].closest('.hide')) continue;
      if (all[i].getClientRects().length) return all[i];
      fallback = all[i];
    }
    return fallback;
  }

  function mainVideo() {
    return pickVisible('video.htmlvideoplayer') || document.querySelector('video.htmlvideoplayer');
  }

  function press(btn) {
    const kind = window.PointerEvent ? 'pointer' : 'mouse';
    btn.dispatchEvent(new Event(kind + 'down'));
    btn.dispatchEvent(new Event(kind + 'up'));
    btn.click();
  }

  function notify() {
    for (let i = 0; i < subs.length; i++) {
      try { subs[i](snapshot()); } catch (e) { console.warn(LOG, 'subscriber failed', e); }
    }
  }

  function snapshot() {
    return {
      id: state.id, item: details,
      audioIndex: state.audioIndex, subIndex: state.subIndex, sourceId: state.sourceId,
      playMethod: state.playMethod
    };
  }

  function apiGet(path, params) {
    const api = window.ApiClient;
    const url = api.getUrl(path, params);
    if (typeof api.getJSON === 'function') return api.getJSON(url);
    return api.ajax({ type: 'GET', url: url, dataType: 'json' });
  }

  function touch(id) {
    const i = itemOrder.indexOf(id);
    if (i >= 0) itemOrder.splice(i, 1);
    itemOrder.push(id);
    while (itemOrder.length > CACHE_ITEMS) {
      const old = itemOrder.shift();
      if (old !== state.id) delete itemCache[old];
    }
  }

  function itemPromise(id) {
    const api = window.ApiClient;
    if (!api || !id) return Promise.resolve(null);
    touch(id);
    if (!itemCache[id]) {
      itemCache[id] = Promise.resolve()
        .then(function () { return api.getItem(api.getCurrentUserId(), id); })
        .catch(function (e) {
          console.warn(LOG, 'could not load item', e);
          delete itemCache[id];
          return null;
        });
    }
    return itemCache[id];
  }

  function onReport(name, info) {
    if (name === 'reportPlaybackStopped') {
      if (!info || info.ItemId === state.id) {
        dbg('playback stopped');
        state.id = null; state.ticks = null; state.video = null;
        state.audioIndex = null; state.subIndex = null; state.sourceId = null;
        state.playMethod = null;
        sessionId = null;
        details = null;
        notify();
      }
      return;
    }
    if (!info || !info.ItemId) return;
    const changed = info.ItemId !== state.id;
    if (changed) {
      state.audioIndex = null; state.subIndex = null; state.sourceId = null;
      state.playMethod = null;
      details = null;
      state.id = info.ItemId;
      dbg('now playing', state.id);
    }
    if (typeof info.PositionTicks === 'number') {
      const v = mainVideo();
      state.ticks = info.PositionTicks;
      state.video = v;
      state.videoTime = v ? v.currentTime : null;
    }
    if (typeof info.AudioStreamIndex === 'number') state.audioIndex = info.AudioStreamIndex;
    if ('SubtitleStreamIndex' in info) {
      state.subIndex = typeof info.SubtitleStreamIndex === 'number' ? info.SubtitleStreamIndex : -1;
    }
    if (info.MediaSourceId) state.sourceId = info.MediaSourceId;
    if (info.PlayMethod) state.playMethod = info.PlayMethod;
    if (changed) {
      notify();
      itemPromise(state.id).then(function (item) {
        if (state.id !== info.ItemId) return;
        details = item;
        dbg('item details', item && item.Type, item && item.Name);
        notify();
      });
    }
  }

  function hookReports() {
    const api = window.ApiClient;
    if (!api || api === hookedApi) return;
    ['reportPlaybackStart', 'reportPlaybackProgress', 'reportPlaybackStopped'].forEach(function (name) {
      const orig = api[name];
      if (typeof orig !== 'function' || orig.__nfxBase) return;
      const wrapped = function (info) {
        try { onReport(name, info); } catch (e) { /* never break Jellyfin's reporting */ }
        return orig.apply(this, arguments);
      };
      wrapped.__nfxBase = true;
      api[name] = wrapped;
    });
    hookedApi = api;
    dbg('listening to playback reports');
  }

  function position(video, fallbackTicks) {
    const v = video || mainVideo();
    if (state.ticks != null) {
      if (v && state.video === v && state.videoTime != null) {
        const delta = v.currentTime - state.videoTime;
        if (isFinite(delta)) return Math.max(0, state.ticks + delta * 1e7);
      }
      return state.ticks;
    }
    if (fallbackTicks != null) return fallbackTicks;
    return v ? v.currentTime * 1e7 : 0;
  }

  function ownSessions() {
    return Promise.resolve().then(function () {
      const api = window.ApiClient;
      const deviceId = api.deviceId();
      return Promise.resolve(api.getSessions({ deviceId: deviceId })).then(function (list) {
        return (list || []).filter(function (s) { return deviceId && s.DeviceId === deviceId; });
      });
    });
  }

  function lookup() {
    return ownSessions()
      .then(function (list) {
        const s = list.find(function (x) { return x.NowPlayingItem; });
        if (!s) return null;
        const ps = s.PlayState || {};
        sessionId = s.Id || sessionId;
        return {
          id: s.NowPlayingItem.Id,
          ticks: ps.PositionTicks != null ? ps.PositionTicks : null,
          audioIndex: typeof ps.AudioStreamIndex === 'number' ? ps.AudioStreamIndex : null,
          subIndex: typeof ps.SubtitleStreamIndex === 'number' ? ps.SubtitleStreamIndex : -1,
          sourceId: ps.MediaSourceId || null
        };
      })
      .catch(function (e) { console.warn(LOG, 'session lookup failed', e); return null; });
  }

  function session(force) {
    if (sessionId && !force) return Promise.resolve(sessionId);
    return ownSessions()
      .then(function (list) {
        sessionId = list[0] ? list[0].Id : null;
        return sessionId;
      })
      .catch(function () { return null; });
  }

  function isMainVideo(v) {
    return !!v && v.tagName === 'VIDEO' &&
      (v.classList.contains('htmlvideoplayer') || !!v.closest('.videoPlayerContainer'));
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function stripTags(s) { return (s || '').replace(/<[^>]*>/g, '').trim(); }

  function overlayHost() {
    const fs = document.fullscreenElement || document.webkitFullscreenElement;
    return fs && fs.tagName !== 'VIDEO' ? fs : document.body;
  }

  function applyThemeFont(o) {
    const ref = document.querySelector(
      '.videoOsdBottom, .osdTitle, .skinHeader, .mainAnimatedPage, .mainAnimatedPages'
    ) || document.body;
    const cs = getComputedStyle(ref);
    o.style.fontFamily = cs.fontFamily;
    return cs;
  }

  function themeColor() {
    const wrap = el('div', 'itemProgressBar');
    const probe = el('div', 'itemProgressBarForeground');
    wrap.style.cssText = 'position:absolute;visibility:hidden;width:10px;height:4px;';
    wrap.appendChild(probe);
    document.body.appendChild(wrap);
    const c = getComputedStyle(probe).backgroundColor;
    wrap.remove();
    return c && c !== 'transparent' && c !== 'rgba(0, 0, 0, 0)' ? c : '#e50914';
  }

  function thumbUrl(it, maxWidth) {
    const api = window.ApiClient;
    if (it.ImageTags && it.ImageTags.Primary) {
      return api.getImageUrl(it.Id, { type: 'Primary', maxWidth: maxWidth, tag: it.ImageTags.Primary });
    }
    if (it.ParentThumbItemId && it.ParentThumbImageTag) {
      return api.getImageUrl(it.ParentThumbItemId, { type: 'Thumb', maxWidth: maxWidth, tag: it.ParentThumbImageTag });
    }
    if (it.ParentBackdropItemId && it.ParentBackdropImageTags && it.ParentBackdropImageTags[0]) {
      return api.getImageUrl(it.ParentBackdropItemId,
        { type: 'Backdrop', maxWidth: maxWidth, tag: it.ParentBackdropImageTags[0] });
    }
    return null;
  }

  function findStats() { return pickVisible('.playerStats-stats'); }

  function isHeader(n) {
    if (n.matches('.playerStats-stat-header, [class*="header"]')) return true;
    const l = n.querySelector('.playerStats-stat-label');
    const v = n.querySelector('.playerStats-stat-value');
    return !!l && /info\s*:?\s*$/i.test(l.textContent) && (!v || !v.textContent.trim());
  }

  function isAddedRow(n) { return /\bnfx-[a-z]+-row\b/.test(n.className || ''); }

  function statsRow(opts) {
    let statsEl = null;
    let watched = null;
    let observer = null;
    let updateTimer = null;
    let shown = { now: 'measuring...', extra: '', color: '' };
    const moves = { at: 0, n: 0, frozen: false };

    function placement(row) {
      for (let i = 0; i < opts.follow.length; i++) {
        const f = statsEl.querySelector(opts.follow[i]);
        if (f && f !== row) return f;
      }
      const heads = [];
      const cands = statsEl.querySelectorAll('.playerStats-stat, [class*="header"]');
      for (let i = 0; i < cands.length; i++) {
        if (!isAddedRow(cands[i]) && isHeader(cands[i])) heads.push(cands[i]);
      }
      for (let s = 0; s < opts.sections.length; s++) {
        for (let h = 0; h < heads.length; h++) {
          if (!opts.sections[s].test(heads[h].textContent)) continue;
          if (opts.atTop) return heads[h];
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

      let row = statsEl.querySelector('.' + opts.rowClass);
      if (!row) {
        row = document.createElement('div');
        row.className = 'playerStats-stat ' + opts.rowClass;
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
      const wantLabel = opts.label + (colon ? ':' : '');
      if (label.textContent !== wantLabel) label.textContent = wantLabel;

      const now = row.querySelector('.nfx-now');
      const extra = row.querySelector('.nfx-extra');
      if (now.textContent !== shown.now) now.textContent = shown.now;
      if (extra.textContent !== shown.extra) extra.textContent = shown.extra;
      if (now.__nfxColor !== shown.color) { now.style.color = shown.color; now.__nfxColor = shown.color; }
    }

    function update() {
      statsEl = findStats() || statsEl;
      shown = opts.measure(statsEl);
      ensureRow();
    }

    function panelOf(el) { return el.closest('.playerStats') || el.parentNode || el; }

    function start(el) {
      statsEl = el;
      moves.n = 0;
      moves.frozen = false;
      watched = panelOf(el);
      observer = new MutationObserver(ensureRow);
      observer.observe(watched, { childList: true, subtree: true });
      update();
      updateTimer = setInterval(update, opts.every);
    }

    function stop() {
      clearInterval(updateTimer);
      updateTimer = null;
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

    return { panel: findStats, value: function () { return shown.now + shown.extra; } };
  }

  reg.base = {
    version: 5,
    state: snapshot,
    itemPromise: itemPromise,
    position: position,
    lookup: lookup,
    session: session,
    apiGet: apiGet,
    logger: logger,
    pickVisible: pickVisible,
    mainVideo: mainVideo,
    isMainVideo: isMainVideo,
    press: press,
    el: el,
    stripTags: stripTags,
    overlayHost: overlayHost,
    applyThemeFont: applyThemeFont,
    themeColor: themeColor,
    thumbUrl: thumbUrl,
    statsRow: statsRow,
    on: function (fn) {
      subs.push(fn);
      return function () {
        const i = subs.indexOf(fn);
        if (i >= 0) subs.splice(i, 1);
      };
    }
  };

  reg.scripts.base = {
    check: function () {
      return {
        hooked: !!hookedApi,
        playing: state.id || '-',
        cachedItems: itemOrder.length,
        type: details && details.Type || '-',
        name: details && (details.Name || '') || '-',
        subscribers: subs.length,
        debug: debugOn()
      };
    }
  };

  document.addEventListener('emptied', function (e) {
    if (e.target === state.video) state.video = null;
  }, true);

  hookReports();
  setInterval(function () {
    hookReports();
    if (!mainVideo() && state.id) { onReport('reportPlaybackStopped', null); }
  }, 1000);

  console.log(LOG, 'loaded');
})();