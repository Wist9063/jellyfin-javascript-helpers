// Recently added bell. Docs: UIHelper/README.md
(function () {
  'use strict';
  if (window.__nfxBellLoaded) return;
  window.__nfxBellLoaded = true;

  // ---- Settings ----
  const DEFAULTS = {
    TYPES: ['Movie', 'Episode'],   // add 'MusicAlbum' or 'Audio' to include music
    FETCH_LIMIT: 200,              // newest items to look at (a bigger import hides older items)
    SHOW_LIMIT: 15,                // rows in the list (after grouping episodes); unseen ones always show
    REFRESH_MIN: 10,               // check for new things every N minutes; 0 = only when opened or reloaded
    FIRST_RUN_DAYS: 2,             // on first use, count the last N days as new
    TEXT: {
      title: 'Recently added',
      markSeen: 'Mark all seen',
      empty: 'Nothing new yet.',
      failed: 'Could not load recent additions.',
      newEpisode: ' new episode',
      newEpisodes: ' new episodes',
      episodes: ' episodes',        // when you have seen them all
      bell: 'Recently added'
    }
  };
  const LOG = '[nfx-bell]';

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
    TYPES, FETCH_LIMIT, SHOW_LIMIT, REFRESH_MIN, FIRST_RUN_DAYS, TEXT
  } = reg.settings('bell', LOG, DEFAULTS);

  let rows = [];
  let lastFetch = 0;
  let loading = null;
  let open = false;
  let panel = null;
  let userId = null;
  let failed = false;

  const BELL_PATH = 'M12 22c1.1 0 2-.9 2-2h-4c0 1.1.89 2 2 2m6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4' +
    'c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1z';
  function bellSvg(svgClass) {
    return '<svg class="' + svgClass + '" focusable="false" aria-hidden="true" viewBox="0 0 24 24">' +
      '<path fill="currentColor" d="' + BELL_PATH + '"></path></svg>';
  }
  function ownClasses(elm) {
    return ((elm && elm.getAttribute('class')) || '').split(/\s+/)
      .filter(function (c) { return /^(Mui|css-)[\w-]*$/.test(c); });
  }

  const style = document.createElement('style');
  style.textContent = `
    .btnNfxBell { position: relative; }
    .btnNfxBell svg:not([class*="Mui"]) { width: 1.5em; height: 1.5em; vertical-align: middle; }
    .nfx-bell-fallback {
      display: inline-flex; align-items: center; justify-content: center;
      width: 48px; height: 48px; padding: 0; margin: 0 4px 0 0;
      border: 0; border-radius: 50%; background: transparent; color: inherit;
      cursor: pointer; flex: none;
    }
    .nfx-bell-fallback:hover { background: rgba(255, 255, 255, 0.08); }
    .nfx-bell-fallback svg { width: 1.5rem; height: 1.5rem; }
    .btnNfxBell::before, .btnNfxBell::after { content: none !important; }
    .btnNfxBell > svg { visibility: visible !important; opacity: 1 !important; }
    .btnNfxBell .nfx-bell-badge {
      position: absolute; top: 9px; right: 8px;
      min-width: 15px; height: 15px; padding: 0 4px; box-sizing: border-box;
      border-radius: 8px; background: #e53935; color: #fff;
      box-shadow: 0 0 0 2px var(--jf-palette-AppBar-defaultBg, #202020);
      font-family: inherit; font-size: 10px; font-weight: 700; line-height: 15px;
      letter-spacing: 0; text-align: center; pointer-events: none;
    }
    .btnNfxBell .nfx-bell-badge.hide { display: none; }
    #nfx-bell-panel {
      position: fixed; z-index: 99996; width: 23rem; max-width: calc(100vw - 1.5rem);
      max-height: min(70vh, 34rem); display: flex; flex-direction: column;
      background: var(--jf-palette-background-paper, #202020);
      color: var(--jf-palette-text-primary, #fff);
      border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 0.5em;
      box-shadow: 0 12px 40px rgba(0, 0, 0, 0.55); overflow: hidden;
      opacity: 0; transform: translateY(-6px); pointer-events: none; visibility: hidden;
      transition: opacity 0.15s ease, transform 0.15s ease, visibility 0s linear 0.15s;
    }
    #nfx-bell-panel.show {
      opacity: 1; transform: none; pointer-events: auto; visibility: visible; transition-delay: 0s;
    }
    #nfx-bell-panel .nfx-bell-head {
      display: flex; align-items: center; justify-content: space-between; gap: 1em;
      padding: 0.8em 1em; border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    }
    #nfx-bell-panel .nfx-bell-title { font-weight: 600; font-size: 1.05em; }
    #nfx-bell-panel .nfx-bell-mark {
      background: none; border: 0; padding: 0.2em 0.4em; border-radius: 0.3em; cursor: pointer;
      font: inherit; font-size: 0.85em; color: var(--jf-palette-primary-main, #00a4dc);
    }
    #nfx-bell-panel .nfx-bell-mark:hover { background: rgba(255, 255, 255, 0.06); }
    #nfx-bell-panel .nfx-bell-list { overflow-y: auto; overscroll-behavior: contain; padding: 0.3em 0; }
    #nfx-bell-panel .nfx-bell-row {
      display: flex; align-items: center; gap: 0.8em; width: 100%; box-sizing: border-box;
      padding: 0.5em 1em; background: none; border: 0; cursor: pointer; text-align: left;
      font: inherit; color: inherit;
    }
    #nfx-bell-panel .nfx-bell-row:hover,
    #nfx-bell-panel .nfx-bell-row:focus-visible {
      background: rgba(255, 255, 255, 0.06); outline: none;
    }
    #nfx-bell-panel .nfx-bell-thumb {
      flex: none; width: 2.6em; height: 3.9em; border-radius: 0.25em; overflow: hidden;
      background: rgba(255, 255, 255, 0.06);
    }
    #nfx-bell-panel .nfx-bell-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
    #nfx-bell-panel .nfx-bell-meta { flex: 1; min-width: 0; }
    #nfx-bell-panel .nfx-bell-name {
      font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    #nfx-bell-panel .nfx-bell-sub {
      margin-top: 0.15em; font-size: 0.85em; opacity: 0.7;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    #nfx-bell-panel .nfx-bell-dot {
      flex: none; width: 0.5em; height: 0.5em; border-radius: 50%;
      background: var(--jf-palette-primary-main, #00a4dc);
    }
    #nfx-bell-panel .nfx-bell-msg { padding: 1.2em 1em; opacity: 0.7; }
    @media (prefers-reduced-motion: reduce) { #nfx-bell-panel { transition: none; } }
  `;
  document.head.appendChild(style);

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function api() { return window.ApiClient; }

  function currentUser() {
    const a = api();
    try { return a && a.getCurrentUserId ? a.getCurrentUserId() : null; } catch (e) { return null; }
  }

  function seenKey() { return 'nfx-bell-seen-' + userId; }

  function lastSeen() {
    let v = null;
    try { v = localStorage.getItem(seenKey()); } catch (e) { /* private mode */ }
    if (v) return +v;
    const first = Date.now() - FIRST_RUN_DAYS * 864e5;
    try { localStorage.setItem(seenKey(), String(first)); } catch (e) { /* ignore */ }
    return first;
  }

  function markSeen() {
    if (!rows.length) return;
    const seen = Math.max(lastSeen(), Math.min(Date.now(), rows[0].added));
    try { localStorage.setItem(seenKey(), String(seen)); } catch (e) { /* ignore */ }
    updateBadge();
    if (open) render();
  }

  function timeAgo(ms) {
    const s = Math.max(0, (Date.now() - ms) / 1000);
    if (s < 60) return 'just now';
    const m = Math.floor(s / 60);
    if (m < 60) return m + 'm ago';
    const h = Math.floor(m / 60);
    if (h < 24) return h + 'h ago';
    const d = Math.floor(h / 24);
    if (d < 7) return d + 'd ago';
    return new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  function imageUrl(id, tag) {
    if (!id || !tag) return null;
    return api().getImageUrl(id, { type: 'Primary', maxHeight: 180, tag: tag });
  }

  function addedAt(it) {
    const t = Date.parse(it.DateCreated) || 0;
    return t > Date.now() + 864e5 ? 0 : t;
  }

  function group(items) {
    const byShow = {};
    const out = [];
    items.forEach(function (it) {
      const added = addedAt(it);
      if (it.Type === 'Episode' && it.SeriesId) {
        let g = byShow[it.SeriesId];
        if (!g) {
          g = byShow[it.SeriesId] = {
            kind: 'show', id: it.SeriesId, name: it.SeriesName || it.Name,
            img: imageUrl(it.SeriesId, it.SeriesPrimaryImageTag) ||
              imageUrl(it.Id, it.ImageTags && it.ImageTags.Primary),
            added: added, episodes: []
          };
          out.push(g);
        }
        g.episodes.push(it);
        if (added > g.added) g.added = added;
      } else {
        out.push({
          kind: 'item', id: it.Id, name: it.Name, year: it.ProductionYear, type: it.Type,
          img: imageUrl(it.Id, it.ImageTags && it.ImageTags.Primary), added: added
        });
      }
    });
    out.sort(function (a, b) { return b.added - a.added; });
    const seen = lastSeen();
    return out.filter(function (r, i) { return i < SHOW_LIMIT || r.added > seen; });
  }

  function fetchRecent(force) {
    const a = api();
    if (!a || !userId) return Promise.resolve(rows);
    if (!force && Date.now() - lastFetch < 60e3) return Promise.resolve(rows);
    if (loading) return loading;
    const uid = userId;
    const mine = loading = Promise.resolve()
      .then(function () {
        return a.getItems(userId, {
          SortBy: 'DateCreated', SortOrder: 'Descending', Recursive: true,
          IncludeItemTypes: TYPES.join(','), Limit: FETCH_LIMIT, ExcludeLocationTypes: 'Virtual',
          Fields: 'DateCreated', EnableTotalRecordCount: false,
          ImageTypeLimit: 1, EnableImageTypes: 'Primary'
        });
      })
      .then(function (res) {
        if (uid !== userId) return rows;
        rows = group((res && res.Items) || []);
        lastFetch = Date.now();
        failed = false;
        dbg('loaded', rows.length, 'rows');
        return rows;
      })
      .catch(function (e) {
        if (uid !== userId) return rows;
        console.warn(LOG, 'could not load recent additions', e);
        failed = true;
        return rows;
      })
      .then(function (r) {
        if (loading === mine) { loading = null; updateBadge(); if (open) render(); }
        return r;
      });
    return loading;
  }

  function newEpisodes(r, seen) {
    return r.episodes.filter(function (e) { return addedAt(e) > seen; }).length;
  }

  function newCount() {
    const seen = lastSeen();
    let n = 0;
    rows.forEach(function (r) {
      if (r.kind === 'show') n += newEpisodes(r, seen);
      else if (r.added > seen) n++;
    });
    return n;
  }

  function bell() { return document.querySelector('.btnNfxBell'); }

  function findHeader() {
    const modern = document.querySelector('button[aria-controls="app-user-menu"]');
    if (modern && modern.parentElement && modern.getClientRects().length) {
      const bar = modern.closest('.MuiToolbar-root');
      const search = bar && bar.querySelector('a.MuiIconButton-root[href*="search"]');
      const lookAlike = search || (bar && bar.querySelector(
        'a.MuiIconButton-root:not([aria-controls]), button.MuiIconButton-root:not([aria-controls])'));
      if (search && search.parentElement && search.parentElement !== bar) {
        return { kind: 'modern', container: search.parentElement, before: null, lookAlike: lookAlike };
      }
      return { kind: 'modern', container: modern.parentElement.parentNode, before: modern.parentElement,
        lookAlike: lookAlike };
    }
    const legacy = document.querySelector('.skinHeader .headerUserButton');
    if (legacy && !legacy.classList.contains('hide')) {
      return { kind: 'legacy', container: legacy.parentNode, before: legacy, lookAlike: null };
    }
    return null;
  }

  function updateBadge() {
    const b = bell();
    if (!b) return;
    const badge = b.querySelector('.nfx-bell-badge');
    const n = newCount();
    badge.textContent = n > 9 ? '9+' : String(n);
    badge.classList.toggle('hide', n === 0);
    b.setAttribute('aria-label', TEXT.bell + (n ? ' (' + n + ' new)' : ''));
  }

  function injectBell() {
    const spot = findHeader();
    const signedIn = !!spot && !!currentUser();
    const existing = bell();
    if (!signedIn) {
      if (existing) existing.remove();
      if (open) closePanel();
      return;
    }
    const uid = currentUser();
    if (uid !== userId) {
      userId = uid;
      rows = [];
      lastFetch = 0;
      loading = null;
      failed = false;
      fetchRecent(true);
    }
    if (existing && existing.parentNode === spot.container &&
        (!spot.before || existing.nextElementSibling === spot.before)) return;
    if (existing) {
      Array.prototype.slice.call(existing.children).forEach(function (c) {
        if (c.tagName.toLowerCase() !== 'svg' && !c.classList.contains('nfx-bell-badge')) {
          existing.parentNode.insertBefore(c, existing);
        }
      });
      existing.remove();
    }
    const b = document.createElement('button');
    b.type = 'button';
    if (spot.kind === 'legacy') {
      b.setAttribute('is', 'paper-icon-button-light');
      b.className = 'headerButton headerButtonRight paper-icon-button-light btnNfxBell';
    } else {
      const own = ownClasses(spot.lookAlike);
      b.className = own.concat(own.length ? ['btnNfxBell'] : ['nfx-bell-fallback', 'btnNfxBell']).join(' ');
    }
    const refSvg = spot.kind === 'modern' && spot.lookAlike && spot.lookAlike.querySelector('svg');
    b.title = TEXT.bell;
    b.innerHTML = bellSvg(ownClasses(refSvg).join(' '));
    b.appendChild(el('span', 'nfx-bell-badge hide', '0'));
    b.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (open) closePanel(); else openPanel();
    });
    spot.container.insertBefore(b, spot.before);
    dbg('bell added to the ' + spot.kind + ' header');
    updateBadge();
  }

  function ensurePanel() {
    if (panel) return panel;
    panel = el('div');
    panel.id = 'nfx-bell-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', TEXT.title);
    const head = el('div', 'nfx-bell-head');
    head.appendChild(el('div', 'nfx-bell-title', TEXT.title));
    const mark = el('button', 'nfx-bell-mark', TEXT.markSeen);
    mark.type = 'button';
    mark.addEventListener('click', function (e) { e.stopPropagation(); markSeen(); });
    head.appendChild(mark);
    panel.appendChild(head);
    panel.appendChild(el('div', 'nfx-bell-list'));
    panel.addEventListener('click', function (e) { e.stopPropagation(); });
    panel.addEventListener('wheel', function (e) { e.stopPropagation(); }, { passive: true });
    document.body.appendChild(panel);
    return panel;
  }

  function position() {
    const b = bell();
    if (!panel || !b) return;
    const r = b.getBoundingClientRect();
    panel.style.top = Math.round(r.bottom + 6) + 'px';
    panel.style.right = Math.max(12, Math.round(window.innerWidth - r.right - 4)) + 'px';
  }

  function openItem(r) {
    const a = api();
    const sid = a && a.serverId ? a.serverId() : '';
    closePanel();
    window.location.hash = '#/details?id=' + encodeURIComponent(r.id) +
      (sid ? '&serverId=' + encodeURIComponent(sid) : '');
  }

  function render() {
    const list = ensurePanel().querySelector('.nfx-bell-list');
    list.textContent = '';
    if (!rows.length) {
      list.appendChild(el('div', 'nfx-bell-msg', failed ? TEXT.failed : (loading ? '...' : TEXT.empty)));
      return;
    }
    const seen = lastSeen();
    rows.forEach(function (r) {
      const row = el('button', 'nfx-bell-row');
      row.type = 'button';
      const thumb = el('div', 'nfx-bell-thumb');
      if (r.img) {
        const img = el('img');
        img.alt = '';
        img.loading = 'lazy';
        img.src = r.img;
        img.onerror = function () { img.remove(); };
        thumb.appendChild(img);
      }
      row.appendChild(thumb);
      const meta = el('div', 'nfx-bell-meta');
      meta.appendChild(el('div', 'nfx-bell-name', r.name || ''));
      let sub;
      if (r.kind === 'show') {
        if (r.episodes.length === 1) {
          const e = r.episodes[0];
          const hasCode = e.ParentIndexNumber != null && e.IndexNumber != null;
          const code = hasCode ? 'S' + e.ParentIndexNumber + ':E' + e.IndexNumber + ' ' : '';
          sub = code + (e.Name || '');
        } else {
          const n = newEpisodes(r, seen);
          sub = n ? n + (n === 1 ? TEXT.newEpisode : TEXT.newEpisodes) : r.episodes.length + TEXT.episodes;
        }
      } else {
        sub = [r.year ? String(r.year) : '', r.type === 'Movie' ? '' : r.type].filter(Boolean).join(' ');
      }
      meta.appendChild(el('div', 'nfx-bell-sub', [sub, r.added ? timeAgo(r.added) : ''].filter(Boolean).join(' \u00B7 ')));
      row.appendChild(meta);
      if (r.added > seen) row.appendChild(el('span', 'nfx-bell-dot'));
      row.addEventListener('click', function (e) { e.stopPropagation(); openItem(r); });
      list.appendChild(row);
    });
  }

  function openPanel() {
    ensurePanel();
    open = true;
    render();
    position();
    void panel.offsetWidth;
    panel.classList.add('show');
    fetchRecent(false);
  }

  function closePanel() {
    if (!open) return;
    open = false;
    panel.classList.remove('show');
    if (panel.contains(document.activeElement)) document.activeElement.blur();
    markSeen();
  }

  document.addEventListener('click', function () { if (open) closePanel(); });
  document.addEventListener('keydown', function (e) {
    if (open && (e.key === 'Escape' || e.key === 'Esc')) closePanel();
  }, true);
  window.addEventListener('resize', function () { if (open) position(); });
  document.addEventListener('viewshow', function () { if (open) closePanel(); });

  setInterval(injectBell, 1000);
  if (REFRESH_MIN > 0) {
    const every = Math.min(REFRESH_MIN, 1440) * 60e3;
    const refresh = function () { if (userId && !open && !document.hidden) fetchRecent(true); };
    setInterval(refresh, every);
    document.addEventListener('visibilitychange', function () { if (Date.now() - lastFetch >= every) refresh(); });
  }
  injectBell();

  reg.scripts.bell = {
    check: function () {
      return {
        header: (findHeader() || { kind: 'not found' }).kind,
        bell: !!bell(),
        signedIn: !!currentUser(),
        rows: rows.length,
        newCount: userId ? newCount() : 0,
        lastLoad: lastFetch ? timeAgo(lastFetch) : 'never',
        failed: failed
      };
    }
  };

  console.log(LOG, 'loaded');
})();