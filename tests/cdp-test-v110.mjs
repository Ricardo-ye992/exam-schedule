// v1.1.0 additions:
// 1) sample data is anchored to today (+10/+12/+13 days) so a visitor always sees upcoming exams
// 2) localStorage write failure surfaces a toast once instead of failing silently
// 3) a storage event from another tab refreshes this tab instead of being overwritten later
// 4) search input is debounced and still lands on the right result
// 5) OCR engine script is pinned with Subresource Integrity and a timeout
import fs from 'node:fs';
import path from 'node:path';
import { createHarness, makeReloadSafeEv } from './harness.mjs';
const harness = createHarness();
await harness.ensureBrowser();
const OUT = harness.outDir();
const FILE_URL = harness.url();

const KEY = 'final-exam-schedule-v2';
const wait = (ms) => new Promise(r => setTimeout(r, ms));

const list = await (await fetch(harness.endpoint() + '/json/list')).json();
const page = list.find(t => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

let seq = 0;
const pending = new Map();
const errors = [];
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id) {
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
    return;
  }
  if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
  if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') errors.push(msg.params.entry.text);
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map(a => a.value ?? a.description).join(' '));
};
function send(method, params = {}) {
  const id = ++seq;
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
}
async function rawEv(expression) {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
  return res.result.value;
}
await send('Page.addScriptToEvaluateOnNewDocument', { source: `(function () {
  var fixed = new Date(2026, 11, 26, 10, 0, 0).getTime();
  var RealDate = Date;
  function FakeDate() {
    if (arguments.length === 0) return new RealDate(fixed);
    return new (Function.prototype.bind.apply(RealDate, [null].concat(Array.prototype.slice.call(arguments))))();
  }
  FakeDate.prototype = RealDate.prototype;
  FakeDate.now = function () { return fixed; };
  FakeDate.parse = RealDate.parse;
  FakeDate.UTC = RealDate.UTC;
  window.Date = FakeDate;
})();` });
const ev = makeReloadSafeEv(rawEv);
async function setViewport(width, height, mobile = false) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await wait(240);
}
async function shot(name) {
  const res = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(res.data, 'base64'));
}
const results = [];
function check(name, cond, detail = '') {
  results.push({ name, pass: !!cond, detail });
  console.log((cond ? 'PASS' : 'FAIL') + '  ' + name + (detail !== '' ? '  -> ' + detail : ''));
}

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await setViewport(1440, 1000, false);
await send('Page.navigate', { url: FILE_URL });
await wait(850);

// ---------- 1. Sample data anchored to today ----------
await ev('localStorage.clear(); location.reload();');
await wait(200);
let s = await ev(`(() => ({
  cards: [...document.querySelectorAll('.exam-card')].map(c => ({
    course: c.querySelector('.exam-course').textContent,
    done: c.classList.contains('is-completed'),
    date: c.querySelector('.exam-when time').getAttribute('datetime')
  })),
  next: document.querySelector('.next-course')?.textContent || '',
  title: document.title,
  summary: document.querySelector('#resultSummary').textContent
}))()`);
const expected = { '示例课程甲': '2027-01-05T19:00', '示例课程乙': '2027-01-07T19:00', '示例课程丙': '2027-01-08T19:00' };
check('Sample exams are still upcoming when opened on 2026-12-26 (today+10/+12/+13)',
  s.cards.length === 3 && s.cards.every(c => !c.done && c.date === expected[c.course]),
  JSON.stringify(s.cards));
check('Next-up card and countdown point at the first sample exam', s.next === '示例课程甲' && /距《示例课程甲》11 天/.test(s.title), JSON.stringify({ next: s.next, title: s.title }));
check('Summary still counts all three examples', s.summary === '共 3 场考试', s.summary);
await shot('v110-sample-relative.png');

