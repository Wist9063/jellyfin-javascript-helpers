// window.nfxSettings: overrides from a separate injector entry.
const test = require('node:test');
const assert = require('node:assert');
const load = require('./load');

const BASE = 'JF_Base.js';
const BUNDLE = 'dist/jellyfin-helpers.min.js';
const SECTIONS = {
  pause: 'PlayerHelpers/Pause_Screen.js', episodes: 'PlayerHelpers/Episode_Panel.js',
  upnext: 'PlayerHelpers/Upnext_Card.js', billboard: 'UIHelper/MovieBar.js', bell: 'UIHelper/NotiBell.js',
  ping: 'PlayerDiag/PingStat.js', buffer: 'PlayerDiag/BufferStat.js', network: 'PlayerDiag/NetStat.js'
};

function start(t, files, nfxSettings) {
  const warnings = [];
  const page = load(t, files, undefined, '', window => {
    window.console.warn = (...args) => warnings.push(args.join(' '));
    window.nfxSettings = nfxSettings;
  });
  return { ...page, warnings };
}
const plain = v => JSON.parse(JSON.stringify(v));     // objects from the page have other prototypes

for (const file of [BASE, SECTIONS.ping, SECTIONS.billboard, SECTIONS.bell]) {
  test(file + ' merges settings over the defaults', t => {
    const { window, warnings } = start(t, file);
    const defaults = { MS: 5, COLOR: null, TYPES: ['a', 'b'], SHOW: { x: true, y: true } };
    const read = all => {
      window.nfxSettings = all;
      warnings.length = 0;
      return plain(window.nfx.settings('demo', '[demo]', defaults));
    };

    for (const none of [undefined, null, 'text', {}, { other: { MS: 1 } }]) {
      assert.deepEqual(read(none), defaults);
      assert.deepEqual(warnings, []);
    }

    assert.deepEqual(read({ demo: { MS: 0, COLOR: '#fff', TYPES: ['c'], SHOW: { x: false } } }),
      { MS: 0, COLOR: '#fff', TYPES: ['c'], SHOW: { x: false, y: true } });
    assert.deepEqual(warnings, []);
    assert.deepEqual(defaults.SHOW, { x: true, y: true });

    assert.deepEqual(read({ demo: { MSS: 1, toString: 1, SHOW: { z: true } } }), defaults);
    assert.deepEqual(warnings, ['[demo] unknown setting: MSS', '[demo] unknown setting: toString', '[demo] unknown setting: SHOW.z']);

    assert.deepEqual(read({ demo: { MS: '9', TYPES: 'c', SHOW: false } }), defaults);
    assert.equal(warnings.length, 3);

    for (const bad of [null, 'text', []]) {
      assert.deepEqual(read({ demo: bad }), defaults);
      assert.equal(warnings.length, 1);
    }
  });
}

for (const [name, file] of Object.entries(SECTIONS)) {
  test(file + ' reads the section ' + name, async t => {
    const { window, warnings, advance } = start(t, [BASE, file], { [name]: { NOPE: 1 } });
    await advance(1000);
    assert.deepEqual(warnings, ['[nfx-' + name + '] unknown setting: NOPE']);
    window.nfx.check();
    assert.equal(warnings.length, 1);
  });
}

for (const [label, files] of [['separate scripts', [BASE, ...Object.values(SECTIONS)]], ['the minified bundle', BUNDLE]]) {
  test('overrides reach ' + label, async t => {
    const { window, document, warnings, advance } = start(t, files,
      { pause: { DELAY_MS: 1234 }, ping: { PING_EVERY_MS: 777 }, upnext: { CARD_WIDTH: '432px' }, pasue: {} });
    await advance(1000);
    const out = window.nfx.check();
    assert.equal(out.pause.idleDelayMs, 1234);
    assert.equal(out.ping.every, '777ms');
    assert.match(document.head.textContent, /width: 432px/);
    assert.deepEqual(warnings, ['[nfx] nfxSettings.pasue matches no installed script']);
  });
}
