const test = require('node:test');
const assert = require('node:assert');
const load = require('./load');

const HOME = '<div id="indexPage"><div id="homeTab" class="is-active"><div class="sections"></div></div></div>';

// library: items by id, in the order the "random" query returns them. Tests change it as they go.
function start(t, library, html, api, { saved, images, settings } = {}) {
  const calls = { random: 0 };
  const server = { library, episode: null };
  const page = load(t, 'UIHelper/MovieBar.js', {
    getCurrentUserId: () => 'u',
    serverId: () => 's',
    getImageUrl: (id, o) => 'http://localhost/' + id + '/' + o.type,
    getItems: async (uid, q) => {
      if (!q.Ids) calls.random++;
      const list = Object.values(server.library).filter(it => !q.Ids || q.Ids.split(',').includes(it.Id));
      return { Items: structuredClone(list) };
    },
    getNextUpEpisodes: async () => ({ Items: server.episode ? [structuredClone(server.episode)] : [] }),
    ...api
  }, html, window => {
    if (saved) window.localStorage.setItem('nfx-bb-picks:u', JSON.stringify({ items: saved }));
    if (settings) window.nfxSettings = { billboard: settings };
    if (images) window.Image = class { set src(v) { Promise.resolve().then(() => this.onload()); } };
  });
  const $ = sel => page.document.querySelector(sel);
  return {
    ...page, $, calls, server,
    leave: () => $('#indexPage').classList.add('hide'),
    comeBack: () => $('#indexPage').classList.remove('hide'),
    play: () => $('.nfx-bb-play')
  };
}

const item = (Id, Type) => ({ Id, Name: Id, Type, BackdropImageTags: ['t'], RunTimeTicks: 6e10, UserData: {} });

test('a library with nothing to feature is not queried over and over', async t => {
  const p = start(t, {});
  await p.advance(60e3);
  assert.ok(p.calls.random <= 2, p.calls.random + ' queries');   // the load, plus picking the next set
});

test('Play picks up the new resume point after coming back to Home', async t => {
  const p = start(t, { a: item('a', 'Movie') }, HOME);
  await p.advance(3000);
  assert.equal(p.play().textContent, 'Play');
  p.leave();
  await p.advance(5000);
  p.comeBack();
  await p.advance(1500);                          // Home is noticed within a second...
  p.server.library.a.UserData.PlaybackPositionTicks = 3e10;   // ...and the server saves a bit late
  await p.advance(1500);
  assert.equal(p.play().textContent, 'Resume');
  assert.equal(p.play().getAttribute('data-positionticks'), '30000000000');
});

test('Play moves on to the next episode after coming back to Home', async t => {
  const p = start(t, { s: item('s', 'Series') }, HOME);
  p.server.episode = { Id: 'ep1', Type: 'Episode', SeriesId: 's' };
  await p.advance(3000);
  assert.equal(p.play().getAttribute('data-id'), 'ep1');
  p.leave();
  await p.advance(5000);
  p.server.episode = { Id: 'ep2', Type: 'Episode', SeriesId: 's' };
  p.comeBack();
  await p.advance(3000);
  assert.equal(p.play().getAttribute('data-id'), 'ep2');
});

test('a refresh in the middle of a slide change does not leave old info on screen', async t => {
  const p = start(t, { x: item('x', 'Movie'), a: item('a', 'Movie'), b: item('b', 'Movie') }, HOME);
  // wait for "a", then leave just before it is due to change to "b"
  while (p.play().getAttribute('data-id') !== 'a') await p.advance(100);
  await p.advance(9300);
  p.leave();
  await p.advance(2000);
  p.server.library.x.UserData.Played = true;      // finished: drops out, so "b" moves up a place
  p.server.library.b.UserData.PlaybackPositionTicks = 3e10;
  p.comeBack();
  while (!p.$('.nfx-bb-info').classList.contains('out')) await p.advance(50);
  assert.equal(p.document.querySelectorAll('.nfx-bb-dot').length, 3);   // the refresh has not landed yet
  await p.advance(1600);
  assert.equal(p.play().getAttribute('data-id'), 'b');
  assert.equal(p.play().textContent, 'Resume');
  const dots = [...p.document.querySelectorAll('.nfx-bb-dot')].map(d => d.classList.contains('on'));
  assert.deepEqual(dots, [false, true]);
});

