import fs from 'node:fs';
import path from 'node:path';
import { createHarness, makeReloadSafeEv, TEST_NOW } from './harness.mjs';
const harness = createHarness();
await harness.ensureBrowser();
const OUT = harness.outDir();
const FILE_URL = harness.url();

const V2 = 'final-exam-schedule-v2';
const V1 = 'final-exam-schedule-v1';

const list = await (await fetch(harness.endpoint() + '/json/list')).json();
const page = list.find(t => t.type === 'page');
if (!page) throw new Error('No page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

let seq = 0;
const pending = new Map();
const listeners = new Map();
const consoleErrors = [];
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id) {
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
    return;
  }
  if (msg.method === 'Runtime.exceptionThrown') consoleErrors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
  if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') consoleErrors.push(msg.params.entry.text);
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') consoleErrors.push(msg.params.args.map(a => a.value ?? a.description).join(' '));
  if (listeners.has(msg.method)) { const arr = listeners.get(msg.method); listeners.delete(msg.method); arr.forEach(fn => fn(msg.params)); }
};
function send(method, params = {}) {
  const id = ++seq;
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
}
function waitEvent(method, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout ' + method)), timeout);
    const arr = listeners.get(method) || [];
    arr.push((p) => { clearTimeout(timer); resolve(p); });
    listeners.set(method, arr);
  });
}
async function rawEv(expression) {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
  return res.result.value;
}
const ev = makeReloadSafeEv(rawEv);
async function reload() {
  const loaded = waitEvent('Page.loadEventFired');
  await send('Page.reload', { ignoreCache: true });
  await loaded;
  await new Promise(r => setTimeout(r, 450));
}
async function navigateWithEval() {
  const loaded = waitEvent('Page.loadEventFired');
  await send('Page.navigate', { url: FILE_URL });
  await loaded;
  await new Promise(r => setTimeout(r, 450));
}
async function setViewport(width, height, mobile = false) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await new Promise(r => setTimeout(r, 280));
}
async function setScheme(scheme) {
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  await new Promise(r => setTimeout(r, 180));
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
await navigateWithEval();
await ev(`localStorage.clear(); location.reload();`);
await new Promise(r => setTimeout(r, 800));

let s = await ev(`(() => ({
  summary: document.querySelector('#resultSummary').textContent,
  pageSummary: document.querySelector('#pageSummary').textContent,
  cards: [...document.querySelectorAll('.exam-card')].map(c => ({
    course: c.querySelector('.exam-course').textContent,
    when: c.querySelector('.exam-when').innerText.replace(/\\s+/g, ' ').trim(),
    where: c.querySelector('.exam-where').innerText.replace(/\\s+/g, ' ').trim(),
    type: c.querySelector('.type-badge').textContent.trim(),
    timeAttr: c.querySelector('.exam-when time').getAttribute('datetime'),
    date: c.closest('.day-group').dataset.date,
    dayText: c.closest('.day-group').querySelector('.day-rail').innerText.replace(/\\s+/g, ' ').trim()
  })),
  next: document.querySelector('.next-course')?.textContent,
  nextWhen: document.querySelector('.next-row--when')?.innerText.replace(/\\s+/g, ' ').trim(),
  nextWhere: document.querySelector('.next-row--where')?.innerText.replace(/\\s+/g, ' ').trim(),
  nextBadge: document.querySelector('#nextContent .type-badge')?.textContent.trim(),
  countdown: document.querySelector('.countdown')?.textContent,
  legend: document.querySelector('#legend').innerText.replace(/\\s+/g, ' ').trim(),
  calTitle: document.querySelector('#calTitle').textContent,
  calButtons: [...document.querySelectorAll('#calGrid button')].map(b => [b.dataset.calDate, b.getAttribute('aria-label')]),
  overflow: document.documentElement.scrollWidth - window.innerWidth
}))()`);
console.log(JSON.stringify(s, null, 2));

check('Exactly three initial exams', s.cards.length === 3, String(s.cards.length));
check('Summary shows 3 exams', s.summary === '共 3 场考试', s.summary);
check('Page summary range', s.pageSummary === '3 场考试 · 2027年1月5日 – 1月8日', s.pageSummary);
check('Exam 1 exact data', JSON.stringify(s.cards[0]) === JSON.stringify({ course: '示例课程甲', when: '考试时间： 2027年1月5日 19:00–21:00', where: '考试地点： 示例楼 101', type: '闭卷', timeAttr: '2027-01-05T19:00', date: '2027-01-05', dayText: '05 1月 周二 2027年1月5日 周二，1 场考试 1 场' }), JSON.stringify(s.cards[0]));
check('Exam 2 exact data', JSON.stringify(s.cards[1]) === JSON.stringify({ course: '示例课程乙', when: '考试时间： 2027年1月7日 19:00–21:00', where: '考试地点： 示例楼 202', type: '闭卷', timeAttr: '2027-01-07T19:00', date: '2027-01-07', dayText: '07 1月 周四 2027年1月7日 周四，1 场考试 1 场' }), JSON.stringify(s.cards[1]));
check('Exam 3 exact data', JSON.stringify(s.cards[2]) === JSON.stringify({ course: '示例课程丙', when: '考试时间： 2027年1月8日 19:00–21:00', where: '考试地点： 示例楼 303', type: '开卷', timeAttr: '2027-01-08T19:00', date: '2027-01-08', dayText: '08 1月 周五 2027年1月8日 周五，1 场考试 1 场' }), JSON.stringify(s.cards[2]));
check('Chronological order Jan 5, 7, 8', s.cards.map(c => c.date).join(',') === '2027-01-05,2027-01-07,2027-01-08');
check('Old demo data removed', !JSON.stringify(s.cards).match(/高等数学|大学英语|数据结构|线性代数|马克思主义|软件工程/));
const expectedDays = Math.round((new Date(2027, 0, 5) - new Date(TEST_NOW.getFullYear(), TEST_NOW.getMonth(), TEST_NOW.getDate())) / 86400000);
const expectedCountdown = expectedDays <= 0 ? '今天' : (expectedDays === 1 ? '明天' : expectedDays + ' 天后');
check('Next card is Jan 5 logistics exam', s.next === '示例课程甲' && s.nextWhen === '2027年1月5日 19:00–21:00' && s.nextWhere === '示例楼 101' && s.nextBadge === '闭卷' && s.countdown === expectedCountdown, JSON.stringify({ next: s.next, when: s.nextWhen, where: s.nextWhere, badge: s.nextBadge, cd: s.countdown, expectedCountdown }));
check('Legend 闭卷 2 / 开卷 1 / 汇报 0', s.legend === '闭卷 2 开卷 1 汇报 0', s.legend);
check('Calendar marks Jan 5, 7, 8', JSON.stringify(s.calButtons.map(x => x[0])) === JSON.stringify(['2027-01-05', '2027-01-07', '2027-01-08']), JSON.stringify(s.calButtons));
check('Desktop no horizontal overflow', s.overflow <= 0, String(s.overflow));
await shot('v2-desktop-light.png');

// Search and filter checks
async function setSearch(value) {
  await ev(`(() => { const el = document.querySelector('#searchInput'); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await new Promise(r => setTimeout(r, 70));
}
async function snap() {
  return ev(`({ courses: [...document.querySelectorAll('.exam-course')].map(e => e.textContent), summary: document.querySelector('#resultSummary').textContent })`);
}
await setSearch('开卷');
let r = await snap();
check('Search by type 开卷', r.courses.length === 1 && r.courses[0] === '示例课程丙', JSON.stringify(r));
await setSearch('乙');
r = await snap();
check('Search by course 乙', r.courses.length === 1 && r.courses[0] === '示例课程乙', JSON.stringify(r));
await setSearch('闭卷');
r = await snap();
check('Search by type 闭卷', r.courses.length === 2 && r.courses[0] === '示例课程甲' && r.courses[1] === '示例课程乙', JSON.stringify(r.courses));
await ev(`document.querySelector('#searchClear').click()`);
await ev(`document.querySelector('#typeFilter button[data-value="闭卷"]').click()`);
await new Promise(r => setTimeout(r, 80));
r = await snap();
check('Segmented filter 闭卷', r.courses.length === 2 && r.summary === '找到 2 场考试 · 共 3 场', JSON.stringify(r));
await ev(`document.querySelector('#typeFilter button[data-value="全部"]').click()`);
await new Promise(r => setTimeout(r, 80));

// Migration: legacy v1 demo + self-added exam -> new 3 + self-added, no old demo
await ev(`(() => {
  localStorage.clear();
  localStorage.setItem(${JSON.stringify(V1)}, JSON.stringify([
    {id:'seed-math',course:'高等数学（上）',datetime:'2027-01-04T08:30',endTime:'10:30',location:'东区教学楼 A201',type:'闭卷'},
    {id:'seed-se',course:'软件工程课程设计',datetime:'2027-01-13T15:00',endTime:'17:00',location:'计算机楼 C305',type:'汇报'},
    {id:'my-own-exam',course:'自建选修课',datetime:'2027-01-09T09:00',endTime:'10:30',location:'教三 101',type:'汇报'}
  ]));
})()`);
await reload();
let mig = await ev(`({ courses: [...document.querySelectorAll('.exam-course')].map(e => e.textContent), count: document.querySelectorAll('.exam-card').length, summary: document.querySelector('#resultSummary').textContent, v2: localStorage.getItem(${JSON.stringify(V2)}) })`);
check('Migration drops old demo, adds new 3 and keeps self-added', mig.count === 4 && mig.courses.join('|') === '示例课程甲|示例课程乙|示例课程丙|自建选修课' && mig.courses.every(c => !/高等数学|软件工程/.test(c)), JSON.stringify(mig));

// Restore clean initial state
await ev(`localStorage.clear()`);
await reload();
let clean = await ev(`({ count: document.querySelectorAll('.exam-card').length, summary: document.querySelector('#resultSummary').textContent, v1: localStorage.getItem(${JSON.stringify(V1)}), v2: localStorage.getItem(${JSON.stringify(V2)}) })`);
check('Clean initial state restored', clean.count === 3 && clean.summary === '共 3 场考试' && clean.v1 === null && clean.v2 === null, JSON.stringify(clean));

// Dark desktop screenshot
await setScheme('dark');
await new Promise(r => setTimeout(r, 250));
await shot('v2-desktop-dark.png');

// Mobile light
await setScheme('light');
await setViewport(390, 844, true);
await ev('window.scrollTo(0,0)');
await new Promise(r => setTimeout(r, 350));
let m = await ev(`(() => {
  const visible = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const small = [...document.querySelectorAll('button, a, input')].filter(visible).filter(el => !el.closest('dialog:not([open])')).map(el => { const r = el.getBoundingClientRect(); return { label: (el.getAttribute('aria-label') || el.textContent || el.id || el.tagName).replace(/\\s+/g, ' ').trim().slice(0, 20), w: Math.round(r.width), h: Math.round(r.height) }; }).filter(x => x.w < 44 || x.h < 44);
  const cards = [...document.querySelectorAll('.exam-card')].map(c => ({ h: Math.round(c.getBoundingClientRect().height), titleH: Math.round(c.querySelector('.exam-course').getBoundingClientRect().height), titleLines: Math.round(c.querySelector('.exam-course').getBoundingClientRect().height / parseFloat(getComputedStyle(c.querySelector('.exam-course')).lineHeight)) }));
  return { overflow: document.documentElement.scrollWidth - innerWidth, small, cards, topbarH: Math.round(document.querySelector('.topbar').getBoundingClientRect().height) };
})()`);
check('Mobile 390 no overflow / no small targets', m.overflow <= 0 && m.small.length === 0, JSON.stringify(m));
await shot('v2-mobile-light-top.png');
await ev(`window.scrollTo(0, Math.max(0, document.querySelector('.day-group[data-date="2027-01-07"]').offsetTop - 74))`);
await new Promise(r => setTimeout(r, 300));
await shot('v2-mobile-light-mid.png');
await ev('window.scrollTo(0,0)');

// Mobile 320 overflow & screenshot
await setViewport(320, 700, true);
await ev('window.scrollTo(0,0)');
await new Promise(r => setTimeout(r, 300));
let m320 = await ev(`({ overflow: document.documentElement.scrollWidth - innerWidth, titleH: Math.round(document.querySelector('.exam-course').getBoundingClientRect().height) })`);
check('Mobile 320 no horizontal overflow', m320.overflow <= 0, JSON.stringify(m320));
await shot('v2-mobile-320.png');

check('No console / runtime errors', consoleErrors.length === 0, JSON.stringify(consoleErrors));

const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(f => console.log('FAILED -> ' + f.name + ' :: ' + f.detail));
ws.close();
process.exit(failed.length ? 1 : 0);
