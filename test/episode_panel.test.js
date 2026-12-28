const test = require('node:test');
const assert = require('node:assert');
const load = require('./load');

const PLAYER = '<div class="videoPlayerContainer"><video class="htmlvideoplayer"></video></div>' +
  '<div class="videoOsdBottom"><button class="btnSubtitles"></button></div>';

// api: ApiClient methods to replace for this test
async function start(t, api) {
  const plays = [];
  const episodes = ['e1', 'e2'].map(Id => ({ Id, Name: Id, Type: 'Episode', SeriesId: 's', SeasonId: 'n', UserData: {} }));
  episodes[1].UserData.PlaybackPositionTicks = 7e9;
  const page = load(t, ['JF_Base.js', 'PlayerHelpers/Episode_Panel.js'], {
    getCurrentUserId: () => 'u',
    deviceId: () => 'd',
    getUrl: p => p,
    getJSON: async url => ({ Items: /Seasons/.test(url) ? [{ Id: 'n', Name: 'Season 1' }] : episodes }),
    getItem: async (u, id) => episodes.find(e => e.Id === id),
    getSessions: async () => [{ Id: 'tv', DeviceId: 'other' }, { Id: 'sid', DeviceId: 'd' }],
    sendPlayCommand: async (sid, cmd) => { plays.push([sid, cmd]); },
    markPlayed: async () => {},
    reportPlaybackStart() {},
    ...api
  }, PLAYER);
  await page.advance(1000);
  const report = async () => { page.window.ApiClient.reportPlaybackStart({ ItemId: 'e1' }); await page.advance(500); };
  await report();
  const button = () => page.document.querySelector('.btnNfxEpisodes');
  const row = () => page.document.querySelectorAll('.nfx-eps-row')[1];
  const enter = target => {
    const e = new page.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    target.dispatchEvent(e);
    return e;
  };
  const open = async () => { button().click(); await page.advance(0); };
  return { ...page, plays, report, button, row, enter, open, mark: () => row().querySelector('.nfx-eps-mark') };
}

test('Enter on the watched button does not play the episode; Enter on the row does', async t => {
  const p = await start(t);
  await p.open();
  assert.equal(p.enter(p.mark()).defaultPrevented, false);   // the browser still turns it into a click
  await p.advance(0);
  assert.equal(p.plays.length, 0);

  p.enter(p.row());
  await p.advance(0);
  assert.equal(p.plays.length, 1);
  assert.equal(p.plays[0][0], 'sid');
  assert.equal(p.plays[0][1].ItemIds, 'e2');
  assert.equal(p.plays[0][1].PlayCommand, 'PlayNow');
  assert.equal(p.plays[0][1].StartPositionTicks, 7e9);
});

test('never plays on another device', async t => {
  const p = await start(t, { getSessions: async () => [{ Id: 'tv', DeviceId: 'other' }] });
  await p.open();
  p.row().click();
  await p.advance(0);
  assert.equal(p.plays.length, 0);
  assert.notEqual(p.document.querySelector('.nfx-eps-status').textContent, '');
});

// Browsers drop the focus from a disabled button. jsdom doesn't, so the fake API call does it.
for (const fails of [false, true]) {
  test('the watched button keeps keyboard focus when saving ' + (fails ? 'fails' : 'works'), async t => {
    const p = await start(t, {
      markPlayed: async () => {
        p.document.activeElement.blur();
        if (fails) throw new Error('offline');
      }
    });
    await p.open();
    p.mark().focus();
    p.mark().click();
    await p.advance(0);
    assert.equal(p.mark().classList.contains('is-played'), !fails);
    assert.equal(p.document.activeElement, p.mark());
  });
}

test('a failed load does not hide the button for the whole episode', async t => {
  let online = false;
  let asked = 0;
  const p = await start(t, {
    getItem: async (u, Id) => {
      asked++;
      if (!online) throw new Error('offline');
      return { Id, Type: 'Episode', SeriesId: 's', SeasonId: 'n' };
    }
  });
  assert.equal(p.button().style.display, 'none');
  for (let i = 0; i < 20; i++) await p.report();   // 10 seconds of trouble
  assert.ok(asked <= 6, asked + ' requests');       // tries again, but doesn't hammer the server
  online = true;
  for (let i = 0; i < 8; i++) await p.report();
  assert.equal(p.button().style.display, '');
});

