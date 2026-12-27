// V1/V2: over a real http origin, an already-installed PWA must notice a new build and let the
// user refresh into it — with their own exams untouched. Runs its own tiny static server because
// service workers never register on file://, and rewrites APP_VERSION/BUILD_VERSION per "release".
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHarness } from './harness.mjs';
import { connect, CLOCK_SHIM_SOURCE } from './cdp-client.mjs';

const harness = createHarness();
await harness.ensureBrowser();
// harness.root is the repo root (it already resolved the path from import.meta.url for us).
const ROOT = harness.root;
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const { send, ev, errors, close } = await connect(harness);

const results = [];
function check(name, cond, detail = '') {
  results.push({ name, pass: !!cond, detail });
  console.log((cond ? 'PASS' : 'FAIL') + '  ' + name + (detail !== '' ? '  -> ' + detail : ''));
}

// Read the real constants once, then swap them per simulated release.
const realHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const realSw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const APP_RE = /const APP_VERSION = '([^']+)';/;
const SW_RE = /const BUILD_VERSION = '([^']+)';/;
const realAppVersion = realHtml.match(APP_RE)[1];
const realSwVersion = realSw.match(SW_RE)[1];

function releaseHtml(v) { return realHtml.replace(APP_RE, `const APP_VERSION = '${v}';`); }
function releaseSw(v) { return realSw.replace(SW_RE, `const BUILD_VERSION = '${v}';`); }

let appVersion = realAppVersion;
let swVersion = realSwVersion;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  if (p === '/' || p === '/index.html') { res.writeHead(200, { 'Content-Type': MIME['.html'] }); res.end(releaseHtml(appVersion)); return; }
  if (p === '/sw.js') { res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store' }); res.end(releaseSw(swVersion)); return; }
  const f = path.join(ROOT, p.replace(/^\//, ''));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port + '/';

try {
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: CLOCK_SHIM_SOURCE });
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Network.enable');
  await send('Page.navigate', { url: base });
  await wait(2200);
  await ev(`navigator.serviceWorker.ready.then(() => true)`);
  await wait(500);
  await send('Page.reload', {});
  await wait(1600);

  let s = await ev(`({ ver: document.querySelector('#appVersion').textContent, controlled: !!navigator.serviceWorker.controller, toast: document.querySelector('#toastText').textContent })`);
  check('First run: the page is controlled by the service worker and shows no update toast',
    s.ver === 'v' + realAppVersion && s.controlled && s.toast === '', JSON.stringify(s));

  // The user adds their own exam before the release.
  await ev(`localStorage.setItem('final-exam-schedule-v2', JSON.stringify([{ id: 'u1', course: '我的考试', datetime: '2027-03-01T09:00', endTime: '11:00', location: 'A101', type: '闭卷', status: 'pending', manual: false, locked: false, term: '2026-2027 春', notes: '' }]))`);

  // ---- publisher ships a new build (both constants move together, like lint enforces) ----
  const nextVer = '99.0.0-test';
  appVersion = nextVer;
  swVersion = nextVer;
  await send('Page.reload', {});
  await wait(1400);
  let polled = null;
  for (let i = 0; i < 10; i++) {
    polled = await ev(`(async () => { const r = await navigator.serviceWorker.getRegistration(); return { ver: document.querySelector('#appVersion').textContent, toast: document.querySelector('#toastText').textContent, action: document.querySelector('#toastAction').hidden ? null : document.querySelector('#toastAction').textContent, waiting: !!(r && r.waiting) }; })()`);
    if (polled.toast) break;
    await wait(700);
  }
  check('After a release a reload lands on the new version and offers 发现新版本 with a 刷新 action',
    polled.ver === 'v' + nextVer && /发现新版本/.test(polled.toast) && polled.action === '刷新' && polled.waiting,
    JSON.stringify(polled));

  await ev(`document.querySelector('#toastAction').click()`);
  await wait(2600);
  s = await ev(`({ ver: document.querySelector('#appVersion').textContent, controlled: !!navigator.serviceWorker.controller, exams: JSON.parse(localStorage.getItem('final-exam-schedule-v2') || '[]').length, course: (JSON.parse(localStorage.getItem('final-exam-schedule-v2') || '[]')[0] || {}).course })`);
  check('Clicking 刷新 activates the new worker, keeps the user\'s exam and shows no stale cache',
    s.ver === 'v' + nextVer && s.controlled && s.exams === 1 && s.course === '我的考试', JSON.stringify(s));

  // The old cache (named after the previous BUILD_VERSION) must be gone.
  const caches = await ev(`(async () => { const keys = await caches.keys(); return keys.slice(); })()`);
  check('Old shell caches are dropped after the new worker activates',
    caches.length === 1 && caches[0] === 'exam-schedule-' + nextVer, JSON.stringify(caches));

  const realErrors = errors.filter(e => !/^Warning: Parameter not found: /.test(String(e)));
  check('No console / runtime errors', realErrors.length === 0, JSON.stringify(realErrors.slice(0, 3)));
} finally {
  close();
  server.close();
}

const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(f => console.log('FAILED -> ' + f.name + ' :: ' + f.detail));
process.exit(failed.length ? 1 : 0);
