const test = require('node:test');
const assert = require('node:assert');
const load = require('./load');

const MOVIE = { Id: 'm', Name: 'Some Movie', Type: 'Movie', RunTimeTicks: 60 * 6e8 };

async function start(t, getItem, getSessions) {
  const page = load(t, ['JF_Base.js', 'PlayerHelpers/Pause_Screen.js'], {
    getCurrentUserId: () => 'u', deviceId: () => 'd',
    getItem: getItem || (async () => MOVIE), getSessions: getSessions || (async () => []),
    reportPlaybackStart() {}, reportPlaybackStopped() {}
  }, '<video class="htmlvideoplayer"></video>');
  const video = page.document.querySelector('video');
  let plays = 0;
  video.play = () => { plays++; };
  await page.advance(1000);
  page.window.ApiClient.reportPlaybackStart({ ItemId: 'm', PositionTicks: 10 * 6e8 });
  await page.advance(0);
  const mouse = x => page.document.dispatchEvent(new page.window.MouseEvent('mousemove', { clientX: x }));
  mouse(0);
  const screen = () => page.document.querySelector('#nfx-pause');
  return {
    ...page, mouse, screen, plays: () => plays,
    shown: () => !!screen() && screen().classList.contains('show'),
    fire: type => video.dispatchEvent(new page.window.Event(type))
  };
}

test('appears after 5 idle seconds and says what is left', async t => {
  const p = await start(t);
  p.fire('pause');
  await p.advance(4900);
  assert.equal(p.shown(), false);
  await p.advance(200);
  assert.equal(p.shown(), true);
  assert.match(p.screen().textContent, /Some Movie/);
  assert.match(p.screen().textContent, /50 min left/);
});

test('names the audio and subtitles in use', async t => {
  const stream = (Type, Index, DisplayTitle) => ({ Type, Index, DisplayTitle });
  const p = await start(t, async () => ({ ...MOVIE, MediaSources: [
    { Id: 'other', MediaStreams: [stream('Audio', 6, 'Wrong file')] },
    { Id: 'src', DefaultAudioStreamIndex: 5, MediaStreams: [stream('Video', 4, 'Video'), stream('Audio', 5, 'First audio'),
      stream('Audio', 6, 'Second audio - Default'), stream('Subtitle', 7, 'First subs'), stream('Subtitle', 8, 'Second subs')] }
  ] }));
  const tracks = async info => {
    p.window.ApiClient.reportPlaybackStart({ ItemId: 'm', MediaSourceId: 'src', ...info });
    p.fire('pause');
    await p.advance(5100);
    return p.screen().querySelector('.nfx-tracks').textContent;
  };
  assert.equal(await tracks({}), 'First audio');
  assert.equal(await tracks({ AudioStreamIndex: 6, SubtitleStreamIndex: 8 }), 'Second audio \u2022 Second subs');
  assert.equal(await tracks({ SubtitleStreamIndex: -1 }), 'Second audio');
});

test('real activity hides it, tiny movement does not', async t => {
  const p = await start(t);
  p.fire('pause');
  await p.advance(5100);
  p.mouse(5);
  assert.equal(p.shown(), true);
  p.mouse(50);
  assert.equal(p.shown(), false);
  await p.advance(5100);
  assert.equal(p.shown(), true);
  p.fire('play');
  assert.equal(p.shown(), false);
});

test('a click resumes', async t => {
  const p = await start(t);
  p.fire('pause');
  await p.advance(5100);
  p.screen().click();
  assert.equal(p.plays(), 1);
  assert.equal(p.shown(), false);
});

test('waits while a menu or the episode panel is open', async t => {
  const p = await start(t);
  for (const html of ['<div class="dialogContainer"><div class="dialog"></div></div>', '<div id="nfx-eps" class="show"></div>']) {
    p.document.body.insertAdjacentHTML('beforeend', html);
    p.fire('pause');
    await p.advance(12e3);
    assert.equal(p.shown(), false);
    p.document.body.lastElementChild.remove();
    await p.advance(5100);
    assert.equal(p.shown(), true);
    p.fire('play');
  }
});

test('a failed load does not turn it off for the whole video', async t => {
  let online = false;
  const p = await start(t, async () => { if (!online) throw new Error('offline'); return MOVIE; });
  p.fire('pause');
  await p.advance(5100);
  assert.equal(p.shown(), false);
  online = true;
  p.mouse(50);
  await p.advance(5100);
  assert.equal(p.shown(), true);
});

test('asks the server what is playing when the start was missed', async t => {
  const p = await start(t, undefined, async () => [
    { Id: 'tv', DeviceId: 'other', NowPlayingItem: { Id: 'x' }, PlayState: { PositionTicks: 0 } },
    { Id: 'sid', DeviceId: 'd', NowPlayingItem: { Id: 'm' }, PlayState: { PositionTicks: 20 * 6e8 } }
  ]);
  p.window.ApiClient.reportPlaybackStopped({ ItemId: 'm' });
  p.fire('pause');
  await p.advance(5100);
  assert.equal(p.shown(), true);
  assert.match(p.screen().textContent, /40 min left/);
});

test("a click resumes through Jellyfin's own button, so a watch party follows", async t => {
  const p = await start(t);
  const pressed = [];
  // an old page, and the current one with its controls faded out
  p.document.body.insertAdjacentHTML('beforeend',
    '<div id="videoOsdPage" class="page hide"><button class="btnPause" id="old"></button></div>' +
    '<div id="videoOsdPage" class="page"><div class="videoOsdBottom-maincontrols hide"><button class="btnPause" id="now"></button></div></div>');
  p.document.querySelectorAll('.btnPause').forEach(b => b.addEventListener('click', () => pressed.push(b.id)));
  const click = load.firefoxPlayer(p);
  p.fire('pause');
  await p.advance(5100);
  click(p.screen());
  assert.deepEqual(pressed, ['now']);
  assert.equal(p.plays(), 0);
  assert.equal(p.shown(), false);
});
