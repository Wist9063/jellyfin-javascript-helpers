// Next episode card. Needs JF_Base.js. Docs: PlayerHelpers/README.md
(function waitForBase(tries) {
  'use strict';
  const base = window.nfx && window.nfx.base;
  if (!base || !(base.version >= 2)) {
    if (tries === 50) console.error('[nfx-upnext] needs the current JF_Base.js, see README.md');
    setTimeout(function () { waitForBase(tries + 1); }, 200);
    return;
  }
  if (window.__nfxUpNextLoaded) return;
  window.__nfxUpNextLoaded = true;

  // ---- Settings ----
  const POS_RIGHT = '3vw';        // distance from the right edge (px, vw or vh)
  const POS_BOTTOM = '4vh';       // distance from the bottom edge (px, vw or vh)
  const CARD_WIDTH = '360px';     // never wider than 80% of the screen
  const GAP_PX = 12;              // space kept above anything the card moves up for
  // The card sits in the corner and moves up only while one of these is showing
  // underneath it: the player controls, and skip buttons (intro/credits skip).
  const LIFT_OVER = ['.videoOsdBottom', '.skip-button', '#skipIntro', '.skipIntro'];
  const TEXT = {
    nextEpisode: 'Next episode',          // small label above the title
    upNext: 'Up next',                    // same, when it isn't an episode
    countdown: 'in {s}s',                 // added after the label while counting down
    nextEpisodeButton: 'Next Episode',
    playNextButton: 'Play Next',
    creditsButton: 'Watch Credits'
  };
  const LOG = '[nfx-upnext]';
  const DEBUG = false;

  let card = null;
  let refs = null;
  let jfDialog = null;
  let startRemaining = null;
  let infoKey = '';
  let suppressed = false;
  let currentId = null;
  let announced = false;
  let loggedMissing = false;
  const nextCache = { forId: null, promise: null, next: null };

  const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<path fill="currentColor" d="M8 5v14l11-7z"/></svg>';

  const style = document.createElement('style');
  style.textContent = `
    #nfx-upnext {
      position: fixed; right: ${POS_RIGHT}; bottom: ${POS_BOTTOM};
      width: ${CARD_WIDTH}; max-width: 80vw;
      z-index: 99990; box-sizing: border-box;
      padding: .75em; border-radius: 8px;
      background: rgba(20,20,20,.9); box-shadow: 0 8px 30px rgba(0,0,0,.55);
      color: #fff; font-size: clamp(.85rem, 1vw, 1rem);
      opacity: 0; transform: translateX(16px); pointer-events: none; visibility: hidden;
      transition: opacity .35s ease, transform .35s ease, bottom .3s ease, visibility 0s linear .35s;
    }
    #nfx-upnext.show {
      opacity: 1; transform: none; pointer-events: auto; visibility: visible; transition-delay: 0s;
    }
    #nfx-upnext .nfx-un-thumb {
      position: relative; display: block; width: 100%; height: 0; padding: 56.25% 0 0;
      margin: 0 0 .75em; border: 0; border-radius: 6px; overflow: hidden;
      background: #2a2a2a; cursor: pointer;
    }
    #nfx-upnext .nfx-un-thumb img {
      position: absolute; top: 0; left: 0; width: 100%; height: 100%; object-fit: cover;
    }
    #nfx-upnext .nfx-un-play {
      position: absolute; top: 50%; left: 50%; width: 3em; height: 3em;
      margin: -1.5em 0 0 -1.5em; border-radius: 50%; box-sizing: border-box;
      background: rgba(0,0,0,.55); border: 2px solid rgba(255,255,255,.85); color: #fff;
      display: flex; align-items: center; justify-content: center;
      transition: transform .2s ease;
    }
    #nfx-upnext .nfx-un-play svg { width: 1.4em; height: 1.4em; margin-left: .12em; }
    #nfx-upnext .nfx-un-thumb:hover .nfx-un-play { transform: scale(1.08); }
    #nfx-upnext .nfx-un-label { color: #b3b3b3; font-size: .85em; margin-bottom: .25em; }
    #nfx-upnext .nfx-un-title { font-weight: 700; font-size: 1.05em; margin-bottom: .3em; }
    #nfx-upnext .nfx-un-overview {
      color: #d2d2d2; font-size: .85em; line-height: 1.4; margin-bottom: .8em;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    }
    #nfx-upnext .nfx-un-buttons { display: flex; gap: .6em; }
    #nfx-upnext button.nfx-un-btn {
      font: inherit; font-weight: 600; border: 0; border-radius: 4px;
      padding: .55em 1em; cursor: pointer; line-height: 1.2;
    }
    #nfx-upnext button.nfx-un-next {
      position: relative; overflow: hidden; flex: 1;
      background: rgba(255,255,255,.2); color: #fff;
    }
    #nfx-upnext .nfx-un-lbl, #nfx-upnext .nfx-un-fill {
      display: flex; align-items: center; justify-content: center; gap: .4em;
    }
    #nfx-upnext .nfx-un-fill {
      position: absolute; top: 0; right: 0; bottom: 0; left: 0;
      background: #fff; color: #111;
      clip-path: inset(0 100% 0 0); -webkit-clip-path: inset(0 100% 0 0);
    }
    #nfx-upnext .nfx-un-btn svg { width: 1.1em; height: 1.1em; flex: none; }
    #nfx-upnext button.nfx-un-credits {
      background: transparent; color: #fff; border: 1px solid rgba(255,255,255,.4);
    }
    #nfx-upnext button.nfx-un-credits:hover { border-color: #fff; }
    #nfx-upnext .nfx-un-focus { outline: 2px solid #fff; outline-offset: 2px; }
    .upNextDialog.nfx-un-masked {
      background: transparent !important; box-shadow: none !important;
      border-color: transparent !important; pointer-events: none !important;
      -webkit-backdrop-filter: none !important; backdrop-filter: none !important;
    }
    .upNextDialog.nfx-un-masked > * { opacity: 0 !important; }
    .nfx-un-bgless {
      background: transparent !important; box-shadow: none !important;
      -webkit-backdrop-filter: none !important; backdrop-filter: none !important;
    }
    @media (prefers-reduced-motion: reduce) {
      #nfx-upnext, #nfx-upnext .nfx-un-play { transition: none; transform: none; }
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

  function ensureCard() {
    if (!card) {
      card = el('div');
      card.id = 'nfx-upnext';
      card.addEventListener('click', function (e) { e.stopPropagation(); });
    }
    const host = overlayHost();
    if (card.parentNode !== host) host.appendChild(card);
    return card;
  }

  function applyThemeFont(o) {
    const ref = document.querySelector(
      '.videoOsdBottom, .osdTitle, .skinHeader, .mainAnimatedPage, .mainAnimatedPages'
    ) || document.body;
    const cs = getComputedStyle(ref);
    o.style.fontFamily = cs.fontFamily;
  }

  function useItem(id) {
    if (!id || id === currentId) return;
    currentId = id;
    prefetchNext(currentId);
  }

  function thumbUrl(it) {
    const api = window.ApiClient;
    if (it.ImageTags && it.ImageTags.Primary) {
      return api.getImageUrl(it.Id, { type: 'Primary', maxWidth: 640, tag: it.ImageTags.Primary });
    }
    if (it.ParentThumbItemId && it.ParentThumbImageTag) {
      return api.getImageUrl(it.ParentThumbItemId, { type: 'Thumb', maxWidth: 640, tag: it.ParentThumbImageTag });
    }
    if (it.ParentBackdropItemId && it.ParentBackdropImageTags && it.ParentBackdropImageTags[0]) {
      return api.getImageUrl(it.ParentBackdropItemId,
        { type: 'Backdrop', maxWidth: 640, tag: it.ParentBackdropImageTags[0] });
    }
    return null;
  }

  function prefetchNext(itemId) {
    const api = window.ApiClient;
    if (!api || !itemId) return Promise.resolve(null);
    if (nextCache.forId === itemId && nextCache.promise) return nextCache.promise;
    nextCache.forId = itemId;
    nextCache.next = null;
    const userId = api.getCurrentUserId();
    nextCache.promise = Promise.resolve()
      .then(function () { return base.itemPromise(itemId); })
      .then(function (cur) {
        if (!cur || cur.Type !== 'Episode' || !cur.SeriesId) return null;
        return base.apiGet('Shows/' + cur.SeriesId + '/Episodes',
          { userId: userId, startItemId: itemId, limit: 3, fields: 'Overview' }).then(function (res) {
          const items = (res && res.Items) || [];
          let i = -1;
          for (let k = 0; k < items.length; k++) if (items[k].Id === itemId) { i = k; break; }
          const next = i >= 0 ? items[i + 1] || null : null;
          dbg('next episode is', next && next.Name || 'unknown');
          const t = next && thumbUrl(next);
          if (t) { const img = new Image(); img.src = t; }
          return next;
        });
      })
      .then(function (next) {
        if (nextCache.forId === itemId) nextCache.next = next;
        return next;
      })
      .catch(function (e) {
        console.warn(LOG, 'could not look up the next episode', e);
        if (nextCache.forId === itemId) { nextCache.forId = null; nextCache.promise = null; }
        return null;
      });
    return nextCache.promise;
  }

  function findDialog() {
    const list = document.querySelectorAll('.upNextDialog');
    let fallback = null;
    for (let i = 0; i < list.length; i++) {
      if (!document.contains(list[i])) continue;
      if (jfVisible(list[i])) return list[i];
      if (!list[i].closest('.hide')) fallback = list[i];
    }
    return fallback || list[list.length - 1] || null;
  }

  function visibleControl(sel) {
    const all = document.querySelectorAll(sel);
    let fallback = null;
    for (let i = 0; i < all.length; i++) {
      if (all[i].closest('.hide')) continue;
      if (all[i].getClientRects().length) return all[i];
      fallback = all[i];
    }
    return fallback;
  }

  function jfVisible(d) {
    if (!d || d.classList.contains('hide') || d.classList.contains('upNextDialog-hidden') ||
        d.closest('.hide')) return false;
    const cs = getComputedStyle(d);
    const op = parseFloat(cs.opacity);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && (isNaN(op) || op > 0.05);
  }

  function infoFromDialog(d) {
    const t = d.querySelector('.upNextDialog-title');
    const ov = d.querySelector('.upNextDialog-overview');
    const head = d.querySelector('.upNextDialog-nextVideoText');
    let img = null;
    const withBg = d.querySelectorAll('[style*="background-image"]');
    for (let i = 0; i < withBg.length && !img; i++) {
      const m = /url\((['"]?)(.*?)\1\)/.exec(withBg[i].style.backgroundImage || '');
      if (m) img = m[2];
    }
    if (!img) { const im = d.querySelector('img'); if (im) img = im.src; }
    return {
      title: t ? t.textContent.trim() : '',
      overview: ov ? stripTags(ov.textContent) : '',
      img: img,
      episode: !!head && /episode/i.test(head.textContent)
    };
  }

  function episodeTitle(n) {
    const s = n.ParentIndexNumber, e = n.IndexNumber;
    const code = (s != null && e != null) ? 'S' + s + ':E' + e : '';
    const name = n.Name ? '\u201C' + n.Name + '\u201D' : '';
    return [code, name].filter(Boolean).join(' ');
  }

  function nextInfo(d) {
    const fb = infoFromDialog(d);
    const n = nextCache.forId === currentId ? nextCache.next : null;
    if (n && (!fb.title || fb.title.indexOf(n.Name) !== -1)) {
      return {
        key: 'api:' + n.Id, episode: true, title: episodeTitle(n),
        overview: stripTags(n.Overview) || fb.overview, img: thumbUrl(n) || fb.img
      };
    }
    return { key: 'jf:' + fb.title + '|' + fb.img, episode: fb.episode,
      title: fb.title, overview: fb.overview, img: fb.img };
  }

  function secondsLeft(d) {
    const v = document.querySelector('video.htmlvideoplayer');
    if (v && isFinite(v.duration) && v.duration > 0) return Math.max(0, v.duration - v.currentTime);
    const t = d && d.querySelector('.upNextDialog-nextVideoText, .upNextDialog-countdownText');
    const m = t && /(\d+)/.exec(t.textContent);
    return m ? parseInt(m[1], 10) : null;
  }

  function toPx(v) {
    const m = /^\s*([\d.]+)\s*(px|vh|vw)?\s*$/i.exec(v || '');
    if (!m) return 0;
    const n = parseFloat(m[1]);
    const u = (m[2] || 'px').toLowerCase();
    return u === 'vh' ? n * window.innerHeight / 100 : u === 'vw' ? n * window.innerWidth / 100 : n;
  }

  function isShowing(o) {
    if (!document.contains(o) || o.closest('.hide') ||
        o.classList.contains('videoOsdBottom-hidden')) return false;
    for (let n = o, depth = 0; n && n !== document.body && depth < 4; n = n.parentElement, depth++) {
      const cs = getComputedStyle(n);
      const op = parseFloat(cs.opacity);
      if (cs.display === 'none' || cs.visibility === 'hidden' || (!isNaN(op) && op < 0.1)) return false;
    }
    return true;
  }

  function placeCard() {
    if (!card) return;
    const box = card.getBoundingClientRect();
    let lift = 0;
    for (let i = 0; i < LIFT_OVER.length; i++) {
      const list = document.querySelectorAll(LIFT_OVER[i]);
      for (let k = 0; k < list.length; k++) {
        const o = list[k];
        if (card.contains(o) || !isShowing(o)) continue;
        const r = o.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (r.right <= box.left || r.left >= box.right) continue;
        lift = Math.max(lift, window.innerHeight - r.top);
      }
    }
    const bottom = lift > 0 ? Math.max(toPx(POS_BOTTOM), lift + GAP_PX) : 0;
    const want = bottom ? Math.round(bottom) + 'px' : '';
    if (card.style.bottom !== want) card.style.bottom = want;
  }

  function iconLabel(cls, text) {
    const s = el('span', cls);
    s.innerHTML = ICON_PLAY;
    s.appendChild(document.createTextNode(text));
    return s;
  }

  function render(info) {
    const c = ensureCard();
    applyThemeFont(c);
    c.textContent = '';
    infoKey = info.key;
    const btnText = info.episode ? TEXT.nextEpisodeButton : TEXT.playNextButton;

    const thumb = el('button', 'nfx-un-thumb');
    thumb.type = 'button';
    thumb.setAttribute('aria-label', btnText);
    if (info.img) {
      const img = el('img');
      img.alt = '';
      img.src = info.img;
      img.onerror = function () { img.remove(); };
      thumb.appendChild(img);
    }
    const play = el('span', 'nfx-un-play');
    play.innerHTML = ICON_PLAY;
    thumb.appendChild(play);
    thumb.addEventListener('click', startNext);
    c.appendChild(thumb);

    const label = el('div', 'nfx-un-label');
    c.appendChild(label);
    if (info.title) c.appendChild(el('div', 'nfx-un-title', info.title));
    if (info.overview) c.appendChild(el('div', 'nfx-un-overview', info.overview));

    const buttons = el('div', 'nfx-un-buttons');
    const next = el('button', 'nfx-un-btn nfx-un-next');
    next.type = 'button';
    next.appendChild(iconLabel('nfx-un-lbl', btnText));
    const fill = iconLabel('nfx-un-fill', btnText);
    fill.setAttribute('aria-hidden', 'true');
    next.appendChild(fill);
    next.addEventListener('click', startNext);
    const credits = el('button', 'nfx-un-btn nfx-un-credits', TEXT.creditsButton);
    credits.type = 'button';
    credits.addEventListener('click', watchCredits);
    buttons.appendChild(next);
    buttons.appendChild(credits);
    c.appendChild(buttons);

    refs = { label: label, fill: fill, next: next, credits: credits, episode: info.episode };
    tick();
  }

  function tick() {
    if (!refs || !jfDialog) return;
    placeCard();
    const base = refs.episode ? TEXT.nextEpisode : TEXT.upNext;
    const left = secondsLeft(jfDialog);
    if (left != null) {
      if (startRemaining == null || left > startRemaining) startRemaining = left;
      const pct = startRemaining > 0 ? Math.min(100, Math.max(0, (1 - left / startRemaining) * 100)) : 100;
      const clip = 'inset(0 ' + (100 - pct).toFixed(2) + '% 0 0)';
      refs.fill.style.clipPath = clip;
      refs.fill.style.webkitClipPath = clip;
      refs.label.textContent = base + ' ' + TEXT.countdown.replace('{s}', String(Math.ceil(left)));
    } else {
      refs.label.textContent = base;
    }
    const a = document.activeElement;
    const has = function (cls) { return !!a && !!a.classList && a.classList.contains(cls); };
    refs.next.classList.toggle('nfx-un-focus', has('btnStartNow'));
    refs.credits.classList.toggle('nfx-un-focus', has('btnHide'));
  }

  function showCard(d) {
    jfDialog = d;
    startRemaining = null;
    d.classList.add('nfx-un-masked');
    const cont = d.parentElement && d.parentElement.closest('.upNextContainer');
    if (cont) cont.classList.add('nfx-un-bgless');
    render(nextInfo(d));
    void card.offsetWidth;
    card.classList.add('show');
    if (!announced) { console.log(LOG, 'restyling the up next popup'); announced = true; }
    dbg('card shown, masked popup classes:', d.className);
  }

  function hideCard() {
    if (jfDialog) {
      jfDialog.classList.remove('nfx-un-masked');
      const cont = jfDialog.parentElement && jfDialog.parentElement.closest('.upNextContainer');
      if (cont) cont.classList.remove('nfx-un-bgless');
    }
    jfDialog = null;
    refs = null;
    startRemaining = null;
    infoKey = '';
    if (!card) return;
    card.classList.remove('show');
    card.style.bottom = '';
    if (card.contains(document.activeElement)) document.activeElement.blur();
  }

  function startNext(e) {
    if (e) e.stopPropagation();
    if (!jfDialog) return;
    const b = jfDialog.querySelector('.btnStartNow') || visibleControl('.btnNextTrack');
    hideCard();
    if (b) b.click();
  }

  function watchCredits(e) {
    if (e) e.stopPropagation();
    const b = jfDialog && jfDialog.querySelector('.btnHide');
    suppressed = true;
    hideCard();
    if (b) b.click();
  }

  setInterval(function () {
    const v = document.querySelector('video.htmlvideoplayer');
    if (v) useItem(base.state().id);
    const d = v ? findDialog() : null;
    if (v && !d && !loggedMissing) { dbg('no .upNextDialog in the page yet'); loggedMissing = true; }
    if (d && loggedMissing) { dbg('found Jellyfin popup, classes:', d.className); loggedMissing = false; }
    const visible = !!d && jfVisible(d);
    if (!visible) {
      suppressed = false;
      if (jfDialog) hideCard();
      return;
    }
    if (suppressed) return;
    if (jfDialog !== d) { showCard(d); return; }
    const info = nextInfo(d);
    if (info.key !== infoKey) render(info);
    else tick();
  }, 250);

  ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (t) {
    document.addEventListener(t, function () { if (card) ensureCard(); });
  });

  base.on(function (st) { useItem(st.id); });

  window.nfx.scripts.upnext = {
    check: function () {
      const d = findDialog();
      return {
        player: !!document.querySelector('video.htmlvideoplayer'),
        popups: document.querySelectorAll('.upNextDialog').length,
        popupFound: !!d,
        popupVisible: !!d && jfVisible(d),
        popupClasses: d ? d.className : '-',
        cardShown: !!card && card.classList.contains('show'),
        playing: currentId || '-',
        nextKnown: !!(nextCache.next && nextCache.next.Name)
      };
    }
  };

  console.log(LOG, 'loaded');
})(0);
