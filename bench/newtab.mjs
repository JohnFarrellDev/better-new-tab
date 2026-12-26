/**
 * Times new tabs in a real, headless Firefox with a throwaway profile:
 *   FIREFOX=/path/to/firefox node bench/newtab.mjs [--runs 40] name=addon.xpi [name=other.xpi ...]
 * Builds take turns within each round, so background load affects them equally.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const at = args.indexOf('--runs');
const RUNS = at < 0 ? 40 : Number(args.splice(at, 2)[1]);
const builds = args.map((arg) => arg.split('='));
const FIREFOX = process.env.FIREFOX ?? 'firefox';
const ID = '{0f11c5f3-8e42-45ef-af07-24a5216025ef}';
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Runs in every page. Reports, on the wall clock, when things happened. */
function frameScript() {
  addMessageListener('bench-seed', async ({ data }) => {
    await content.wrappedJSObject.browser.storage.local.set(Cu.cloneInto(data, content));
    sendAsyncMessage('bench', { what: 'seeded' });
  });
  addEventListener('DOMWindowCreated', ({ target: doc }) => {
    const win = doc.defaultView;
    if (win !== content || !doc.documentURI.startsWith('moz-extension:') || !doc.documentURI.includes('/index.html')) return;
    const { performance } = win;
    const now = () => performance.timeOrigin + performance.now();
    const send = (what, time, extra) => sendAsyncMessage('bench', { page: performance.timeOrigin, what, time, extra });
    send('created', performance.timeOrigin);
    new win.PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === 'first-contentful-paint') {
          send('paint', performance.timeOrigin + entry.startTime, doc.body.innerText);
          // A tab swapped in from the background had its cursor placed before it was shown.
          typable();
        }
      }
    }).observe({ type: 'paint', buffered: true });
    const typable = () => doc.activeElement?.matches('#search-text, .search input') && send('typable', now());
    win.addEventListener('focus', typable, true);
    win.addEventListener('focusin', typable, true);
  });
}

