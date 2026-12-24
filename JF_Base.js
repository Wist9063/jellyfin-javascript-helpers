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
  function logger(prefix, always) {
    return function () {
      if (!always && !debugOn()) return;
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
    if (console.table) console.table(out); else console.log(out);
    return out;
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

  function mainVideo() { return document.querySelector('video.htmlvideoplayer'); }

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

  reg.base = {
    version: 2,
    state: snapshot,
    itemPromise: itemPromise,
    position: position,
    lookup: lookup,
    session: session,
    apiGet: apiGet,
    logger: logger,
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