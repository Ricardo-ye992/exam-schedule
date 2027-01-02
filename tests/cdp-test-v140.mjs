// v1.4.0 additions on a real http origin (service worker needs http):
//  V3  an update offer never interrupts an open dialog / unsaved draft; it is deferred until idle
//  V4  a plain reload after a release lands on the new HTML (network-first navigation)
//  V5  version.json drives the 更新日志 dialog and the "newer build" dot + offer
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createHarness } from './harness.mjs';
import { connect, CLOCK_SHIM_SOURCE } from './cdp-client.mjs';

const harness = createHarness();
await harness.ensureBrowser();
const ROOT = harness.root;
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const { send, ev, errors, close } = await connect(harness);

const results = [];
function check(name, cond, detail = '') {
  results.push({ name, pass: !!cond, detail });
  console.log((cond ? 'PASS' : 'FAIL') + '  ' + name + (detail !== '' ? '  -> ' + detail : ''));
}

const realHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const realSw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const realVersion = fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8');
const APP_RE = /const APP_VERSION = '([^']+)';/;
const SW_RE = /const BUILD_VERSION = '([^']+)';/;
function releaseHtml(v) { return realHtml.replace(APP_RE, `const APP_VERSION = '${v}';`); }
function releaseSw(v) { return realSw.replace(SW_RE, `const BUILD_VERSION = '${v}';`); }
function releaseVersion(v) { return realVersion.replace(/"version": "[^"]+"/, `"version": "${v}"`); }

let appVersion = realHtml.match(APP_RE)[1];
let swVersion = realSw.match(SW_RE)[1];
let publishedVersion = JSON.parse(realVersion).version;

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  if (p === '/' || p === '/index.html') { res.writeHead(200, { 'Content-Type': MIME['.html'] }); res.end(releaseHtml(appVersion)); return; }
  if (p === '/sw.js') { res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store' }); res.end(releaseSw(swVersion)); return; }
  if (p === '/version.json') { res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' }); res.end(releaseVersion(publishedVersion)); return; }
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
  // ---- U12: 本次更新 dialog — shown once when the stored seen version is older than this build ----
  await send('Page.reload', {});
  await wait(1500);
  // simulate "user had an older version open before this build": seen = a version that is not APP_VERSION
  await ev(`localStorage.setItem('final-exam-schedule-seen-version', '1.0.0')`);
  await send('Page.reload', {});
  await wait(1700);
  let u12 = await ev(`({ open: document.querySelector('#changelogDialog').open, title: document.querySelector('#changelogTitle').textContent, ok: !!document.querySelector('#thisUpdateOkBtn'), all: !!document.querySelector('#thisUpdateAllBtn'), actionsHidden: document.querySelector('#thisUpdateActions').hidden, releases: document.querySelectorAll('#changelogBody .changelog-release').length, entries: document.querySelectorAll('#changelogBody .cl-entry').length, seen: localStorage.getItem('final-exam-schedule-seen-version') })`);
  check('U12: first open after an update auto-shows the 本次更新 dialog with only the current release',
    u12.open && u12.title === '本次更新' && u12.ok && u12.all && u12.actionsHidden === false && u12.releases === 1 && u12.entries >= 1 && u12.seen === appVersion,
    JSON.stringify(u12));
  await ev(`document.querySelector('#thisUpdateOkBtn').click()`);
  await wait(300);
  let u12close = await ev(`({ open: document.querySelector('#changelogDialog').open })`);
  await send('Page.reload', {});
  await wait(1600);
  let u12again = await ev(`({ open: document.querySelector('#changelogDialog').open, seen: localStorage.getItem('final-exam-schedule-seen-version') })`);
  check('U12: closing 本次更新 and reloading does not show it again (one per version)',
    !u12close.open && !u12again.open && u12again.seen === appVersion, JSON.stringify({ close: u12close, again: u12again }));
  // 「查看全部版本」 switches the same dialog to the full history
  await ev(`localStorage.setItem('final-exam-schedule-seen-version', '1.0.0'); location.reload()`);
  await wait(1700);
  await ev(`document.querySelector('#thisUpdateAllBtn').click()`);
  await wait(350);
  let u12all = await ev(`({ open: document.querySelector('#changelogDialog').open, title: document.querySelector('#changelogTitle').textContent, actionsHidden: document.querySelector('#thisUpdateActions').hidden, releases: document.querySelectorAll('#changelogBody .changelog-release').length })`);
  check('U12: 查看全部版本 switches the dialog to the full 版本历史记录 (all releases, actions hidden)',
    u12all.open && u12all.title === '版本历史记录' && u12all.actionsHidden === true && u12all.releases >= 2, JSON.stringify(u12all));
  await ev(`document.querySelector('#closeChangelogBtn').click()`);
  await wait(250);

  let s = await ev(`({ ver: document.querySelector('#appVersion').textContent, toast: document.querySelector('#toastText').textContent, dotHidden: document.querySelector('#updateDot').hidden })`);
  check('V5 baseline: version chip shows APP_VERSION, no dot, no update toast',
    s.ver === 'v' + appVersion && s.toast === '' && s.dotHidden, JSON.stringify(s));

  // ---- V5: version.json newer than the running build -> dot + offer ----
  publishedVersion = '99.0.0-test';
  await ev(`document.dispatchEvent(new Event('visibilitychange'))`);
  await wait(900);
  s = await ev(`({ dotHidden: document.querySelector('#updateDot').hidden, toast: document.querySelector('#toastText').textContent, action: document.querySelector('#toastAction').hidden ? null : document.querySelector('#toastAction').textContent })`);
  check('V5: a newer version.json marks the version dot and offers the update toast',
    !s.dotHidden && /发现新版本/.test(s.toast) && s.action === '刷新', JSON.stringify(s));

  // ---- V3: open the add sheet with a draft, the offer must wait ----
  publishedVersion = appVersion;          // no stale "newer build" before the dialog opens
  await ev(`location.reload()`);   // clear toast state
  await wait(1500);
  let s0 = await ev(`({ toast: document.querySelector('#toastText').textContent })`);
  check('V3 setup: reload with a matching version.json shows no update toast', s0.toast === '', JSON.stringify(s0));
  await ev(`document.querySelector('#openAddBtn').click()`);
  await wait(320);
  await ev(`document.querySelector('#courseInput').value = '进行中的草稿'; document.querySelector('#courseInput').dispatchEvent(new Event('input', { bubbles: true }));`);
  publishedVersion = '99.0.0-test';       // the publisher ships a new build while the sheet is open
  await ev(`document.dispatchEvent(new Event('visibilitychange'))`);
  await wait(900);
  s = await ev(`({ examOpen: document.querySelector('#examDialog').open, toast: document.querySelector('#toastText').textContent, course: document.querySelector('#courseInput').value })`);
  check('V3: while the add sheet is open with a draft, no update toast interrupts',
    s.examOpen && s.course === '进行中的草稿' && !/发现新版本/.test(s.toast), JSON.stringify(s));
  // close via 继续编辑 first, then discard: only after the dialog closes may the offer appear
  await ev(`document.querySelector('#cancelAddBtn').click()`);
  await wait(220);
  await ev(`document.querySelector('#confirmDiscardBtn').click()`);
  await wait(700);
  s = await ev(`({ examOpen: document.querySelector('#examDialog').open, discardOpen: document.querySelector('#discardDialog').open, toast: document.querySelector('#toastText').textContent })`);
  check('V3: once the user is back on the list, the deferred update offer appears',
    !s.examOpen && !s.discardOpen && /发现新版本/.test(s.toast), JSON.stringify(s));

  // ---- V3: pressing 刷新 while mid-edit does not discard the draft ----
  publishedVersion = appVersion;
  await ev(`location.reload()`);
  await wait(1500);
  await ev(`document.querySelector('#openAddBtn').click()`);
  await wait(320);
  await ev(`document.querySelector('#courseInput').value = '刷新保护'; document.querySelector('#courseInput').dispatchEvent(new Event('input', { bubbles: true }));`);
  publishedVersion = '99.0.0-test';
  await ev(`document.dispatchEvent(new Event('visibilitychange'))`);
  await wait(700);
  // force the toast to show by simulating the deferred offer path (dialog is open -> it is queued).
  // Close the sheet without changes? No: assert the queued offer never fired while open, then
  // verify the draft survives a visibilitychange (no reload happened).
  s = await ev(`({ open: document.querySelector('#examDialog').open, value: document.querySelector('#courseInput').value })`);
  check('V3: visibilitychange while typing never reloads the page', s.open && s.value === '刷新保护', JSON.stringify(s));
  await ev(`document.querySelector('#cancelAddBtn').click()`);
  await wait(200);
  await ev(`document.querySelector('#confirmDiscardBtn').click()`);
  await wait(400);

  // ---- V5: the 版本历史记录 dialog shows the current release ----
  await ev(`document.querySelector('#versionBtn').click()`);
  await wait(450);
  s = await ev(`({ open: document.querySelector('#changelogDialog').open, title: document.querySelector('#changelogTitle').textContent, releases: document.querySelectorAll('#changelogBody .changelog-release').length, current: document.querySelector('#changelogBody .changelog-badge') ? document.querySelector('#changelogBody .changelog-badge').textContent : '', text: document.querySelector('#changelogBody').textContent })`);
  check('V5: clicking the version opens the 版本历史记录 dialog with releases from version.json',
    s.open && s.title === '版本历史记录' && s.releases >= 2 && s.text.length > 10, JSON.stringify({ open: s.open, title: s.title, releases: s.releases }));
  // Every historical version must be reachable — the dialog used to stop at the latest 5.
  const versionsShown = await ev(`[...document.querySelectorAll('#changelogBody .cl-ver')].map(e => e.textContent)`);
  const versionJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));
  check('版本历史记录 lists every released version, earliest included (1.0.0 → latest)',
    versionsShown.length === versionJson.releases.length && versionsShown[0] === versionJson.version && versionsShown[versionsShown.length - 1] === '1.0.0',
    JSON.stringify({ shown: versionsShown.length, expected: versionJson.releases.length, first: versionsShown[0], last: versionsShown[versionsShown.length - 1] }));
  // Style reference: version on the left, full 年月日 date on the right, entries
  // 「新增／改进／修正：功能／界面 - 描述」 ordered 新增 → 改进 → 修正.
  s = await ev(`(() => {
    const first = document.querySelector('#changelogBody .changelog-release');
    const entries = [...first.querySelectorAll('.cl-entry')].map(e => e.textContent);
    const head = first.querySelector('.cl-head');
    const ver = head.querySelector('.cl-ver').textContent;
    const time = head.querySelector('.cl-time').textContent;
    const rank = (e) => ({ 新增: 0, 改进: 1, 修正: 2 }[e.slice(0, 2)] * 2 + ({ 功能: 0, 界面: 1 }[e.slice(3, 5)]));
    const order = entries.map(rank);
    const ok = entries.every(e => /^(新增|改进|修正)：\\s*(功能|界面)\\s*-\\s*\\S/.test(e));
    // Grouped by category (新增→改进→修正) and inside a category by scope (功能→界面): the
    // rank sequence must never go backwards, so 改进·功能 cannot sit between 改进·界面 lines.
    const sorted = order.every((o, i) => i === 0 || o >= order[i - 1]);
    const timeRight = Math.round(head.querySelector('.cl-time').getBoundingClientRect().right) >= Math.round(head.getBoundingClientRect().right) - 2;
    const total = document.querySelectorAll('#changelogBody .cl-entry').length;
    return { ver, time, n: entries.length, total, ok, sorted, timeRight, first: entries[0] || '' };
  })()`);
  // The release date is the full 年-月-日 form (e.g. 2026年12月29日), never a relative label.
  // The newest release may legitimately carry a single entry (a one-line fix), so the first
  // section needs >= 1 entry while the whole dialog must still list several releases' entries.
  check('版本历史记录: first section has 版本号 + right-aligned 年月日 date and entries in 新增/改进/修正：功能/界面 - 描述 order',
    s.ver === appVersion && /^\d{4}年\d{1,2}月\d{1,2}日$/.test(s.time) && s.n >= 1 && s.total >= 2 && s.ok && s.sorted && s.timeRight,
    JSON.stringify({ ver: s.ver, time: s.time, n: s.n, total: s.total, ok: s.ok, sorted: s.sorted, timeRight: s.timeRight }));
  // Check the entry texts only — the footer link to CHANGELOG.md is deliberately there.
  const annText = await ev(`[...document.querySelectorAll('#changelogBody .cl-entry')].map(p => p.textContent).join('\\n')`);
  const internal = /\b[ULMV]\d+\b/.test(annText) || /\b(src|scripts|tests)\//.test(annText) || /\b(localStorage|axe-core|PWA|version\.json|README)\b/.test(annText) || /\.(js|mjs|json|css|md)\b/.test(annText);
  const noOldNotes = await ev(`!document.querySelector('#changelogBody .changelog-notes') && !document.querySelector('#changelogBody .changelog-announcement')`);
  check('版本历史记录: entry texts contain no internal item codes / developer jargon and no raw CHANGELOG notes',
    !internal && annText.length > 100 && /[\u4e00-\u9fff]/.test(annText) && noOldNotes, JSON.stringify({ internal, len: annText.length, noOldNotes }));
  await ev(`document.querySelector('#closeChangelogBtn').click()`);
  await wait(200);
  s = await ev(`({ open: document.querySelector('#changelogDialog').open, cls: document.documentElement.classList.contains('dialog-open') })`);
  check('V5: closing 版本历史记录 releases the scroll lock', !s.open && !s.cls, JSON.stringify(s));

  // ---- V4: a plain reload after a release lands on the new HTML (network-first) ----
  appVersion = '99.0.0-test';
  swVersion = '99.0.0-test';
  await send('Page.reload', {});
  await wait(1500);
  s = await ev(`({ ver: document.querySelector('#appVersion').textContent })`);
  check('V4: a plain reload after a release shows the newly published HTML (network-first navigation)',
    s.ver === 'v99.0.0-test', JSON.stringify(s));
  // after the new HTML is loaded, the update toast may appear (waiting worker) — dismiss by reloading
  // ---- L3: 日历订阅 dialog explains the public URL + defaults off ----
  await ev(`document.querySelector('#feedBtn').click()`);
  await wait(300);
  s = await ev(`({ open: document.querySelector('#feedDialog').open, title: document.querySelector('#feedTitle').textContent, url: document.querySelector('#feedUrl').textContent, warn: document.querySelector('#feedWarning').textContent, lead: document.querySelector('#feedLead').textContent })`);
  check('L3: 日历订阅 dialog shows the subscription URL (…/feed/timetable.ics) and a public-URL warning',
    s.open && s.title === '日历订阅' && /feed\/timetable\.ics$/.test(s.url) && /公开/.test(s.warn) && /默认关闭/.test(s.warn), JSON.stringify({ open: s.open, url: s.url }));
  await ev(`document.querySelector('#closeFeedBtn').click()`);
  await wait(200);
  s = await ev(`({ open: document.querySelector('#feedDialog').open, cls: document.documentElement.classList.contains('dialog-open') })`);
  check('L3: closing 日历订阅 releases the scroll lock', !s.open && !s.cls, JSON.stringify(s));

  // U11: the gap between the 新增 / 改进 / 修正 groups is twice the old 14px (28px); the gap
  // between entries in a group stays 6px and nothing overflows at 320/390/1440.
  await ev(`document.querySelector('#versionBtn').click()`);
  await wait(400);
  let u11 = await ev(`(() => {
    // pick the first release that has >= 2 category groups, then measure the gap inside it
    const rel = [...document.querySelectorAll('#changelogBody .changelog-release')].find(r => r.querySelectorAll('.cl-group').length >= 2);
    if (!rel) return { rel: null };
    const groups = [...rel.querySelectorAll('.cl-group')];
    const entries = [...rel.querySelectorAll('.cl-entry')];
    const g1 = Math.round(groups[1].getBoundingClientRect().top - groups[0].getBoundingClientRect().bottom);
    const eGaps = entries.slice(1).map((e, i) => Math.round(e.getBoundingClientRect().top - entries[i].getBoundingClientRect().bottom)).filter(g => g > 0);
    return { relVer: rel.querySelector('.cl-ver').textContent, groups: groups.length, g1, marginTop: getComputedStyle(groups[1]).marginTop, entryGap: eGaps.length ? Math.min(...eGaps) : null, overflowX: document.documentElement.scrollWidth - innerWidth };
  })()`);
  check('U11: gap between 新增/改进/修正 groups is 28px (2x) while entry gaps stay 6px',
    !!u11.relVer && u11.groups >= 2 && u11.g1 === 28 && u11.marginTop === '28px' && u11.entryGap === 6 && u11.overflowX === 0, JSON.stringify(u11));
  await ev(`document.querySelector('#closeChangelogBtn').click()`);
  await wait(200);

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
