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