// What a person can actually read on the billboard
const visible = p => {
  const bb = p.$('#nfx-bb');
  if (!bb || bb.classList.contains('nfx-bb-empty') || p.$('.nfx-bb-info').classList.contains('out')) return '';
  return p.$('.nfx-bb-name').textContent;
};

for (const rebuilt of [false, true]) {
  for (const slow of [false, true]) {
    test('another user never sees the previous titles: Home ' + (rebuilt ? 'rebuilt' : 'kept') +
      (slow ? ', old request still running' : ''), async t => {
      let user = 'adult';
      let answerOld;
      const p = start(t, {}, HOME, {
        getCurrentUserId: () => user,
        getItems: uid => {
          const res = { Items: [item(uid + '-1', 'Movie'), item(uid + '-2', 'Movie')] };
          if (uid === 'adult' && slow) return new Promise(r => { answerOld = () => r(res); });
          return Promise.resolve(res);
        }
      }, { images: true });
      await p.advance(3000);
      assert.equal(visible(p), slow ? '' : 'adult-1');
      const tab = p.$('#homeTab').outerHTML.replace(/<section[\s\S]*<\/section>/, '');
      user = null;
      p.leave();
      if (rebuilt) p.$('#indexPage').innerHTML = '';
      await p.advance(3000);
      user = 'kid';
      if (rebuilt) p.$('#indexPage').innerHTML = tab;
      p.comeBack();
      await p.advance(3000);                      // must not wait for the old request
      assert.equal(visible(p), 'kid-1');
      if (slow) answerOld();
      await p.advance(0);
      p.document.querySelectorAll('.nfx-bb-dot')[1].click();   // the next slide, before any timer runs
      await p.advance(0);
      assert.equal(visible(p), 'kid-2');
      for (let i = 0; i < 150; i++) {
        await p.advance(100);
        assert.doesNotMatch(visible(p), /adult/);
      }
    });
  }
}

test('saved titles that are all blocked now are replaced', async t => {
  const p = start(t, { ok: item('ok', 'Movie') }, HOME, {
    getItems: async (uid, q) => ({ Items: q.Ids && q.Ids.includes('bad') ? [] : [item('ok', 'Movie')] })
  }, { saved: [item('bad', 'Movie')] });
  await p.advance(3000);
  assert.equal(visible(p), 'ok');
});

test('a blocked title is skipped when others in the saved set are fine', async t => {
  let answer;                                     // arrives while the first slide waits for its logo
  const p = start(t, {}, HOME, {
    getItems: () => new Promise(r => { answer = () => r({ Items: [item('ok', 'Movie')] }); })
  }, { saved: [{ ...item('bad', 'Movie'), ImageTags: { Logo: 't' } }, item('ok', 'Movie')] });
  for (let i = 0; i < 30; i++) { await p.advance(100); if (i === 2) answer(); assert.notEqual(visible(p), 'bad'); }
  assert.equal(visible(p), 'ok');
});

test('the title on screen goes away once it is blocked', async t => {
  const p = start(t, { bad: item('bad', 'Movie'), ok: item('ok', 'Movie') }, HOME, undefined, { images: true });
  const picture = () => p.$('.nfx-bb-pic.on').src;
  await p.advance(3000);
  assert.equal(visible(p), 'bad');
  assert.match(picture(), /bad/);
  p.leave();
  await p.advance(3000);
  delete p.server.library.bad;
  p.comeBack();
  await p.advance(4500);
  assert.equal(visible(p), 'ok');
  assert.match(picture(), /ok/);
});

