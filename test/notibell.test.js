const test = require('node:test');
const assert = require('node:assert');
const load = require('./load');

const HEADER = '<div class="skinHeader"><button class="headerUserButton"></button></div>';
const HOUR = 3600e3;

function start(t, getItems, user = () => 'u') {
  const page = load(t, 'UIHelper/NotiBell.js', {
    getCurrentUserId: user, getImageUrl: () => 'x', getItems
  }, HEADER);
  const seen = () => +page.window.localStorage.getItem('nfx-bell-seen-u');
  const openAndClose = async () => {
    for (let i = 0; i < 2; i++) { page.document.querySelector('.btnNfxBell').click(); await page.advance(0); }
  };
  return { ...page, seen, openAndClose, badge: () => page.document.querySelector('.nfx-bell-badge').textContent };
}

test('closing the list after a failed load marks nothing as seen', async t => {
  const p = start(t, async () => { throw new Error('offline'); });
  await p.advance(0);
  const before = p.seen();
  assert.ok(before < p.now() - 24 * HOUR);
  await p.openAndClose();
  assert.equal(p.seen(), before);
});

test('an item added after the last load still counts as new', async t => {
  const base = Date.now();
  const movie = (Id, at) => ({ Id, Name: Id, Type: 'Movie', DateCreated: new Date(at).toISOString() });
  const items = [movie('old', base - HOUR)];
  const p = start(t, async () => ({ Items: items.slice() }));
  await p.advance(20e3);
  assert.equal(p.badge(), '1');
  items.unshift(movie('late', base + 10e3));      // added since the load, before the list is opened
  await p.openAndClose();
  assert.equal(p.badge(), '0');
  await p.advance(11 * 60e3);                     // the next background check
  assert.equal(p.badge(), '1');
});

test("another user never gets the previous user's list", async t => {
  let user = 'adult';
  let answerOld;
  const p = start(t, uid => {
    const res = { Items: [{ Id: uid, Name: uid, Type: 'Movie', DateCreated: new Date().toISOString() }] };
    return uid === 'adult' ? new Promise(r => { answerOld = () => r(res); }) : Promise.resolve(res);
  }, () => user);
  await p.advance(1000);
  user = null;
  await p.advance(1000);
  user = 'kid';
  await p.advance(1000);
  const click = async () => { p.document.querySelector('.btnNfxBell').click(); await p.advance(0); };
  const names = () => [...p.document.querySelectorAll('.nfx-bell-name')].map(n => n.textContent);
  await click();
  assert.deepEqual(names(), ['kid']);             // did not wait for the old request
  await click();
  answerOld();
  await p.advance(1000);
  await click();
  assert.deepEqual(names(), ['kid']);
});

test('a whole box set does not push a new movie off the list', async t => {
  const at = minutes => new Date(Date.now() - minutes * 60e3).toISOString();
  const all = Array.from({ length: 100 }, (_, i) =>
    ({ Id: 'e' + i, Name: 'E' + i, Type: 'Episode', SeriesId: 's', SeriesName: 'Box Set', DateCreated: at(i + 1) }));
  all.push({ Id: 'm', Name: 'New Movie', Type: 'Movie', DateCreated: at(110) });
  const p = start(t, async (uid, q) => ({ Items: all.slice(0, q.Limit) }));
  await p.advance(1000);
  p.document.querySelector('.btnNfxBell').click();
  await p.advance(0);
  const names = [...p.document.querySelectorAll('.nfx-bell-name')].map(n => n.textContent);
  assert.deepEqual(names, ['Box Set', 'New Movie']);
});

test('a show counts only its unseen episodes, and placeholders are left out', async t => {
  const query = {};
  const ep = (Id, hours) => ({ Id, Name: Id, Type: 'Episode', SeriesId: 's', SeriesName: 'Show',
    DateCreated: new Date(Date.now() - hours * HOUR).toISOString() });
  const items = [ep('e2', 2), ep('e1', 3)];
  const p = start(t, async (uid, q) => { Object.assign(query, q); return { Items: items.slice() }; });
  await p.advance(1000);
  const sub = async () => {
    p.document.querySelector('.btnNfxBell').click();
    await p.advance(0);
    const text = p.document.querySelector('.nfx-bell-sub').textContent.split(' \u00B7 ')[0];
    p.document.querySelector('.btnNfxBell').click();
    return text;
  };
  assert.equal(await sub(), '2 new episodes');
  assert.equal(await sub(), '2 episodes');
  items.unshift(ep('e3', 1));
  await p.advance(11 * 60e3);
  assert.equal(p.badge(), '1');
  assert.equal(await sub(), '1 new episode');
  assert.equal(query.ExcludeLocationTypes, 'Virtual');
});

