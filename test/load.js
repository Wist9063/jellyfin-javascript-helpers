// Runs scripts in a fake page (jsdom), with a clock that only moves when the test says so.
// files: one path or a list, loaded in order. setup(window) can add fakes before they load.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const { JSDOM, VirtualConsole } = require('jsdom');

const flush = () => new Promise(setImmediate);

module.exports = function load(t, files, ApiClient, html, setup) {
  const errors = [];
  const virtualConsole = new VirtualConsole();    // keeps the scripts' logging out of the output
  virtualConsole.on('jsdomError', e => { if (/exception/.test(e.type)) errors.push(e); });
  const { window } = new JSDOM(html || '', {
    url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true,
    virtualConsole
  });
  t.after(() => {
    window.close();
    assert.deepEqual(errors, []);                 // errors thrown inside event listeners
  });

  const start = Date.now();
  let now = 0;
  let ids = 0;
  const timers = new Map();
  const add = (fn, ms, every) => { timers.set(++ids, { fn, at: now + (ms || 0), every }); return ids; };
  window.setTimeout = (fn, ms) => add(fn, ms, 0);
  window.setInterval = (fn, ms) => add(fn, ms, ms);
  window.clearTimeout = window.clearInterval = id => { timers.delete(id); };
  window.Date.now = () => start + now;

  async function advance(ms) {
    const end = now + ms;
    await flush();
    for (;;) {
      const due = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      const [id, timer] = due;
      now = Math.max(now, timer.at);
      if (timer.every) timer.at = now + timer.every; else timers.delete(id);
      timer.fn();
      await flush();
    }
    now = end;
  }

  window.ApiClient = ApiClient;
  if (setup) setup(window);
  const run = file => window.eval(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'));
  [].concat(files).forEach(run);
  return { window, document: window.document, advance, run, now: () => start + now };
};

// In Firefox, Jellyfin's player drops a click when the pointer went down on another element.
// Returns a function that clicks the way a user does.
module.exports.firefoxPlayer = ({ window, document }) => {
  let down = null;
  window.addEventListener('pointerdown', e => { down = e.target; }, true);
  document.addEventListener('click', e => {
    if (!e.target.contains(down)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  return target => { target.dispatchEvent(new window.Event('pointerdown', { bubbles: true })); target.click(); };
};
