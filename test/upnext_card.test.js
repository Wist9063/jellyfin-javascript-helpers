const test = require('node:test');
const assert = require('node:assert');
const load = require('./load');

const PAGE = '<video class="htmlvideoplayer"></video>' +
  '<div class="upNextContainer"><div><div class="upNextDialog hide">' +
  '<div class="upNextDialog-nextVideoText">Next episode</div><div class="upNextDialog-title">1x2 - Two</div>' +
  '<button class="btnStartNow"></button><button class="btnHide"></button></div></div></div>';

const ep = (n, Name) => ({ Id: 'e' + n, Name, Type: 'Episode', SeriesId: 's', ParentIndexNumber: 1, IndexNumber: n });

async function start(t, getJSON, getItem) {
  const page = load(t, ['JF_Base.js', 'PlayerHelpers/Upnext_Card.js'], {
    getCurrentUserId: () => 'u', getUrl: p => p,
    getItem: getItem || (async () => ep(1, 'One')),
    getJSON: getJSON || (async () => ({ Items: [ep(1, 'One'), ep(2, 'Two')] })),
    reportPlaybackStart() {}
  }, PAGE);
  const $ = sel => page.document.querySelector(sel);
  const video = $('video');
  Object.defineProperty(video, 'duration', { value: 100 });
  Object.defineProperty(video, 'currentTime', { value: 80, writable: true });
  const clicks = [];
  for (const b of ['btnStartNow', 'btnHide']) $('.' + b).addEventListener('click', () => clicks.push(b));
  await page.advance(1000);
  page.window.ApiClient.reportPlaybackStart({ ItemId: 'e1' });
  await page.advance(500);
  return {
    ...page, $, video, clicks, dialog: $('.upNextDialog'),
    shown: () => !!$('#nfx-upnext.show')
  };
}

test("covers Jellyfin's popup while it is showing", async t => {
  const p = await start(t);
  assert.equal(p.shown(), false);
  p.dialog.classList.remove('hide');
  await p.advance(250);
  assert.equal(p.shown(), true);
  assert.ok(p.dialog.classList.contains('nfx-un-masked'));
  assert.equal(p.$('.nfx-un-title').textContent, 'S1:E2 \u201CTwo\u201D');
  assert.match(p.$('.nfx-un-label').textContent, /in 20s/);
  p.video.currentTime = 90;
  await p.advance(250);
  assert.match(p.$('.nfx-un-label').textContent, /in 10s/);
  p.dialog.classList.add('hide');
  await p.advance(250);
  assert.equal(p.shown(), false);
  assert.ok(!p.dialog.classList.contains('nfx-un-masked'));
});

test("Next Episode presses Jellyfin's own button", async t => {
  const p = await start(t);
  p.dialog.classList.remove('hide');
  await p.advance(250);
  p.$('.nfx-un-next').click();
  assert.deepEqual(p.clicks, ['btnStartNow']);
});

test('Watch Credits keeps the card away until the next popup', async t => {
  const p = await start(t);
  p.dialog.classList.remove('hide');
  await p.advance(250);
  p.$('.nfx-un-credits').click();
  assert.deepEqual(p.clicks, ['btnHide']);
  await p.advance(1000);
  assert.equal(p.shown(), false);
  p.dialog.classList.add('hide');
  await p.advance(250);
  p.dialog.classList.remove('hide');
  await p.advance(250);
  assert.equal(p.shown(), true);
});

test("shows Jellyfin's own title when the lookup fails", async t => {
  const p = await start(t, async () => { throw new Error('offline'); });
  p.dialog.classList.remove('hide');
  await p.advance(250);
  assert.equal(p.$('.nfx-un-title').textContent, '1x2 - Two');
});

test("trusts Jellyfin's title when something else is next, as in a shuffled playlist", async t => {
  const p = await start(t);
  p.$('.upNextDialog-title').textContent = '4x7 - Other';
  p.dialog.classList.remove('hide');
  await p.advance(250);
  assert.equal(p.$('.nfx-un-title').textContent, '4x7 - Other');
});

test('the hidden card can not skip another episode', async t => {
  const p = await start(t);
  let skips = 0;
  const nextTrack = p.document.createElement('button');
  nextTrack.className = 'btnNextTrack';
  nextTrack.addEventListener('click', () => skips++);
  p.document.body.appendChild(nextTrack);
  p.dialog.classList.remove('hide');
  await p.advance(250);
  const next = p.$('.nfx-un-next');
  assert.equal(p.window.getComputedStyle(next).visibility, 'visible');
  next.focus();
  next.click();
  p.dialog.classList.add('hide');
  await p.advance(1000);
  assert.equal(p.document.activeElement, p.document.body);
  assert.equal(p.window.getComputedStyle(next).visibility, 'hidden');
  next.click();
  assert.equal(skips, 0);
  assert.deepEqual(p.clicks, ['btnStartNow']);
});

for (const broken of ['episode list', 'current item']) {
  test('looks up the next episode again after a failed load: ' + broken, async t => {
    let up = false;
    let calls = 0;
    const answer = (name, value) => async () => {
      if (broken !== name) return value;
      calls++;
      if (!up) throw new Error('down');
      return value;
    };
    const p = await start(t, answer('episode list', { Items: [ep(1, 'One'), ep(2, 'Two')] }),
      answer('current item', ep(1, 'One')));
    await p.advance(25e3);
    assert.ok(calls >= 2 && calls <= 4, calls + ' tries');   // every 10 seconds, not all the time
    up = true;
    await p.advance(11e3);
    p.dialog.classList.remove('hide');
    await p.advance(250);
    assert.equal(p.$('.nfx-un-title').textContent, 'S1:E2 \u201CTwo\u201D');
  });
}

test("both buttons reach Jellyfin's in Firefox", async t => {
  for (const [ours, theirs] of [['.nfx-un-next', 'btnStartNow'], ['.nfx-un-credits', 'btnHide']]) {
    const p = await start(t);
    const click = load.firefoxPlayer(p);
    p.dialog.classList.remove('hide');
    await p.advance(250);
    click(p.$(ours));
    assert.deepEqual(p.clicks, [theirs]);
  }
});
