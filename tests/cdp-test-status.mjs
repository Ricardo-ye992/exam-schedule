import fs from 'node:fs';
import path from 'node:path';
import { createHarness, makeReloadSafeEv } from './harness.mjs';
const harness = createHarness();
await harness.ensureBrowser();
const OUT = harness.outDir();
const FILE_URL = harness.url();

const KEY = 'final-exam-schedule-v2';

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
const ev = makeReloadSafeEv(rawEv);
async function setViewport(width, height, mobile = false) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await new Promise(r => setTimeout(r, 220));
}
async function setScheme(scheme) {
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  await new Promise(r => setTimeout(r, 150));
}
async function shot(name) {
  const res = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(res.data, 'base64'));
}
async function reload() {
  await send('Page.reload', { ignoreCache: true });
  await new Promise(r => setTimeout(r, 650));
}
const results = [];
function check(name, cond, detail = '') {
  results.push({ name, pass: !!cond, detail });
  console.log((cond ? 'PASS' : 'FAIL') + '  ' + name + (detail !== '' ? '  -> ' + detail : ''));
}

await send('Page.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: `(function () {
  /* Freeze "now" for the whole suite. Every date in the fixtures is written relative to
     this instant, so the suite behaves the same in 2026 and in 2030. */
  var fixed = new Date(2026, 11, 26, 10, 0, 0).getTime();
  var RealDate = Date;
  var offset = 0;
  window.__setOffsetMs = function (ms) { offset = ms; };
  function FakeDate() {
    if (arguments.length === 0) return new RealDate(fixed + offset);
    return new (Function.prototype.bind.apply(RealDate, [null].concat(Array.prototype.slice.call(arguments))))();
  }
  FakeDate.prototype = RealDate.prototype;
  FakeDate.now = function () { return fixed + offset; };
  FakeDate.parse = RealDate.parse;
  FakeDate.UTC = RealDate.UTC;
  window.Date = FakeDate;
})();` });
await send('Runtime.enable');
await send('Log.enable');
await setViewport(1440, 1000, false);
await setScheme('light');

// Controllable clock: __setOffsetMs sets an absolute offset from real time

await send('Page.navigate', { url: FILE_URL });
await new Promise(r => setTimeout(r, 750));
await ev('localStorage.clear(); location.reload();');
await new Promise(r => setTimeout(r, 750));

const snapExpr = `(() => ({
  cards: [...document.querySelectorAll('.exam-card')].map(c => {
    const b = c.querySelector('.status-toggle');
    return {
      id: c.dataset.id,
      course: c.querySelector('.exam-course').textContent,
      status: b.querySelector('span').textContent,
      done: c.classList.contains('is-completed'),
      locked: b.disabled && b.classList.contains('is-locked'),
      target: b.dataset.target,
      aria: b.getAttribute('aria-label'),
      hasLockIcon: !!b.querySelector('svg rect')
    };
  }),
  next: document.querySelector('.next-course')?.textContent,
  toast: document.querySelector('#toastText').textContent,
  stored: JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) || 'null')
}))()`;

// ---------- 1. Before deadline: original flow ----------
let s = await ev(snapExpr);
check('Before deadline: 3 exams 未完成 and unlocked', s.cards.length === 3 && s.cards.every(c => c.status === '未完成' && !c.done && !c.locked && c.target === 'completed'), JSON.stringify(s.cards));
check('Status button accessible label', s.cards[0].aria === '标记为已完成：示例课程甲', s.cards[0].aria);
await shot('lock-before-deadline.png');

await ev(`document.querySelector('.exam-card[data-id="sample-a"] .status-toggle').click()`);
await new Promise(r => setTimeout(r, 150));
s = await ev(snapExpr);
check('Before deadline: manual complete affects only selected exam', s.cards[0].status === '已完成' && !s.cards[0].locked && s.cards[1].status === '未完成' && s.cards[2].status === '未完成' && s.next === '示例课程乙', JSON.stringify(s.cards));
check('Before deadline: manual complete does not lock', s.stored.find(x => x.id === 'sample-a').status === 'completed' && s.stored.find(x => x.id === 'sample-a').locked === false, JSON.stringify(s.stored.map(x => [x.id, x.status, x.locked])));

const storedBeforeRepeat = JSON.stringify(s.stored);
await ev(`(() => {
  const btn = document.querySelector('.exam-card[data-id="sample-a"] .status-toggle');
  const dup = btn.cloneNode(true);
  dup.dataset.target = 'completed';
  btn.parentNode.appendChild(dup);
  dup.click();
  dup.remove();
})()`);
await new Promise(r => setTimeout(r, 120));
s = await ev(snapExpr);
check('Before deadline: repeated mark is idempotent', s.cards[0].status === '已完成' && JSON.stringify(s.stored) === storedBeforeRepeat, JSON.stringify(s.cards[0]));

await ev(`document.querySelector('.exam-card[data-id="sample-a"] .status-toggle').click()`);
await new Promise(r => setTimeout(r, 150));
s = await ev(snapExpr);
check('Before deadline: manual unmark back to 未完成', s.cards[0].status === '未完成' && !s.cards[0].locked && s.next === '示例课程甲', JSON.stringify(s.cards[0]));

// ---------- 2. One millisecond before deadline vs exact deadline ----------
const fixture = await ev(`(() => {
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const d = new Date(now.getTime() + 3 * 60000);
  const dt = d.getFullYear() + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  const endTime = pad(d.getHours()) + ':' + pad(d.getMinutes());
  localStorage.setItem(${JSON.stringify(KEY)}, JSON.stringify([
    { id: 'edge-exam', course: '临界考试', datetime: dt, endTime: endTime, location: '临界楼 101', type: '闭卷', status: 'pending', locked: false }
  ]));
  return { endMs: new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), 0, 0).getTime(), nowMs: Date.now() };
})()`);
await reload();
await ev(`window.__setOffsetMs(${fixture.endMs - fixture.nowMs - 1000}); document.dispatchEvent(new Event('visibilitychange'));`);
await new Promise(r => setTimeout(r, 200));
s = await ev(snapExpr);
check('1s before deadline: still 未完成 and unlocked', s.cards[0].status === '未完成' && !s.cards[0].locked && !s.stored[0].locked, JSON.stringify(s.cards[0]));

await ev(`window.__setOffsetMs(${fixture.endMs - fixture.nowMs}); document.dispatchEvent(new Event('visibilitychange'));`);
await new Promise(r => setTimeout(r, 200));
s = await ev(snapExpr);
check('At exact deadline: auto locked as 已完成', s.cards[0].status === '已完成' && s.cards[0].locked && s.cards[0].hasLockIcon && s.stored[0].status === 'completed' && s.stored[0].locked === true, JSON.stringify({ card: s.cards[0], stored: s.stored }));
check('At exact deadline: aria-label and toast reflect lock', s.cards[0].aria === '已结束，状态已锁定为已完成：临界考试' && s.toast === '《临界考试》已结束，状态已锁定为已完成', JSON.stringify({ aria: s.cards[0].aria, toast: s.toast }));
await shot('lock-at-deadline.png');

// ---------- 3. After lock: all manual attempts refused ----------
await ev(`document.querySelector('.status-toggle').click()`);
await new Promise(r => setTimeout(r, 120));
s = await ev(snapExpr);
check('Locked: clicking disabled button does nothing', s.cards[0].status === '已完成' && s.cards[0].locked, JSON.stringify(s.cards[0]));

await ev(`(() => {
  const btn = document.querySelector('.status-toggle');
  const fake = btn.cloneNode(true);
  fake.disabled = false;
  fake.dataset.target = 'pending';
  btn.parentNode.appendChild(fake);
  fake.click();
  fake.remove();
})()`);
await new Promise(r => setTimeout(r, 150));
s = await ev(snapExpr);
check('Locked: forged set-status attempt rejected with toast', s.cards[0].status === '已完成' && s.cards[0].locked && s.stored[0].locked === true && s.toast === '《临界考试》已结束，状态已锁定为已完成', JSON.stringify({ card: s.cards[0], stored: s.stored, toast: s.toast }));

// Editing a locked exam to a future slot is the data-correction path: it reactivates it.
await ev(`document.querySelector('.edit-btn').click()`);
await new Promise(r => setTimeout(r, 260));
await ev(`(() => {
  document.querySelector('#dateInput').value = '2028-06-01';
  document.querySelector('#startInput').value = '09:00';
  document.querySelector('#endInput').value = '11:00';
  document.querySelector('#examForm').requestSubmit();
})()`);
await new Promise(r => setTimeout(r, 480));
s = await ev(snapExpr);
check('Locked: editing schedule to future unlocks and recalculates as pending',
  s.cards[0].status === '未完成' && !s.cards[0].locked && s.stored[0].status === 'pending' &&
  s.stored[0].locked === false && s.stored[0].datetime === '2028-06-01T09:00' &&
  s.toast === '已保存《临界考试》，已按新时间恢复为未完成',
  JSON.stringify({ card: s.cards[0], stored: s.stored[0], toast: s.toast }));

await reload();
s = await ev(snapExpr);
check('Unlocked after correction survives reload', s.cards[0].status === '未完成' && !s.cards[0].locked && s.stored[0].locked === false, JSON.stringify(s.cards[0]));
const toastBeforeTick = s.toast;
await ev(`document.dispatchEvent(new Event('visibilitychange'))`);
await new Promise(r => setTimeout(r, 180));
s = await ev(snapExpr);
check('Unlocked exam stays pending on visibility sync', s.cards[0].status === '未完成' && !s.cards[0].locked && s.toast === toastBeforeTick, JSON.stringify({ card: s.cards[0], toast: s.toast }));

// ---------- 4. Already expired on init + manual override legacy ----------
await ev(`(() => {
  window.__setOffsetMs(0);
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const day = now.getFullYear() + '-' + pad(now.getMonth()+1) + '-' + pad(now.getDate());
  localStorage.setItem(${JSON.stringify(KEY)}, JSON.stringify([
    { id: 'past-auto', course: '已过期的考试', datetime: day + 'T00:00', endTime: '00:01', location: '旧楼 101', type: '闭卷' },
    { id: 'past-manual', course: '曾手动未完成的过期考试', datetime: day + 'T00:00', endTime: '00:01', location: '旧楼 102', type: '开卷', status: 'pending', manual: true },
    { id: 'future-pending', course: '未到期的考试', datetime: '2028-01-01T09:00', endTime: '11:00', location: '新楼 201', type: '汇报', status: 'pending', manual: false }
  ]));
})()`);
await reload();
s = await ev(snapExpr);
check('Expired on init: auto locked, manual override ignored', s.cards[0].status === '已完成' && s.cards[0].locked && s.cards[1].status === '已完成' && s.cards[1].locked && s.stored[1].locked === true && s.stored[1].manual === false, JSON.stringify(s.stored.map(x => [x.id, x.status, x.locked, x.manual])));
check('Future exam unaffected, only expired ones locked', s.cards[2].status === '未完成' && !s.cards[2].locked && s.next === '未到期的考试', JSON.stringify(s.cards[2]));
await shot('lock-multi-exam.png');

// ---------- 5. Manually completed before deadline becomes locked at deadline ----------
await ev(`localStorage.setItem(${JSON.stringify(KEY)}, JSON.stringify([
  { id: 'manual-then-lock', course: '提前完成的考试', datetime: '2028-02-01T09:00', endTime: '11:00', location: 'A101', type: '闭卷', status: 'pending', locked: false }
]))`);
await reload();
await ev(`document.querySelector('.status-toggle').click()`);
await new Promise(r => setTimeout(r, 150));
s = await ev(snapExpr);
check('Pre-deadline manual complete is unlocked', s.cards[0].status === '已完成' && !s.cards[0].locked, JSON.stringify(s.cards[0]));
await ev(`(() => {
  const endMs = new Date(2028, 1, 1, 11, 0, 0, 0).getTime();
  window.__setOffsetMs(endMs - Date.now());
  document.dispatchEvent(new Event('visibilitychange'));
})()`);
await new Promise(r => setTimeout(r, 200));
s = await ev(snapExpr);
check('Pre-deadline manual complete locks at deadline', s.cards[0].status === '已完成' && s.cards[0].locked && s.stored[0].locked === true, JSON.stringify(s.stored));
await ev(`(() => {
  const btn = document.querySelector('.status-toggle');
  const fake = btn.cloneNode(true); fake.disabled = false; fake.dataset.target = 'pending';
  btn.parentNode.appendChild(fake); fake.click(); fake.remove();
})()`);
await new Promise(r => setTimeout(r, 150));
s = await ev(snapExpr);
check('Locked after prior manual complete refuses unmark', s.cards[0].status === '已完成' && s.cards[0].locked, JSON.stringify(s.cards[0]));

// ---------- 6. Mobile layout ----------
await ev(`window.__setOffsetMs(0)`);
await setViewport(320, 700, true);
await new Promise(r => setTimeout(r, 220));
let m = await ev(`(() => {
  const visible = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const small = [...document.querySelectorAll('button, a, input')].filter(visible).filter(el => !el.closest('dialog:not([open])')).map(el => { const r = el.getBoundingClientRect(); return { label: (el.getAttribute('aria-label') || el.textContent || el.id || el.tagName).slice(0, 20), h: Math.round(r.height) }; }).filter(x => x.h < 44);
  return { overflow: document.documentElement.scrollWidth - innerWidth, small, statusH: Math.round(document.querySelector('.status-toggle').getBoundingClientRect().height) };
})()`);
check('Mobile 320 no overflow / status target >=44', m.overflow <= 0 && m.small.length === 0 && m.statusH >= 44, JSON.stringify(m));
await shot('lock-mobile-320.png');

check('No console / runtime errors', errors.length === 0, JSON.stringify(errors));
const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(f => console.log('FAILED -> ' + f.name + ' :: ' + f.detail));
ws.close();
process.exit(failed.length ? 1 : 0);
