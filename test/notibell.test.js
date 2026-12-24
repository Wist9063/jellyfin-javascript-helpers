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
