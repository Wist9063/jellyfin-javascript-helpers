// Episode panel in the player. Needs JF_Base.js. Docs: PlayerHelpers/README.md
(function waitForBase(tries) {
  'use strict';
  const base = window.nfx && window.nfx.base;
  if (!base || !(base.version >= 2)) {
    if (tries === 50) console.error('[nfx-episodes] needs the current JF_Base.js, see README.md');
    setTimeout(function () { waitForBase(tries + 1); }, 200);
    return;
  }
  if (window.__nfxEpisodesLoaded) return;
  window.__nfxEpisodesLoaded = true;

  // ---- Settings ----
  const POPOVER = true;           // true = pops out of the Episodes button, false = full-height drawer
  const PANEL_WIDTH = '420px';    // never wider than 92% of the screen
  const THUMB_WIDTH = '120px';
  const ACCENT = null;            // null = match your theme's progress bars, or e.g. '#e50914'
  const SHOW = {
    seasons: true,                // season picker in the header
    runtime: true,                // runtime next to each title
    description: true,            // two lines of the episode overview
    progress: true                // progress bar / watched check on the thumbnail
  };
  // The button is inserted before the first of these that exists in the controls
  const BUTTON_ANCHORS = ['.btnSubtitles', '.btnAudio', '.btnFullscreen', '.btnNextTrack'];
  const TEXT = {
    button: 'Episodes',
    loading: 'Loading episodes...',
    empty: 'No episodes found.',
    failed: 'Could not start that episode.',
    markWatched: 'Mark watched',
    markUnwatched: 'Mark unwatched',
    markFailed: 'Could not change the watched state.',
    season: 'Season '
  };
  const RETRY_MS = 3000;          // wait this long before asking again after a failed load
  const LOG = '[nfx-episodes]';
  const DEBUG = false;

  let root = null;
  let parts = null;
  let open = false;
  let currentId = null;
  let current = null;
  let shownSeasonId = null;
  let starting = false;
  const seasonsCache = {};
  const episodesCache = {};

  const ICON_EPISODES = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" ' +
    'd="M19 9H2v2h17V9zm0-4H2v2h17V5zM2 15h13v-2H2v2zm15-2v6l5-3-5-3z"/></svg>';
  const ICON_CLOSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" ' +
    'd="M19 6.4L17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z"/></svg>';
  const ICON_CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" ' +
    'd="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z"/></svg>';
  const ICON_MARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" ' +
    'd="M12 2a10 10 0 100 20 10 10 0 000-20zm0 18a8 8 0 110-16 8 8 0 010 16zm-1.2-5.2L7.6 11.6l' +
    '1.4-1.4 1.8 1.8 4-4 1.4 1.4-5.4 5.4z"/></svg>';

  const style = document.createElement('style');
  style.textContent = `
    .btnNfxEpisodes svg { width: 1.6em; height: 1.6em; vertical-align: middle; }
    #nfx-eps {
      position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 99995;
      pointer-events: none; visibility: hidden; transition: visibility 0s linear .2s;
    }
    #nfx-eps.show { pointer-events: auto; visibility: visible; transition-delay: 0s; }
    #nfx-eps .nfx-eps-panel {
      position: absolute; box-sizing: border-box; display: flex; flex-direction: column;
      width: ${PANEL_WIDTH}; max-width: 92vw;
      background: rgba(16,16,16,.96); color: #fff;
      font-size: clamp(.85rem, 1vw, 1rem);
      transition: opacity .2s ease, transform .2s ease;
    }
    #nfx-eps.pop .nfx-eps-panel {
      border-radius: 10px; max-height: 70vh; overflow: hidden;
      box-shadow: 0 12px 44px rgba(0,0,0,.7);
      opacity: 0; transform-origin: bottom right; transform: translateY(10px) scale(.96);
    }
    #nfx-eps.pop.show .nfx-eps-panel { opacity: 1; transform: none; }
    #nfx-eps.drawer .nfx-eps-panel {
      top: 0; right: 0; bottom: 0; box-shadow: -10px 0 40px rgba(0,0,0,.6);
      transform: translateX(100%);
    }
    #nfx-eps.drawer.show .nfx-eps-panel { transform: none; }
    #nfx-eps .nfx-eps-head {
      padding: 1em 1em .7em; border-bottom: 1px solid rgba(255,255,255,.12);
    }
    #nfx-eps .nfx-eps-titlerow { display: flex; align-items: center; gap: .6em; }
    #nfx-eps .nfx-eps-series {
      flex: 1; min-width: 0; font-weight: 700; font-size: 1.15em;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    #nfx-eps button.nfx-eps-close {
      background: transparent; border: 0; color: #fff; cursor: pointer;
      padding: .15em; line-height: 0; border-radius: 4px;
    }
    #nfx-eps button.nfx-eps-close:hover { background: rgba(255,255,255,.15); }
    #nfx-eps .nfx-eps-close svg { width: 1.4em; height: 1.4em; }
    #nfx-eps select.nfx-eps-seasons {
      font: inherit; color: #fff; background: rgba(255,255,255,.12);
      border: 1px solid rgba(255,255,255,.25); border-radius: 4px;
      padding: .35em .6em; margin-top: .7em; max-width: 100%;
    }
    #nfx-eps select.nfx-eps-seasons option { color: #111; }
    #nfx-eps .nfx-eps-list {
      flex: 1; overflow-y: auto; padding: .3em 0 1em; overscroll-behavior: contain;
    }
    #nfx-eps .nfx-eps-row {
      position: relative; display: flex; gap: .75em; align-items: flex-start;
      width: 100%; box-sizing: border-box; text-align: left;
      background: transparent; border: 0; color: inherit; font: inherit;
      padding: .7em 1em; cursor: pointer;
    }
    #nfx-eps .nfx-eps-row:hover, #nfx-eps .nfx-eps-row:focus {
      background: rgba(255,255,255,.08); outline: none;
    }
    #nfx-eps .nfx-eps-row.is-current { background: rgba(255,255,255,.13); }
    #nfx-eps button.nfx-eps-mark {
      flex: none; align-self: center; padding: .3em; margin-left: .2em;
      background: transparent; border: 0; border-radius: 50%; color: #c8c8c8;
      cursor: pointer; opacity: 0; transition: opacity .15s ease, color .15s ease;
    }
    #nfx-eps .nfx-eps-row:hover button.nfx-eps-mark,
    #nfx-eps .nfx-eps-row:focus-within button.nfx-eps-mark,
    #nfx-eps button.nfx-eps-mark.is-played { opacity: 1; }
    #nfx-eps button.nfx-eps-mark.is-played { color: var(--nfx-accent, #e50914); }
    #nfx-eps button.nfx-eps-mark:hover { background: rgba(255,255,255,.15); color: #fff; }
    #nfx-eps button.nfx-eps-mark svg { width: 1.3em; height: 1.3em; display: block; }
    #nfx-eps .nfx-eps-row.is-current::before {
      content: ''; position: absolute; left: 0; top: .5em; bottom: .5em; width: 3px;
      border-radius: 0 2px 2px 0; background: var(--nfx-accent, #e50914);
    }
    #nfx-eps .nfx-eps-num {
      flex: none; width: 1.5em; padding-top: .15em; text-align: center;
      color: #b3b3b3; font-size: 1.05em;
    }
    #nfx-eps .nfx-eps-thumb {
      position: relative; flex: none; width: ${THUMB_WIDTH};
      border-radius: 4px; overflow: hidden; background: #2a2a2a;
    }
    #nfx-eps .nfx-eps-ratio { width: 100%; height: 0; padding-top: 56.25%; }
    #nfx-eps .nfx-eps-thumb img {
      position: absolute; top: 0; left: 0; width: 100%; height: 100%; object-fit: cover;
    }
    #nfx-eps .nfx-eps-prog {
      position: absolute; left: 0; right: 0; bottom: 0; height: 3px;
      background: rgba(255,255,255,.35);
    }
    #nfx-eps .nfx-eps-prog i { display: block; height: 100%; background: var(--nfx-accent, #e50914); }
    #nfx-eps .nfx-eps-check {
      position: absolute; right: 3px; top: 3px; width: 1.1em; height: 1.1em; color: #fff;
      filter: drop-shadow(0 1px 2px rgba(0,0,0,.9));
    }
    #nfx-eps .nfx-eps-check svg { width: 100%; height: 100%; }
    #nfx-eps .nfx-eps-meta { flex: 1; min-width: 0; }
    #nfx-eps .nfx-eps-line { display: flex; gap: .6em; align-items: baseline; }
    #nfx-eps .nfx-eps-name {
      flex: 1; min-width: 0; font-weight: 600;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    #nfx-eps .nfx-eps-time { flex: none; color: #b3b3b3; font-size: .85em; }
    #nfx-eps .nfx-eps-desc {
      margin-top: .25em; color: #b3b3b3; font-size: .85em; line-height: 1.35;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    }
    #nfx-eps .nfx-eps-msg { padding: 1em; color: #b3b3b3; }
    #nfx-eps .nfx-eps-status { margin-top: .6em; font-size: .85em; color: #f87171; }
    @media (max-width: 600px) {
      #nfx-eps .nfx-eps-panel { width: 100%; }
      #nfx-eps .nfx-eps-thumb { width: 96px; }
    }
    @media (prefers-reduced-motion: reduce) {
      #nfx-eps .nfx-eps-panel { transition: none; }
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

  function stripTags(s) { return (s || '').replace(/<[^>]*>/g, '').trim(); }

  function overlayHost() {
    const fs = document.fullscreenElement || document.webkitFullscreenElement;
    return fs && fs.tagName !== 'VIDEO' ? fs : document.body;
  }

  function applyThemeFont(o) {
    const ref = document.querySelector(
      '.videoOsdBottom, .osdTitle, .skinHeader, .mainAnimatedPage, .mainAnimatedPages'
    ) || document.body;
    o.style.fontFamily = getComputedStyle(ref).fontFamily;
  }

  function accentColor() {
    if (ACCENT) return ACCENT;
    const wrap = el('div', 'itemProgressBar');
    const probe = el('div', 'itemProgressBarForeground');
    wrap.style.cssText = 'position:absolute;visibility:hidden;width:10px;height:4px;';
    wrap.appendChild(probe);
    document.body.appendChild(wrap);
    const c = getComputedStyle(probe).backgroundColor;
    wrap.remove();
    return c && c !== 'transparent' && c !== 'rgba(0, 0, 0, 0)' ? c : '#e50914';
  }

  function runtimeText(ticks) {
    if (!ticks) return '';
    const mins = Math.round(ticks / 6e8);
    if (mins < 60) return mins + 'm';
    return Math.floor(mins / 60) + 'h ' + (mins % 60) + 'm';
  }

  function thumbUrl(it) {
    const api = window.ApiClient;
    if (it.ImageTags && it.ImageTags.Primary) {
      return api.getImageUrl(it.Id, { type: 'Primary', maxWidth: 320, tag: it.ImageTags.Primary });
    }
    if (it.ParentThumbItemId && it.ParentThumbImageTag) {
      return api.getImageUrl(it.ParentThumbItemId, { type: 'Thumb', maxWidth: 320, tag: it.ParentThumbImageTag });
    }
    if (it.ParentBackdropItemId && it.ParentBackdropImageTags && it.ParentBackdropImageTags[0]) {
      return api.getImageUrl(it.ParentBackdropItemId,
        { type: 'Backdrop', maxWidth: 320, tag: it.ParentBackdropImageTags[0] });
    }
    return null;
  }

  function setPlayed(item, played) {
    const api = window.ApiClient;
    const userId = api.getCurrentUserId();
    if (played && typeof api.markPlayed === 'function') {
      return Promise.resolve(api.markPlayed(userId, item.Id, new Date()));
    }
    if (!played && typeof api.markUnplayed === 'function') {
      return Promise.resolve(api.markUnplayed(userId, item.Id));
    }
    return api.ajax({
      type: played ? 'POST' : 'DELETE',
      url: api.getUrl('Users/' + userId + '/PlayedItems/' + item.Id),
      dataType: 'json'
    });
  }

  function forget() {
    closePanel();
    currentId = null;
    current = null;
    updateButton();
  }

  function playerGone() {
    const v = document.querySelector('video.htmlvideoplayer');
    if (!v || !document.contains(v) || v.closest('.hide')) return true;
    const osd = activeOsd();
    if (!osd || !document.contains(osd)) return true;
    const container = v.closest('.videoPlayerContainer') || v.parentElement;
    if (container) {
      const cs = getComputedStyle(container);
      if (cs.display === 'none' || cs.visibility === 'hidden') return true;
    }
    return false;
  }

  function onItem(itemId) {
    if (itemId === currentId) return;
    currentId = itemId;
    dbg('now playing', itemId);
    base.itemPromise(itemId)
      .then(function (item) {
        if (currentId !== itemId) return;
        if (!item) throw new Error('empty answer');
        current = item;
        dbg('item is', current.Type, current.Name);
        updateButton();
        if (!open) return;
        if (current.Type !== 'Episode') { closePanel(); return; }
        loadSeason(current.SeasonId, true);
      })
      .catch(function (e) {
        console.warn(LOG, 'could not load the current item', e);
        setTimeout(function () {
          if (currentId === itemId && !(current && current.Id === itemId)) currentId = null;
        }, RETRY_MS);
      });
  }

  function rendered(el) { return el.getClientRects().length > 0; }
  function activeOsd() {
    const all = document.querySelectorAll('.videoOsdBottom');
    let visible = null, notHidden = null;
    for (let i = 0; i < all.length; i++) {
      if (all[i].closest('.hide')) continue;
      notHidden = all[i];
      if (rendered(all[i])) visible = all[i];
    }
    return visible || notHidden || all[all.length - 1] || null;
  }

  function ourButton() {
    const osd = activeOsd();
    return osd ? osd.querySelector('.btnNfxEpisodes') : null;
  }

  function updateButton() {
    const show = current && current.Type === 'Episode';
    const all = document.querySelectorAll('.btnNfxEpisodes');
    for (let i = 0; i < all.length; i++) all[i].style.display = show ? '' : 'none';
  }

  function injectButton() {
    const osd = activeOsd();
    if (!osd) return;
    const strays = document.querySelectorAll('.btnNfxEpisodes');
    for (let i = 0; i < strays.length; i++) {
      if (!osd.contains(strays[i])) { strays[i].remove(); dbg('moved the button to the current controls'); }
    }
    let anchor = null;
    for (let i = 0; i < BUTTON_ANCHORS.length && !anchor; i++) {
      anchor = osd.querySelector(BUTTON_ANCHORS[i]);
    }
    if (!anchor || !anchor.parentNode) {
      dbg('no control button to anchor to; tried', BUTTON_ANCHORS.join(', '));
      return;
    }
    const existing = osd.querySelector('.btnNfxEpisodes');
    if (existing) {
      if (existing.parentNode === anchor.parentNode) return;
      existing.remove();
    }
    const btn = anchor.cloneNode(false);
    btn.className = (anchor.className || '')
      .replace(/\bbtn[A-Za-z0-9_]+\b/g, '')
      .replace(/\b(hide|hidden)\b/g, '')
      .replace(/\s+/g, ' ').trim() + ' btnNfxEpisodes';
    btn.removeAttribute('hidden');
    btn.style.display = '';
    btn.removeAttribute('id');
    btn.setAttribute('title', TEXT.button);
    btn.setAttribute('aria-label', TEXT.button);
    btn.innerHTML = ICON_EPISODES;
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      toggle();
    });
    anchor.parentNode.insertBefore(btn, anchor);
    dbg('button added next to', anchor.className);
    updateButton();
  }

  function getSeasons(seriesId) {
    if (!seasonsCache[seriesId]) {
      const api = window.ApiClient;
      seasonsCache[seriesId] = base.apiGet('Shows/' + seriesId + '/Seasons',
        { userId: api.getCurrentUserId() })
        .then(function (res) { return (res && res.Items) || []; })
        .catch(function (e) {
          console.warn(LOG, 'could not load seasons', e);
          delete seasonsCache[seriesId];
          return [];
        });
    }
    return seasonsCache[seriesId];
  }

  function getEpisodes(seriesId, seasonId) {
    const api = window.ApiClient;
    return base.apiGet('Shows/' + seriesId + '/Episodes',
      { userId: api.getCurrentUserId(), seasonId: seasonId, fields: 'Overview' })
      .then(function (res) {
        const items = (res && res.Items) || [];
        episodesCache[seasonId] = items;
        return items;
      })
      .catch(function (e) {
        console.warn(LOG, 'could not load episodes', e);
        return episodesCache[seasonId] || [];
      });
  }

  // The names must be exactly ItemIds / PlayCommand / StartPositionTicks: the server
  // ignores anything else, and a play command without ItemIds makes the player grab
  // the first items of the whole library (a completely different show).
  function sendPlay(sid, item, resume) {
    const api = window.ApiClient;
    if (!item || !item.Id) return Promise.reject(new Error('no episode id'));
    const cmd = { ItemIds: item.Id, PlayCommand: 'PlayNow' };
    if (resume > 0) cmd.StartPositionTicks = resume;
    if (typeof api.sendPlayCommand === 'function') return Promise.resolve(api.sendPlayCommand(sid, cmd));
    return api.ajax({ type: 'POST', url: api.getUrl('Sessions/' + sid + '/Playing', cmd) });
  }

  function play(item) {
    const ud = item.UserData || {};
    const resume = !ud.Played && ud.PlaybackPositionTicks > 0 ? ud.PlaybackPositionTicks : 0;
    return base.session().then(function (sid) {
      if (!sid) throw new Error('no session');
      return sendPlay(sid, item, resume).catch(function (err) {
        dbg('play command failed, retrying with a fresh session', err);
        return base.session(true).then(function (fresh) {
          if (!fresh || fresh === sid) throw err;
          return sendPlay(fresh, item, resume);
        });
      });
    });
  }

  function positionPanel() {
    if (!POPOVER || !parts) return;
    const p = parts.panel;
    const margin = 12;
    const btn = ourButton();
    const r = btn ? btn.getBoundingClientRect() : null;
    if (!r || !r.width || !r.height) {
      if (!p.style.bottom) { p.style.right = margin + 'px'; p.style.bottom = margin + 'px'; }
      return;
    }
    const right = Math.max(margin, Math.round(window.innerWidth - r.right - 4));
    const bottom = Math.max(margin, Math.round(window.innerHeight - r.top + 10));
    p.style.right = right + 'px';
    p.style.bottom = bottom + 'px';
  }

  function ensurePanel() {
    if (!root) {
      root = el('div');
      root.id = 'nfx-eps';
      const panel = el('div', 'nfx-eps-panel');
      const head = el('div', 'nfx-eps-head');
      const titleRow = el('div', 'nfx-eps-titlerow');
      const series = el('div', 'nfx-eps-series');
      const close = el('button', 'nfx-eps-close');
      close.type = 'button';
      close.setAttribute('aria-label', 'Close');
      close.innerHTML = ICON_CLOSE;
      close.addEventListener('click', function (e) { e.stopPropagation(); closePanel(); });
      titleRow.appendChild(series);
      titleRow.appendChild(close);
      head.appendChild(titleRow);
      const seasons = el('select', 'nfx-eps-seasons');
      seasons.addEventListener('change', function () { loadSeason(seasons.value, false); });
      if (SHOW.seasons) head.appendChild(seasons);
      const statusLine = el('div', 'nfx-eps-status');
      statusLine.style.display = 'none';
      head.appendChild(statusLine);
      const list = el('div', 'nfx-eps-list');
      panel.appendChild(head);
      panel.appendChild(list);
      root.appendChild(panel);
      root.addEventListener('click', function (e) { if (e.target === root) closePanel(); });
      root.className = POPOVER ? 'pop' : 'drawer';
      root.addEventListener('keydown', function (e) { e.stopPropagation(); });
      parts = { panel: panel, series: series, seasons: seasons, list: list, status: statusLine };
    }
    const host = overlayHost();
    if (root.parentNode !== host) host.appendChild(root);
    return root;
  }

  let statusTimer = null;
  function status(text) {
    if (!parts) return;
    parts.status.textContent = text || '';
    parts.status.style.display = text ? '' : 'none';
    clearTimeout(statusTimer);
    if (text) statusTimer = setTimeout(function () { status(''); }, 4000);
  }

  function message(text) {
    parts.list.textContent = '';
    parts.list.appendChild(el('div', 'nfx-eps-msg', text));
  }

  function row(item) {
    const ud = item.UserData || {};
    const r = el('div', 'nfx-eps-row');
    r.setAttribute('role', 'button');
    r.tabIndex = 0;
    if (item.Id === currentId) r.className += ' is-current';

    r.appendChild(el('div', 'nfx-eps-num', item.IndexNumber != null ? String(item.IndexNumber) : ''));

    const thumb = el('div', 'nfx-eps-thumb');
    thumb.appendChild(el('div', 'nfx-eps-ratio'));
    const src = thumbUrl(item);
    if (src) {
      const img = el('img');
      img.alt = '';
      img.src = src;
      img.onerror = function () { img.remove(); };
      thumb.appendChild(img);
    }
    if (SHOW.progress) {
      let pct = 0;
      if (item.RunTimeTicks && ud.PlaybackPositionTicks) {
        pct = Math.min(100, (ud.PlaybackPositionTicks / item.RunTimeTicks) * 100);
      }
      if (pct > 1 && !ud.Played) {
        const bar = el('span', 'nfx-eps-prog');
        const fill = el('i');
        fill.style.width = pct.toFixed(1) + '%';
        bar.appendChild(fill);
        thumb.appendChild(bar);
      } else if (ud.Played) {
        const check = el('span', 'nfx-eps-check');
        check.innerHTML = ICON_CHECK;
        thumb.appendChild(check);
      }
    }
    r.appendChild(thumb);

    const meta = el('div', 'nfx-eps-meta');
    const line = el('div', 'nfx-eps-line');
    line.appendChild(el('span', 'nfx-eps-name', item.Name || ''));
    if (SHOW.runtime && item.RunTimeTicks) {
      line.appendChild(el('span', 'nfx-eps-time', runtimeText(item.RunTimeTicks)));
    }
    meta.appendChild(line);
    if (SHOW.description && item.Overview) {
      meta.appendChild(el('div', 'nfx-eps-desc', stripTags(item.Overview)));
    }
    r.appendChild(meta);

    const mark = el('button', 'nfx-eps-mark' + (ud.Played ? ' is-played' : ''));
    mark.type = 'button';
    mark.innerHTML = ICON_MARK;
    mark.setAttribute('title', ud.Played ? TEXT.markUnwatched : TEXT.markWatched);
    mark.setAttribute('aria-label', mark.getAttribute('title'));
    mark.addEventListener('click', function (e) {
      e.stopPropagation();
      const wantPlayed = !(item.UserData && item.UserData.Played);
      const hadFocus = document.activeElement === mark;
      mark.disabled = true;
      setPlayed(item, wantPlayed).then(function () {
        item.UserData = item.UserData || {};
        item.UserData.Played = wantPlayed;
        item.UserData.PlaybackPositionTicks = 0;
        dbg('marked', item.Name, wantPlayed ? 'watched' : 'unwatched');
        const fresh = row(item);
        r.replaceWith(fresh);
        if (hadFocus) { const m = fresh.querySelector('.nfx-eps-mark'); if (m) m.focus(); }
      }).catch(function (err) {
        console.warn(LOG, 'could not change watched state', err);
        mark.disabled = false;
        if (hadFocus) mark.focus();
        status(TEXT.markFailed);
      });
    });
    r.appendChild(mark);

    function choose(e) {
      e.stopPropagation();
      if (item.Id === currentId) { closePanel(); return; }
      if (starting) return;
      starting = true;
      dbg('starting', item.Name);
      play(item).then(function () { closePanel(); }, function (err) {
        console.warn(LOG, 'play failed', err);
        status(TEXT.failed);
      }).then(function () { starting = false; });
    }
    r.addEventListener('click', choose);
    r.addEventListener('keydown', function (e) {
      if (e.target !== r) return;
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); choose(e); }
    });
    return r;
  }

  function renderList(items, keepScroll) {
    const top = parts.list.scrollTop;
    parts.list.textContent = '';
    if (!items.length) { message(TEXT.empty); return; }
    let currentRow = null;
    for (let i = 0; i < items.length; i++) {
      const r = row(items[i]);
      if (items[i].Id === currentId) currentRow = r;
      parts.list.appendChild(r);
    }
    if (keepScroll) {
      parts.list.scrollTop = top;
    } else if (currentRow) {
      parts.list.scrollTop = Math.max(0,
        currentRow.offsetTop - parts.list.clientHeight / 2 + currentRow.clientHeight / 2);
    }
  }

  function loadSeason(seasonId, quiet) {
    if (!current || !current.SeriesId || !seasonId) return;
    shownSeasonId = seasonId;
    if (parts.seasons.value !== seasonId) parts.seasons.value = seasonId;
    const cached = episodesCache[seasonId];
    if (cached) renderList(cached, false);
    else if (!quiet) message(TEXT.loading);
    getEpisodes(current.SeriesId, seasonId).then(function (items) {
      if (shownSeasonId === seasonId && open) renderList(items, !!cached);
    });
  }

  function openPanel() {
    if (!current || current.Type !== 'Episode') return;
    const r = ensurePanel();
    applyThemeFont(parts.panel);
    parts.panel.style.setProperty('--nfx-accent', accentColor());
    parts.series.textContent = current.SeriesName || '';
    positionPanel();
    open = true;
    void parts.panel.offsetWidth;
    r.classList.add('show');
    dbg('panel opened for', current.SeriesName);
    message(TEXT.loading);
    getSeasons(current.SeriesId).then(function (seasons) {
      if (!open) return;
      parts.seasons.textContent = '';
      for (let i = 0; i < seasons.length; i++) {
        const o = el('option', null, seasons[i].Name ||
          (TEXT.season + (seasons[i].IndexNumber != null ? seasons[i].IndexNumber : '')));
        o.value = seasons[i].Id;
        parts.seasons.appendChild(o);
      }
      parts.seasons.style.display = seasons.length > 1 ? '' : 'none';
      loadSeason(current.SeasonId || (seasons[0] && seasons[0].Id), false);
    });
  }

  function closePanel() {
    open = false;
    shownSeasonId = null;
    if (!root) return;
    root.classList.remove('show');
    if (root.contains(document.activeElement)) document.activeElement.blur();
  }

  function toggle() { if (open) closePanel(); else openPanel(); }

  ['wheel', 'touchstart', 'touchmove'].forEach(function (t) {
    window.addEventListener(t, function (e) {
      if (open && root && root.contains(e.target)) e.stopPropagation();
    }, { capture: true, passive: true });
  });

  document.addEventListener('keydown', function (e) {
    if (open && (e.key === 'Escape' || e.key === 'Esc')) {
      e.stopPropagation();
      closePanel();
    }
  }, true);

  ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (t) {
    document.addEventListener(t, function () { if (root) ensurePanel(); });
  });

  document.addEventListener('viewshow', function () { closePanel(); });
  window.addEventListener('resize', function () { if (open) positionPanel(); });

  setInterval(function () {
    if (playerGone()) {
      if (open || current) forget();
      return;
    }
    const id = base.state().id;
    if (id) onItem(id);
    injectButton();
  }, 500);

  base.on(function (st) { if (st.id) onItem(st.id); else forget(); });

  window.nfx.scripts.episodes = {
    check: function () {
      return {
        controls: document.querySelectorAll('.videoOsdBottom').length,
        button: !!ourButton(),
        buttonOnScreen: !!ourButton() && rendered(ourButton()),
        playing: currentId || '-',
        type: current && current.Type || '-',
        panelOpen: open,
        rows: root ? root.querySelectorAll('.nfx-eps-row').length : 0
      };
    }
  };

  console.log(LOG, 'loaded');
})(0);