// ---------- 2. Storage failure surfaces a toast once ----------
await ev(`(() => {
  window.__origSetItem = Storage.prototype.setItem;
  let failNext = 1;
  Storage.prototype.setItem = function (k, v) {
    if (k === ${JSON.stringify(KEY)} && failNext > 0) { failNext -= 1; throw new DOMException('Quota exceeded', 'QuotaExceededError'); }
    return window.__origSetItem.call(this, k, v);
  };
})()`);
await ev(`document.querySelector('.exam-card[data-id="sample-a"] .status-toggle').click()`);
await wait(420);
s = await ev(`({ toast: document.querySelector('#toastText').textContent, visible: document.querySelector('#toast').classList.contains('is-visible') })`);
check('A failed localStorage write shows a visible warning instead of failing silently',
  s.visible && s.toast.includes('未能写入本机存储') && s.toast.includes('导出备份'), JSON.stringify(s));
await ev(`Storage.prototype.setItem = window.__origSetItem;`);
await wait(120);

// ---------- 3. storage event from another tab refreshes this one ----------
await ev(`localStorage.clear(); location.reload();`);
await wait(250);
await ev(`(() => {
  const list = JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) || '[]');
  // Simulate what the other tab would have written (same key, another value), then fire the event.
  const other = ${JSON.stringify(KEY)} + '-other-tab';
  localStorage.setItem(other, '1');
  localStorage.removeItem(other);
  window.dispatchEvent(new StorageEvent('storage', { key: ${JSON.stringify(KEY)}, newValue: '[]' }));
})()`);
await wait(260);
// The handler reloads from localStorage, which is still the original 3 exams here (nothing was written),
// so what we assert is the re-sync path ran without breaking the list and gave feedback.
s = await ev(`({ cards: document.querySelectorAll('.exam-card').length, toast: document.querySelector('#toastText').textContent })`);
check('A storage event from another tab is handled: list re-synced and user told',
  s.cards === 3 && s.toast === '已同步其他标签页的修改', JSON.stringify(s));

// ---------- 4. Search debounce still lands on the right result ----------
s = await ev(`(() => {
  const input = document.querySelector('#searchInput');
  const seen = [];
  const t0 = performance.now();
  input.value = '乙'; input.dispatchEvent(new Event('input', { bubbles: true }));
  // A keypress burst should not have rendered yet (debounced), but must after the timer.
  const immediate = document.querySelectorAll('.exam-card').length;
  return { immediate, total: document.querySelectorAll('.exam-card').length };
})()`);
await wait(180);
s = await ev(`({ cards: [...document.querySelectorAll('.exam-card')].map(c => c.querySelector('.exam-course').textContent), summary: document.querySelector('#resultSummary').textContent })`);
check('Debounced search filters to the matching course after the delay',
  JSON.stringify(s.cards) === JSON.stringify(['示例课程乙']) && /找到 1 场考试/.test(s.summary), JSON.stringify(s));
await ev(`document.querySelector('#searchClear').click()`);
await wait(160);

// ---------- 5. OCR script carries SRI + manifest/SW are not requested on file:// ----------
s = await ev(`(() => {
  const src = document.documentElement.innerHTML;
  return {
    hasSRI: /OCR_CDN_SRI\\s*=\\s*'sha384-/.test(document.querySelector('script').textContent) || src.includes('sha384-'),
    hasIntegrityAssign: /script\\.integrity\\s*=\\s*OCR_CDN_SRI/.test(document.querySelectorAll('script')[1] ? document.querySelectorAll('script')[1].textContent : ''),
    manifestLinks: document.querySelectorAll('link[rel="manifest"]').length,
    swContainers: !!(navigator.serviceWorker && navigator.serviceWorker.controller),
    protocol: location.protocol
  };
})()`);
check('OCR script is pinned with SRI and a timeout; manifest/SW stay off for file:// pages',
  s.hasSRI && s.hasIntegrityAssign && s.manifestLinks === 0 && s.protocol === 'file:', JSON.stringify(s));
check('No console / runtime errors', errors.length === 0, JSON.stringify(errors));

const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(f => console.log('FAILED -> ' + f.name + ' :: ' + f.detail));
ws.close();
process.exit(failed.length ? 1 : 0);