for (const [label, deviceId, want] of [['this browser', 'd', ['sid']], ['nothing when the device is unknown', undefined, []]]) {
  test('the backup Play button starts ' + label, async t => {
    const plays = [];
    const movie = { ...item('a', 'Movie'), UserData: { PlaybackPositionTicks: 3e10 } };
    const p = start(t, { a: movie }, HOME, {
      deviceId: () => deviceId,
      getSessions: async () => [{ Id: 'tv', DeviceId: 'other' }, { Id: 'sid', DeviceId: 'd' }],
      sendPlayCommand: async (sid, cmd) => { plays.push(sid); assert.deepEqual({ ...cmd }, { ItemIds: 'a', PlayCommand: 'PlayNow', StartPositionTicks: 3e10 }); }
    });
    await p.advance(3000);
    p.play().click();
    await p.advance(0);
    assert.deepEqual(plays, want);
    assert.equal(p.window.location.hash.startsWith('#/details'), !want.length);
  });
}

test('the billboard comes back by itself after a failed load', async t => {
  let up = false;
  let calls = 0;
  const p = start(t, {}, HOME, {
    getItems: async () => {
      calls++;
      if (!up) throw new Error('down');
      return { Items: [item('a', 'Movie')] };
    }
  });
  const hidden = () => p.$('#nfx-bb').classList.contains('nfx-bb-empty');
  await p.advance(100e3);
  assert.ok(hidden());
  assert.ok(calls >= 3 && calls <= 5, calls + ' tries');     // every 30 seconds, not every second
  up = true;
  await p.advance(31e3);
  assert.ok(!hidden());
  assert.ok(p.play());
});

test('the billboard also comes back when a later reshuffle fails', async t => {
  let up = true;
  const p = start(t, {}, HOME, {
    getItems: async () => {
      if (!up) throw new Error('down');
      return { Items: [item('a', 'Movie')] };
    }
  });
  const hidden = () => p.$('#nfx-bb').classList.contains('nfx-bb-empty');
  await p.advance(5000);
  p.leave();
  await p.advance(24 * 3600e3);
  up = false;
  p.window.localStorage.clear();
  p.comeBack();
  await p.advance(2000);
  assert.ok(hidden());
  up = true;
  await p.advance(31e3);
  assert.ok(!hidden());
});

for (const [seconds, want] of [[10, 'b'], [0, 'a']]) {
  test('after a while, SECONDS ' + seconds + ' shows title ' + want, async t => {
    const p = start(t, { a: item('a', 'Movie'), b: item('b', 'Movie') }, HOME, {},
      { images: true, settings: { SECONDS: seconds } });
    await p.advance(5000);
    p.document.dispatchEvent(new p.window.Event('visibilitychange'));
    assert.equal(p.$('.nfx-bb-name').textContent, 'a');
    p.leave();                                      // pausing and resuming must not start it either
    await p.advance(2000);
    p.comeBack();
    await p.advance(9000);
    assert.equal(p.$('.nfx-bb-name').textContent, want);
  });
}

test('saved titles are dropped when nothing matches the settings any more', async t => {
  const old = item('old', 'Movie');
  const p = start(t, {}, HOME, { getItems: async (uid, q) => ({ Items: q.Ids ? [old] : [] }) }, { saved: [old] });
  await p.advance(3000);
  assert.equal(p.$('.nfx-bb-name').textContent, 'old');
  await p.advance(10e3);
  assert.equal(p.window.localStorage.getItem('nfx-bb-picks:u'), null);
});

for (const [settings, played, rating] of [[{}, false, undefined], [{ UNWATCHED_ONLY: false, MIN_RATING: 6.5 }, undefined, 6.5]]) {
  test('asks the server for the right titles with ' + JSON.stringify(settings), async t => {
    const asked = [];
    const p = start(t, {}, HOME, { getItems: async (uid, q) => { asked.push(q); return { Items: [] }; } }, { settings });
    await p.advance(1000);
    assert.equal(asked[0].IsPlayed, played);
    assert.equal(asked[0].MinCommunityRating, rating);
  });
}

test('button text from the settings is shown as text, not read as HTML', async t => {
  const info = '<img src=x> & more';
  const p = start(t, { a: item('a', 'Movie') }, HOME, {}, { settings: { TEXT: { info } } });
  await p.advance(3000);
  assert.equal(p.$('.nfx-bb-more').textContent.trim(), info);
  assert.equal(p.$('.nfx-bb-more img'), null);
});