test('closing the panel gives the keyboard back to the player', async t => {
  const p = await start(t);
  let spaces = 0;
  p.document.addEventListener('keydown', e => { if (e.key === ' ') spaces++; });
  const press = key => p.document.activeElement.dispatchEvent(
    new p.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  const visibility = () => p.window.getComputedStyle(p.row()).visibility;
  const closers = [
    () => { p.document.querySelector('.nfx-eps-close').focus(); p.document.querySelector('.nfx-eps-close').click(); },
    () => { p.mark().focus(); press('Escape'); },
    () => { p.row().focus(); p.row().click(); }
  ];
  for (const [i, close] of closers.entries()) {
    await p.open();
    assert.equal(visibility(), 'visible');
    close();
    await p.advance(0);
    assert.equal(p.document.querySelector('#nfx-eps.show'), null);
    assert.equal(visibility(), 'hidden');          // out of reach of the Tab key
    press(' ');
    assert.equal(spaces, i + 1);
  }
});

test('a season added later shows up without a reload', async t => {
  const seasons = [{ Id: 'n', Name: 'Season 1' }];
  const p = await start(t, { getJSON: async url => ({ Items: /Seasons/.test(url) ? seasons.slice() : [] }) });
  const names = () => [...p.document.querySelectorAll('.nfx-eps-seasons option')].map(o => o.textContent);
  await p.open();
  assert.deepEqual(names(), ['Season 1']);
  p.document.querySelector('.nfx-eps-close').click();
  seasons.push({ Id: 'n2', Name: 'Season 2' });
  await p.open();
  assert.deepEqual(names(), ['Season 1', 'Season 2']);
});

test('the open panel follows to another show', async t => {
  const item = (Id, show) => ({ Id, Name: Id, Type: 'Episode', SeriesId: show, SeriesName: 'Show ' + show, SeasonId: show + '1' });
  let slow = null;
  const p = await start(t, {
    getItem: async (u, id) => id === 'b' ? item('b', 'B') : item('e1', 'A'),
    getJSON: async url => {
      const show = /Shows\/(\w)/.exec(url)[1];
      if (!/Seasons/.test(url)) return { Items: [item(show === 'B' ? 'b' : 'e1', show)] };
      if (show === 'A' && slow) await slow;
      return { Items: [1, 2].map(n => ({ Id: show + n, Name: show + ' season ' + n })) };
    }
  });
  const $ = sel => p.document.querySelector(sel);
  let answer;
  slow = new Promise(r => { answer = r; });
  await p.open();
  p.window.ApiClient.reportPlaybackStart({ ItemId: 'b' });
  await p.advance(500);
  answer();                                       // Show A's seasons arrive last
  await p.advance(500);
  assert.equal($('.nfx-eps-series').textContent, 'Show B');
  assert.deepEqual([...p.document.querySelectorAll('option')].map(o => o.textContent), ['B season 1', 'B season 2']);
  assert.equal($('.nfx-eps-seasons').value, 'B1');
  assert.equal($('.nfx-eps-name').textContent, 'b');
});

for (const late of ['the list', 'the mark']) {
  test('a watched mark survives an older list, when ' + late + ' is answered last', async t => {
    let played = false;                             // what the server has saved
    let hold = false;
    const waiting = {};
    const list = () => ({ Items: ['e1', 'e2'].map(Id =>
      ({ Id, Name: Id, Type: 'Episode', SeriesId: 's', SeasonId: 'n', UserData: { Played: Id === 'e2' && played } })) });
    const p = await start(t, {
      getJSON: url => {
        if (/Seasons/.test(url)) return Promise.resolve({ Items: [{ Id: 'n', Name: 'Season 1' }] });
        const answer = list();
        if (!hold) return Promise.resolve(answer);
        hold = false;
        return new Promise(done => { waiting['the list'] = () => done(answer); });
      },
      markPlayed: () => new Promise(done => { waiting['the mark'] = () => { played = true; done(); }; })
    });
    await p.open();
    p.button().click();                             // close, then open again with a slow server
    hold = true;
    await p.open();
    p.mark().click();
    await p.advance(0);
    for (const name of ['the list', 'the mark'].sort(a => (a === late ? 1 : -1))) {
      waiting[name]();
      await p.advance(0);
    }
    assert.ok(p.mark().classList.contains('is-played'));
  });
}

test('a failed load is not shown as an empty season', async t => {
  const p = await start(t, {
    getJSON: async url => {
      if (/Seasons/.test(url)) return { Items: [{ Id: 'n', Name: 'Season 1' }] };
      throw new Error('offline');
    }
  });
  await p.open();
  assert.equal(p.document.querySelector('.nfx-eps-list').textContent, 'Could not load episodes.');
});

const withE2 = UserData => ({
  getJSON: async url => ({ Items: /Seasons/.test(url) ? [{ Id: 'n', Name: 'Season 1' }]
    : ['e1', 'e2'].map(Id => ({ Id, Name: Id, Type: 'Episode', SeriesId: 's', SeasonId: 'n', UserData: Id === 'e2' ? UserData : {} })) })
});

test('the watched button on a watched episode marks it unwatched', async t => {
  const sent = [];
  const p = await start(t, {
    ...withE2({ Played: true }),
    markPlayed: async (user, id) => { sent.push(['played', user, id]); },
    markUnplayed: async (user, id) => { sent.push(['unplayed', user, id]); }
  });
  await p.open();
  p.mark().click();
  await p.advance(0);
  assert.deepEqual(sent, [['unplayed', 'u', 'e2']]);
  assert.ok(!p.mark().classList.contains('is-played'));
});

test('a watched episode starts from the beginning', async t => {
  const p = await start(t, withE2({ Played: true, PlaybackPositionTicks: 7e9 }));
  await p.open();
  p.row().click();
  await p.advance(0);
  assert.deepEqual({ ...p.plays[0][1] }, { ItemIds: 'e2', PlayCommand: 'PlayNow' });
});

test('does not say loading forever when no season is known', async t => {
  const p = await start(t, {
    getItem: async (u, Id) => ({ Id, Type: 'Episode', SeriesId: 's' }),
    getJSON: async () => { throw new Error('offline'); }
  });
  await p.open();
  assert.equal(p.document.querySelector('.nfx-eps-list').textContent, 'Could not load episodes.');
});
