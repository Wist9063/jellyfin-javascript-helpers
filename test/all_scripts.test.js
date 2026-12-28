// The rules every script must follow. New scripts are picked up by folder.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const load = require('./load');

const ROOT = path.join(__dirname, '..');
const BASE = 'JF_Base.js';
const BUNDLE = 'dist/jellyfin-helpers.min.js';  // made by npm run build
const dirs = fs.readdirSync(ROOT, { withFileTypes: true })
  .filter(d => d.isDirectory() && !/^(\.|node_modules$|test$|dist$)/.test(d.name)).map(d => d.name);
const SCRIPTS = ['.', ...dirs].flatMap(d =>
  fs.readdirSync(path.join(ROOT, d)).filter(f => f.endsWith('.js')).map(f => path.join(d, f)));
const OTHERS = SCRIPTS.filter(f => f !== BASE);
const NEEDS_BASE = OTHERS.filter(f => fs.readFileSync(path.join(ROOT, f), 'utf8').includes('window.nfx.base'));

function checkAll(window, count) {
  const out = window.nfx.check();
  assert.equal(Object.keys(out).length, count);
  for (const [name, seen] of Object.entries(out)) assert.ok(!seen.error, name + ': ' + seen.error);
  return out;
}

test('all scripts are found', () => assert.ok(SCRIPTS.includes(BASE) && OTHERS.length >= 8 && NEEDS_BASE.length >= 5));

for (const file of [...SCRIPTS, BUNDLE]) {
  test(file + ' is pure ASCII', () => {
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, file), 'utf8'), /[^\x00-\x7F]/);
  });

  if (file === BUNDLE || NEEDS_BASE.includes(file)) continue;

  test(file + ' works alone, without ApiClient, and only loads once', async t => {
    const page = load(t, file);
    await page.advance(5000);
    checkAll(page.window, 1);
    const [name, entry] = Object.entries(page.window.nfx.scripts)[0];
    page.run(file);
    assert.equal(page.window.nfx.scripts[name], entry);
  });
}

for (const file of NEEDS_BASE) {
  for (const old of [false, true]) {
    test(file + ' waits for the base and says so' + (old ? ', also when the base is outdated' : ''), async t => {
      const errors = [];
      const page = load(t, [file, file], undefined, '', window => {
        window.console.error = m => errors.push(m);
        if (old) window.nfx = { scripts: {}, base: { version: 4 } };
      });
      await page.advance(20e3);
      assert.equal(errors.length, 2);             // one per pasted copy, not one per try
      assert.match(errors[0], /JF_Base\.js/);
      assert.deepEqual(Object.keys((page.window.nfx || { scripts: {} }).scripts), []);
      delete page.window.nfx;
      page.run(BASE);
      await page.advance(1000);
      checkAll(page.window, 2);
      const entry = () => Object.entries(page.window.nfx.scripts).find(([n]) => n !== 'base')[1];
      const first = entry();
      page.run(file);
      assert.equal(entry(), first);
    });
  }
}

for (const [label, order] of [['with the base first', [BASE, ...OTHERS]], ['with the base last', [...OTHERS, BASE]], ['as the minified bundle', [BUNDLE]]]) {
  test('all scripts work together ' + label, async t => {
    const sent = [];
    const page = load(t, order, {
      getCurrentUserId: () => 'u', deviceId: () => 'd', getUrl: p => p, getImageUrl: () => 'x',
      getItem: async (u, Id) => ({ Id, Name: Id, Type: 'Movie' }),
      getItems: async () => ({ Items: [] }), getJSON: async () => ({ Items: [] }), getSessions: async () => [],
      reportPlaybackStart(info) { sent.push(info); }
    }, '<video class="htmlvideoplayer"></video>');
    await page.advance(1000);
    page.window.ApiClient.reportPlaybackStart({ ItemId: 'm' });
    await page.advance(5000);
    const out = checkAll(page.window, SCRIPTS.length);
    assert.equal(sent.length, 1);                 // wrapped several times, still sent once
    assert.equal(out.base.playing, 'm');
    assert.equal(out.upnext.playing, 'm');
  });
}

test('a hidden player left behind is ignored', async t => {
  const page = load(t, [BASE, 'PlayerDiag/BufferStat.js', 'PlayerDiag/NetStat.js', 'PlayerHelpers/Episode_Panel.js', 'PlayerHelpers/Upnext_Card.js'], {
    getCurrentUserId: () => 'u', getUrl: p => p, getImageUrl: () => 'x', getJSON: async () => ({ Items: [] }),
    getItem: async (u, Id) => ({ Id, Name: Id, Type: 'Episode', SeriesId: 's', SeasonId: 'n' }),
    reportPlaybackStart() {}
  }, '<div class="videoPlayerContainer hide"><video class="htmlvideoplayer"></video></div>' +
    '<div class="videoPlayerContainer"><video class="htmlvideoplayer"></video></div>' +
    '<div class="videoOsdBottom"><button class="btnSubtitles"></button></div>' +
    '<div class="playerStats"><div class="playerStats-stats"></div></div>' +
    '<div class="upNextDialog"><div class="upNextDialog-title">Two</div></div>', window => {
    const [old, live] = window.document.querySelectorAll('video');
    const set = (v, o) => Object.entries(o).forEach(([k, value]) => Object.defineProperty(v, k, { value, writable: true }));
    set(old, { currentTime: 0, duration: 999, currentSrc: '', buffered: { length: 1, start: () => 0, end: () => 0 } });
    set(live, { currentTime: 0, duration: 100, currentSrc: 'http://localhost/v.mkv', buffered: { length: 1, start: () => 0, end: () => 50 } });
    Object.defineProperty(window.performance, 'now', { value: () => 60e3 });
    window.PerformanceObserver = class { observe() {} };
  });
  const $ = sel => page.document.querySelector(sel);
  page.window.ApiClient.reportPlaybackStart({ ItemId: 'e', PositionTicks: 0 });
  page.document.querySelectorAll('video')[1].currentTime = 20;
  await page.advance(3000);
  assert.equal(page.window.nfx.base.position(), 20e7);
  assert.equal($('.nfx-buffer-row .nfx-now').textContent, '30 s ahead');
  assert.equal($('.nfx-network-row .nfx-now').textContent, 'not measurable in direct play');
  assert.equal($('.btnNfxEpisodes').style.display, '');
  assert.match($('.nfx-un-label').textContent, /in 80s/);
});