test('the closed list can not be opened again by a stray Enter', async t => {
  const p = start(t, async () => ({ Items: [{ Id: 'm', Name: 'M', Type: 'Movie', DateCreated: new Date().toISOString() }] }));
  await p.advance(1000);
  p.document.querySelector('.btnNfxBell').click();
  await p.advance(0);
  const row = p.document.querySelector('.nfx-bell-row');
  const visibility = () => p.window.getComputedStyle(p.document.querySelector('.nfx-bell-mark')).visibility;
  assert.equal(visibility(), 'visible');
  row.focus();
  assert.equal(p.document.activeElement, row);
  row.click();
  await p.advance(0);
  assert.match(p.window.location.hash, /id=m/);
  assert.equal(p.document.activeElement, p.document.body);
  assert.equal(visibility(), 'hidden');           // out of reach of the Tab key
});

test('unseen items are listed past the limit, seen ones are not', async t => {
  const items = Array.from({ length: 30 }, (_, i) =>
    ({ Id: 'm' + i, Name: 'M' + i, Type: 'Movie', DateCreated: new Date(Date.now() - (i + 1) * 60e3).toISOString() }));
  const p = start(t, async () => ({ Items: items }));
  const rows = () => p.document.querySelectorAll('.nfx-bell-row').length;
  await p.advance(1000);
  assert.equal(p.window.nfx.scripts.bell.check().newCount, 30);
  await p.openAndClose();
  assert.equal(rows(), 30);
  assert.equal(p.badge(), '0');
  await p.advance(11 * 60e3);
  await p.openAndClose();
  assert.equal(rows(), 15);
});

for (const [minutes, want] of [[10, 7], [0, 1], [999999, 1]]) {
  test('checks for new items when REFRESH_MIN is ' + minutes, async t => {
    let asked = 0;
    const p = load(t, 'UIHelper/NotiBell.js', {
      getCurrentUserId: () => 'u', getItems: async () => { asked++; return { Items: [] }; }
    }, '<div class="skinHeader"><button class="headerUserButton"></button></div>', window => {
      window.nfxSettings = { bell: { REFRESH_MIN: minutes } };
      const { setInterval } = window;
      window.setInterval = (fn, ms) => { assert.ok(ms > 0 && ms < 2 ** 31); return setInterval(fn, ms); };
    });
    await p.advance(61 * 60e3);
    assert.equal(asked, want);
  });
}

test('a date far in the future does not keep the bell lit', async t => {
  const far = '2099-01-01T00:00:00Z';
  const now = new Date().toISOString();
  const p = start(t, async () => ({ Items: [
    { Id: 'f', Name: 'Future', Type: 'Movie', DateCreated: far },
    { Id: 'e', Name: 'Ep', Type: 'Episode', SeriesId: 's', SeriesName: 'Show', DateCreated: far },
    { Id: 'n', Name: 'New', Type: 'Movie', DateCreated: now }
  ] }));
  await p.advance(1000);
  assert.equal(p.badge(), '1');
  await p.openAndClose();
  assert.equal(p.badge(), '0');
});

test('a hidden tab does not ask the server, and catches up when shown', async t => {
  let asked = 0;
  let hidden = false;
  const p = start(t, async () => { asked++; return { Items: [] }; });
  Object.defineProperty(p.document, 'hidden', { get: () => hidden });
  const show = async on => {
    hidden = !on;
    p.document.dispatchEvent(new p.window.Event('visibilitychange'));
    await p.advance(0);
  };
  await p.advance(1000);
  await show(false);
  await p.advance(HOUR);
  assert.equal(asked, 1);
  await show(true);
  assert.equal(asked, 2);
  await show(false);
  await show(true);
  assert.equal(asked, 2);
});
