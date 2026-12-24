const test = require('node:test');
const assert = require('node:assert');
const load = require('./load');

const VIDEO = '<video class="htmlvideoplayer"></video>';

function start(t) {
  const asked = [];
  const page = load(t, 'JF_Base.js', {
    getCurrentUserId: () => 'u',
    getItem: async (u, Id) => { asked.push(Id); return { Id, Name: Id }; },
    reportPlaybackStart() {}, reportPlaybackProgress() {}, reportPlaybackStopped() {}
  }, VIDEO);
  const video = page.document.querySelector('video');
  Object.defineProperty(video, 'currentTime', { value: 0, writable: true });
  return { ...page, asked, video, base: page.window.nfx.base, api: page.window.ApiClient };
}

test('follows the item, tracks and position', async t => {
  const p = start(t);
  const told = [];
  p.base.on(s => told.push(s.id + ':' + (s.item ? s.item.Name : '-')));
  p.video.currentTime = 100;
  p.api.reportPlaybackStart({ ItemId: 'a', PositionTicks: 50e7, AudioStreamIndex: 1, SubtitleStreamIndex: null, PlayMethod: 'DirectPlay' });
  await p.advance(0);
  assert.deepEqual(told, ['a:-', 'a:a']);
  assert.equal(p.base.state().audioIndex, 1);
  assert.equal(p.base.state().subIndex, -1);
  assert.equal(p.base.state().playMethod, 'DirectPlay');
  p.video.currentTime = 107;
  assert.equal(p.base.position(), 57e7);

  p.api.reportPlaybackStart({ ItemId: 'b' });
  p.api.reportPlaybackStopped({ ItemId: 'a' });       // a late stop for the old item is ignored
  assert.equal(p.base.state().id, 'b');
  assert.equal(p.base.state().audioIndex, null);
  assert.equal(p.base.state().playMethod, null);
  p.api.reportPlaybackStopped({ ItemId: 'b' });
  assert.equal(p.base.state().id, null);
});

test('counts as stopped when the player disappears', async t => {
  const p = start(t);
  p.api.reportPlaybackStart({ ItemId: 'a' });
  p.video.remove();
  await p.advance(1000);
  assert.equal(p.base.state().id, null);
});

test('remembers only the 20 most recent items', async t => {
  const p = start(t);
  for (let i = 0; i < 30; i++) await p.base.itemPromise('i' + i);
  assert.equal(p.asked.length, 30);
  await p.base.itemPromise('i29');
  await p.base.itemPromise('i10');
  assert.equal(p.asked.length, 30);
  await p.base.itemPromise('i9');
  assert.equal(p.asked.length, 31);
});

test("never breaks Jellyfin's own reporting", async t => {
  const api = {
    reportPlaybackStart(info) { return [this === api, info]; }
  };
  const original = api.reportPlaybackStart;
  load(t, 'JF_Base.js', api, VIDEO);
  assert.notEqual(api.reportPlaybackStart, original);
  const bad = { get ItemId() { throw new Error('boom'); } };
  const [sameThis, passed] = api.reportPlaybackStart(bad);
  assert.ok(sameThis);
  assert.equal(passed, bad);
});

test('the position holds when the stream restarts', async t => {
  const p = start(t);
  p.video.currentTime = 100;
  p.api.reportPlaybackStart({ ItemId: 'a', PositionTicks: 50e7 });
  p.video.dispatchEvent(new p.window.Event('emptied'));
  p.video.currentTime = 0;
  assert.equal(p.base.position(), 50e7);
});

test("only ever uses this browser's own session", async t => {
  const p = start(t);
  let list = [{ Id: 'tv', DeviceId: 'other', NowPlayingItem: { Id: 'x' } }];
  let asked = 0;
  p.api.deviceId = () => 'd';
  p.api.getSessions = async () => { asked++; return list; };
  assert.equal(await p.base.session(), null);
  assert.equal(await p.base.lookup(), null);
  list = [...list, { Id: 'sid', DeviceId: 'd', NowPlayingItem: { Id: 'm' } }];
  assert.equal((await p.base.lookup()).id, 'm');
  asked = 0;
  assert.equal(await p.base.session(), 'sid');
  assert.equal(asked, 0);
  list = [{ Id: 'new', DeviceId: 'd' }];
  assert.equal(await p.base.session(true), 'new');
});