async function session(xpi, port) {
  const profile = mkdtempSync(join(tmpdir(), 'focus-tab-bench-'));
  const prefs = {
    'marionette.port': port,
    'privacy.reduceTimerPrecision': false,
    'browser.shell.checkDefaultBrowser': false,
    'browser.aboutwelcome.enabled': false,
    'datareporting.policy.dataSubmissionEnabled': false,
    'app.update.enabled': false,
    'browser.startup.homepage': 'about:blank',
    'browser.startup.page': 0,
    // Nothing leaves this computer.
    'network.proxy.type': 1,
    'network.proxy.http': '127.0.0.1',
    'network.proxy.http_port': 9,
    'network.proxy.ssl': '127.0.0.1',
    'network.proxy.ssl_port': 9,
  };
  writeFileSync(join(profile, 'user.js'), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n'));
  const firefox = spawn(FIREFOX, ['--headless', '--marionette', '--no-remote', '--profile', profile], {
    stdio: process.env.DEBUG ? 'inherit' : 'ignore',
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
  });
  running.add(firefox);
  firefox.once('exit', () => running.delete(firefox));

  let socket;
  for (let tries = 0; !socket; tries++) {
    if (tries > 150) throw new Error('Firefox did not start');
    await sleep(200);
    socket = await new Promise((done) => {
      const s = connect(port, '127.0.0.1', () => done(s)).on('error', () => done(null));
    });
  }
  let buffer = Buffer.alloc(0);
  const waiting = new Map();
  socket.on('data', (data) => {
    buffer = Buffer.concat([buffer, data]);
    for (;;) {
      const colon = buffer.indexOf(':');
      const size = Number(buffer.subarray(0, colon));
      if (colon < 0 || buffer.length < colon + 1 + size) return;
      const message = JSON.parse(buffer.subarray(colon + 1, colon + 1 + size));
      buffer = buffer.subarray(colon + 1 + size);
      if (!Array.isArray(message)) continue;
      const [, id, error, result] = message;
      const { done, fail } = waiting.get(id);
      if (error) fail(new Error(`${error.error}: ${error.message}`));
      else done(result);
    }
  });
  let last = 0;
  const send = (name, params = {}) =>
    new Promise((done, fail) => {
      waiting.set(++last, { done, fail });
      const id = last;
      setTimeout(() => fail(new Error(`${name} (${id}) took too long`)), 15_000).unref();
      const text = JSON.stringify([0, last, name, params]);
      socket.write(`${Buffer.byteLength(text)}:${text}`);
    });
  await sleep(300);
  await send('WebDriver:NewSession', { capabilities: { alwaysMatch: {} } });
  await send('Marionette:SetContext', { value: 'chrome' });
  /** Run a function in Firefox's own window. */
  const chrome = async (fn, ...params) =>
    (await send('WebDriver:ExecuteAsyncScript', {
      script: `const done = arguments[arguments.length - 1]; (${fn})(...Array.from(arguments).slice(0, -1)).then((v) => done({ v }), (e) => done({ e: String(e) }));`,
      args: params,
      sandbox: 'system',
    }).then(({ value }) => {
      if (value.e) throw new Error(value.e);
      return value.v;
    }));
  await send('Addon:Install', { path: resolve(xpi), temporary: true });
  await chrome(async (script) => {
    window.benchLog = [];
    window.messageManager.addMessageListener('bench', ({ data, target }) => window.benchLog.push({ ...data, tab: target.browserId }));
    // The page has the keyboard only once the address bar has let go of it.
    window.addEventListener('focus', () => {
      if (document.activeElement !== gBrowser.selectedBrowser) return;
      window.benchLog.push({ what: 'focused', time: performance.timeOrigin + performance.now(), tab: gBrowser.selectedBrowser.browserId });
    }, true);
    window.messageManager.loadFrameScript(`data:,${encodeURIComponent(script)}`, true);
  }, `(${frameScript})()`);
  return {
    chrome,
    async close() {
      const gone = new Promise((done) => firefox.once('exit', done));
      await send('Marionette:Quit', { flags: ['eForceQuit'] }).catch(() => {});
      await gone;
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

/** A busy, realistic page: bookmarks, meetings, projects and tasks. */
function sampleStore() {
  const now = Date.now();
  const names = ['Work', 'Home', 'Errands', 'Reading'];
  return {
    settings: {
      searchEngine: 'claude', todoistToken: 'not-a-real-token', calendarUrls: [], focusMin: 25, breakMin: 5,
      meetings: [{ id: 'm1', name: 'Stand-up', start: '09:30', minutes: 15, days: [1, 2, 3, 4, 5] }],
      bookmarks: ['Mail', 'Calendar', 'News', 'Code'].map((name) => ({ name, url: `https://example.com/${name}` })),
    },
    calendar: {
      events: Array.from({ length: 60 }, (_, i) => ({
        id: `e${i}`, title: `Meeting ${i}`, start: now + (i * 100 + 20) * 60_000, end: now + (i * 100 + 50) * 60_000,
        joinUrl: 'https://example.com/join', source: 'sample',
      })),
      fetchedAt: now, error: null,
    },
    projects: names.map((name, i) => ({ id: `p${i}`, name, inbox: i === 0 })),
    projectId: null,
    tasks: {
      fetchedAt: now,
      items: Array.from({ length: 20 }, (_, i) => ({
        id: `t${i}`, content: `Sample **task** ${i}`, priority: (i % 4) + 1, due: { date: new Date(now).toISOString().slice(0, 10), is_recurring: false },
        child_order: i, project_id: `p${i % 4}`,
      })),
    },
  };
}

/** Save the sample from an add-on page, the way settings are saved. */
const seed = ({ chrome }) =>
  chrome(async (store) => {
    window.document.getElementById('cmd_newNavigatorTab').doCommand();
    await new Promise((r) => setTimeout(r, 2000));
    window.benchLog.length = 0;
    gBrowser.selectedBrowser.messageManager.sendAsyncMessage('bench-seed', store);
    for (let i = 0; i < 100 && !window.benchLog.some((e) => e.what === 'seeded'); i++) await new Promise((r) => setTimeout(r, 50));
    if (!window.benchLog.some((e) => e.what === 'seeded')) throw new Error('Could not save the sample data');
    await new Promise((r) => setTimeout(r, 500));
    gBrowser.removeTab(gBrowser.selectedTab);
  }, sampleStore());

/** Open a tab the way Ctrl+T does, let it settle, close it, and return milliseconds from the key press. */
const openTab = ({ chrome }) =>
  chrome(async () => {
    window.benchLog.length = 0;
    const start = performance.timeOrigin + performance.now();
    document.getElementById('cmd_newNavigatorTab').doCommand();
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    /** When the tab left on screen had both the keyboard and its search box ready. */
    const cursor = () => {
      const last = (what) => window.benchLog.findLast((e) => e.what === what && e.tab === gBrowser.selectedBrowser.browserId)?.time;
      return document.activeElement === gBrowser.selectedBrowser ? Math.max(last('focused'), last('typable')) : NaN;
    };
    // Finished once nothing has happened for a while, which leaves time for the page to swap its tab.
    for (let seen = -1; seen !== window.benchLog.length; ) {
      seen = window.benchLog.length;
      await wait(300);
    }
    const log = window.benchLog.slice();
    const first = (what) => log.filter((e) => e.what === what).sort((a, b) => a.time - b.time)[0];
    const result = {
      created: first('created')?.time - start, paint: first('paint')?.time - start, cursor: cursor() - start,
      text: first('paint')?.extra, pages: log.filter((e) => e.what === 'created').length, tabs: gBrowser.tabs.length,
    };
    result.load = result.paint - result.created;
    gBrowser.removeTab(gBrowser.selectedTab);
    await wait(150);
    return result;
  });

const quantile = (values, q) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))];
const sessions = [];
const running = new Set();
process.on('exit', () => running.forEach((firefox) => firefox.kill('SIGKILL')));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(1));
try {
  await Promise.all(
    builds.map(async ([name, xpi], i) => {
      const s = { name, results: [], ...(await session(xpi, 20000 + Math.floor(Math.random() * 1000) * 20 + i)) };
      sessions[i] = s;
      await seed(s);
      // Warm up: the first tabs start processes and save anything the page keeps for next time.
      for (let n = 0; n < 5; n++) await openTab(s);
    }),
  );
  // Timed tabs open one at a time, so they don't slow each other down.
  for (let i = 0; i < RUNS; i++) for (const s of sessions) s.results.push(await openTab(s));
  for (const { name, results } of sessions) {
    if (process.env.DEBUG) console.log(results[0]);
    const row = (key) => {
      const values = results.map((r) => r[key]).filter(Number.isFinite);
      if (values.length < RUNS) return `only seen in ${values.length}/${RUNS} tabs`;
      return `${quantile(values, 0.5).toFixed(1)} (p95 ${quantile(values, 0.95).toFixed(1)})`;
    };
    const full = results.filter((r) => r.text?.includes('Sample task 3') && r.text.includes('Meeting 0')).length;
    console.log(`${name}: ${RUNS} tabs, median ms`);
    console.log(`  page created to painted  ${row('load')}   includes Firefox's own`);
    console.log(`  key press to painted     ${row('paint')}`);
    console.log(`  key press to cursor      ${row('cursor')}`);
    console.log(`  first paint had tasks and meetings in ${full}/${RUNS}`);
  }
} finally {
  await Promise.all(sessions.filter(Boolean).map((s) => s.close()));
}
