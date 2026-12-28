const test = require('node:test');
const assert = require('node:assert');
const load = require('./load');

const BASE = 'JF_Base.js';
const PING = 'PlayerDiag/PingStat.js';
const BUFFER = 'PlayerDiag/BufferStat.js';
const NET = 'PlayerDiag/NetStat.js';
const GREEN = 'rgb(74, 222, 128)';
const YELLOW = 'rgb(251, 191, 36)';
const RED = 'rgb(248, 113, 113)';

const stat = (label, value) => '<div class="playerStats-stat"><div class="playerStats-stat-label">' + label +
  '</div><div class="playerStats-stat-value">' + value + '</div></div>';
const ROWS = stat('Playback Info', '') + stat('Player:', 'Html Video Player') +
  stat('Direct Streaming Info', '') + stat('Container:', 'mkv, 1.1 GiB, 8 Mbps');
const PAGE = '<div class="videoPlayerContainer"><video class="htmlvideoplayer"></video></div>' +
  '<div class="playerStats"><div class="playerStats-stats">' + ROWS + '</div></div>';

function start(t, files, setup, { api, rows } = {}) {
  const page = load(t, [BASE].concat(files), api, rows ? PAGE.replace(ROWS, rows) : PAGE, window => {
    window.fetch = async () => ({ ok: true, text: async () => '' });
    if (setup) setup(window);
  });
  const $ = sel => page.document.querySelector(sel);
  return {
    ...page, $, video: $('video'), panel: $('.playerStats-stats'),
    value: name => $('.nfx-' + name + '-row .playerStats-stat-value').textContent,
    color: name => $('.nfx-' + name + '-row .playerStats-stat-value span').style.color,
    fire: type => $('video').dispatchEvent(new page.window.Event(type))
  };
}

for (const files of [[PING, BUFFER, NET], [NET, BUFFER, PING]]) {
  test('rows stay in order and survive a redraw, loaded as ' + files.map(f => f.slice(11, -7)), async t => {
    const p = start(t, files);
    const labels = () => [...p.panel.querySelectorAll('.playerStats-stat-label')].map(l => l.textContent);
    const want = ['Playback Info', 'Player:', 'Direct Streaming Info', 'Ping:', 'Buffer:', 'Network:', 'Container:'];
    await p.advance(1000);
    assert.deepEqual(labels(), want);
    p.panel.innerHTML = ROWS;
    await p.advance(0);                               // no timer runs: this is the MutationObserver
    assert.deepEqual(labels(), want);
  });
}

test('ping: average, colors, no response, and stops with the panel', async t => {
  let clock = 0;
  let calls = 0;
  const answers = [10, 100, 400, null];
  const p = start(t, PING, window => {
    Object.defineProperty(window.performance, 'now', { value: () => clock });
    window.fetch = async () => {
      const ms = answers[Math.min(calls++, 3)];
      if (ms == null) throw new Error('offline');
      clock += ms;
      return { ok: true, text: async () => '' };
    };
  });
  await p.advance(500);
  assert.deepEqual([p.value('ping'), p.color('ping')], ['10 ms (avg 10 ms)', GREEN]);
  await p.advance(2000);
  assert.deepEqual([p.value('ping'), p.color('ping')], ['100 ms (avg 55 ms)', YELLOW]);
  await p.advance(2000);
  assert.deepEqual([p.value('ping'), p.color('ping')], ['400 ms (avg 170 ms)', RED]);
  await p.advance(2000);
  assert.deepEqual([p.value('ping'), p.color('ping')], ['no response', RED]);
  p.$('.playerStats').classList.add('hide');
  await p.advance(500);
  const before = calls;
  await p.advance(10e3);
  assert.equal(calls, before);
});

test('buffer: seconds ahead, and only real stalls count', async t => {
  const p = start(t, BUFFER);
  let end = 30;
  Object.defineProperty(p.video, 'currentTime', { value: 6, writable: true });
  Object.defineProperty(p.video, 'buffered', { value: { length: 1, start: () => 0, end: () => end } });
  await p.advance(1000);
  assert.deepEqual([p.value('buffer'), p.color('buffer')], ['24 s ahead', GREEN]);
  end = 96;
  await p.advance(1000);
  assert.equal(p.value('buffer'), '1m 30s ahead');
  end = 8;
  p.fire('waiting');                                  // still loading: not a stall
  p.fire('playing');
  p.fire('waiting');                                  // a stall
  await p.advance(1000);
  assert.deepEqual([p.value('buffer'), p.color('buffer')], ['2 s ahead (1 stall)', RED]);
  p.fire('seeking');
  p.fire('waiting');                                  // right after a seek: not a stall
  await p.advance(3000);
  assert.equal(p.value('buffer'), '2 s ahead (1 stall)');
});

test('network: speed against the stream, video chunks only', async t => {
  let deliver;
  let clock = 0;
  const p = start(t, NET, window => {
    Object.defineProperty(window.performance, 'now', { value: () => clock });
    window.PerformanceObserver = class {
      constructor(fn) { deliver = (...list) => fn({ getEntries: () => list }); }
      observe() {}
    };
  });
  const file = (path, bytes, from, to) =>
    ({ name: 'http://localhost' + path, encodedBodySize: bytes, responseStart: from, responseEnd: to });
  deliver(
    file('/videos/1/Subtitles/2/0/Stream.ass', 9e6, 0, 1000),
    file('/Items/1/Images/Primary', 9e6, 0, 1000),
    file('/videos/1/hls1/main/0.mp4', 1000, 0, 1000));
  await p.advance(1000);
  assert.equal(p.value('network'), 'measuring...');
  deliver(file('/videos/1/hls1/main/1.mp4', 2e6, 0, 1000));
  await p.advance(1000);
  assert.deepEqual([p.value('network'), p.color('network')], ['16.0 Mbps (2.0x the stream)', GREEN]);

  clock = 5000;
  p.fire('loadstart');                                // new video: start fresh
  await p.advance(1000);
  assert.equal(p.value('network'), 'measuring...');
  deliver(file('/videos/2/hls1/main/0.mp4', 1e6, 5000, 6000));
  await p.advance(1000);
  assert.deepEqual([p.value('network'), p.color('network')], ['8.0 Mbps (1.0x the stream)', RED]);
});

const api = item => ({ getCurrentUserId: () => 'u', getItem: async (u, Id) => ({ Id, ...item }), reportPlaybackStart() {} });

test('buffer: a stream restart keeps the stall count, the next video resets it', async t => {
  const p = start(t, BUFFER, undefined, { api: api({ Type: 'Movie' }) });
  Object.defineProperty(p.video, 'buffered', { value: { length: 1, start: () => 0, end: () => 24 } });
  const count = async () => { await p.advance(1000); return +(/\((\d+) stall/.exec(p.value('buffer')) || [0, 0])[1]; };
  const load = () => { p.fire('loadstart'); p.fire('waiting'); p.fire('playing'); };
  await p.advance(3000);
  load();
  p.window.ApiClient.reportPlaybackStart({ ItemId: 'a' });   // Jellyfin reports after playback began
  p.fire('waiting');
  assert.equal(await count(), 1);
  load();                                           // same video, e.g. another audio track
  assert.equal(await count(), 1);
  load();                                           // the next video
  p.window.ApiClient.reportPlaybackStart({ ItemId: 'b' });
  assert.equal(await count(), 0);
  p.fire('waiting');
  assert.equal(await count(), 1);
});

// A panel in another language: no "Container" or "Bitrate" label to read
const FRENCH = stat('Lecteur :', 'Html Video Player') + stat('Conteneur :', 'mkv, 1.1 GiB, 8 Mbps');
const SOURCES = { MediaSources: [{ Id: 's1', Bitrate: 4e6 }, { Id: 's2', Bitrate: 8e6 }] };

for (const [label, method, rows, want] of [
  ['other language', 'DirectStream', FRENCH, '16.0 Mbps (2.0x the stream)'],
  ['direct play', 'DirectPlay', FRENCH, '16.0 Mbps (2.0x the stream)'],
  ['transcoding uses the panel', 'Transcode', stat('Bitrate:', '2 Mbps') + ROWS, '16.0 Mbps (8.0x the stream)'],
  ['transcoding in another language', 'Transcode', FRENCH, '16.0 Mbps']
]) {
  test('network: stream bitrate, ' + label, async t => {
    let deliver;
    const p = start(t, NET, window => {
      window.PerformanceObserver = class {
        constructor(fn) { deliver = e => fn({ getEntries: () => [e] }); }
        observe() {}
      };
    }, { api: api(SOURCES), rows });
    p.window.ApiClient.reportPlaybackStart({ ItemId: 'a', MediaSourceId: 's2', PlayMethod: method });
    deliver({ name: 'http://localhost/videos/1/hls1/main/0.mp4', encodedBodySize: 2e6, responseStart: 0, responseEnd: 1000 });
    await p.advance(2000);
    assert.equal(p.value('network'), want);
  });
}

for (const [name, file] of [['ping', PING], ['buffer', BUFFER], ['network', NET]]) {
  test(name + ': the row stays through redraws after the player restarts', async t => {
    const p = start(t, file);
    await p.advance(3000);
    p.$('.playerStats').classList.add('hide');
    p.document.body.insertAdjacentHTML('beforeend',
      '<div class="playerStats"><div class="playerStats-stats">' + ROWS + '</div></div>');
    const fresh = p.document.querySelectorAll('.playerStats-stats')[1];
    p.panel.innerHTML = ROWS;                     // the old panel redraws once more
    await p.advance(1000);
    fresh.innerHTML = ROWS;
    await p.advance(0);                           // no timer runs: this is the MutationObserver
    assert.ok(fresh.querySelector('.nfx-' + name + '-row'));
  });
}

for (const after of ['player', /^player:?$/i]) {
  test('ping: goes under the row named in AFTER_ROW, given as ' + typeof after, async t => {
    const p = start(t, [PING], window => { window.nfxSettings = { ping: { AFTER_ROW: after } }; });
    await p.advance(1000);
    assert.match(p.$('.nfx-ping-row').previousElementSibling.textContent, /^Player:/);
  });
}

test('ping: odd settings neither hide the row nor flood the server', async t => {
  let pings = 0;
  const p = start(t, [PING], window => {
    window.nfxSettings = { ping: { AFTER_ROW: 'Player (', PING_EVERY_MS: 0 } };
    window.fetch = async () => { if (++pings > 50) return new Promise(() => {}); return { ok: true, text: async () => '' }; };
  });
  await p.advance(2000);
  assert.ok(p.$('.nfx-ping-row'));
  assert.ok(pings > 2 && pings <= 8, pings + ' pings');
});
