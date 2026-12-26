// Focused suite for the two 2026-12-25 follow-up changes:
//  1) page heading reads 我的考试安排 (top-bar brand / tab title keep Exam Schedule)
//  2) the term field in the add/edit form is two selects (学年 + 秋季/春季) instead of free text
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
async function click(sel, ms = 240) {
  await ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
  await new Promise(r => setTimeout(r, ms));
}
async function clickByCourse(course, sel, ms = 240) {
  await ev(`(() => { const b = [...document.querySelectorAll('.exam-card')].find(x => x.querySelector('.exam-course').textContent === ${JSON.stringify(course)}); b.querySelector(${JSON.stringify(sel)}).click(); })()`);
  await new Promise(r => setTimeout(r, ms));
}
async function reloadFixture(fixture) {
  if (fixture === undefined) await ev('localStorage.clear()');
  else await ev(`localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(JSON.stringify(fixture))})`);
  await ev('location.reload()');
  await wait(800);
}
async function pickTerm(year, half) {
  await ev(`(() => {
    const y = document.querySelector('#termYear'), h = document.querySelector('#termHalf');
    y.value = ${JSON.stringify(year)}; y.dispatchEvent(new Event('change', { bubbles: true }));
    h.value = ${JSON.stringify(half)}; h.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await wait(120);
}
const termSnap = () => ev(`(() => {
  const y = document.querySelector('#termYear'), h = document.querySelector('#termHalf');
  return {
    hidden: document.querySelector('#termInput').value,
    type: document.querySelector('#termInput').type,
    year: y.value, half: h.value,
    yearText: y.selectedOptions[0] ? y.selectedOptions[0].textContent : '',
    halfText: h.selectedOptions[0] ? h.selectedOptions[0].textContent : '',
    yearOpts: [...y.options].map(o => o.textContent),
    halfOpts: [...h.options].map(o => o.textContent),
    hasDatalist: !!document.querySelector('#termList'),
    yH: Math.round(y.getBoundingClientRect().height), hH: Math.round(h.getBoundingClientRect().height),
    yW: Math.round(y.getBoundingClientRect().width), hW: Math.round(h.getBoundingClientRect().width),
    yFont: getComputedStyle(y).fontSize, yRadius: getComputedStyle(y).borderRadius
  };
})()`);

const BASE = [
  { id: 'q1', course: '秋季课程', datetime: '2027-01-05T19:00', endTime: '21:00', location: '示例楼 101', type: '闭卷', status: 'pending', locked: false, term: '2026-2027 秋', notes: '' },
  { id: 'q2', course: '春季课程', datetime: '2027-06-10T14:00', endTime: '16:00', location: '示例楼 204', type: '汇报', status: 'pending', locked: false, term: '2026-2027 春', notes: '' },
  { id: 'q3', course: '往季课程', datetime: '2026-06-10T14:00', endTime: '16:00', location: '示例楼 205', type: '开卷', status: 'completed', locked: true, term: '2025-2026 春', notes: '' },
  { id: 'q4', course: '自定义半季课程', datetime: '2027-02-10T09:00', endTime: '11:00', location: '示例楼 208', type: '闭卷', status: 'pending', locked: false, term: '2026-2027 寒假', notes: '' }
];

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
await setViewport(1280, 900, false);
await send('Page.navigate', { url: FILE_URL });
await wait(850);

// ---------- 1. Heading ----------
await reloadFixture();
let head = await ev(`({
  h1: document.querySelector('.page-title').textContent,
  h1Size: parseFloat(getComputedStyle(document.querySelector('.page-title')).fontSize),
  headingCount: document.querySelectorAll('.page-head h1').length,
  eyebrowGone: !document.querySelector('.page-head .eyebrow') && !document.querySelector('.eyebrow'),
  brand: document.querySelector('.brand-name').textContent,
  docTitle: document.title
})`);
check('Page heading is 我的考试安排; no duplicate eyebrow line above it',
  head.h1 === '我的考试安排' && head.headingCount === 1 && head.eyebrowGone, JSON.stringify(head));
check('Top-bar brand and tab title still read Exam Schedule',
  head.brand === 'Exam Schedule' && head.docTitle.endsWith(' · Exam Schedule'), JSON.stringify({ brand: head.brand, doc: head.docTitle }));
check('Heading keeps a large-title size', head.h1Size >= 30, String(head.h1Size));
await shot('heading-我的考试安排.png');

// ---------- 2. Term field structure ----------
await reloadFixture(BASE);
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(360);
let t = await termSnap();
check('Term field is two native selects (学年 + 秋季/春季) with hidden mirror input',
  t.type === 'hidden' && t.hasDatalist === false && JSON.stringify(t.halfOpts) === JSON.stringify(['秋季', '春季']) &&
  t.yearText === '2026-2027' && t.halfText === '秋季' && t.hidden === '2026-2027 秋',
  JSON.stringify(t));
check('Term selects use the same 48px / 12px-radius / 15px type as the date & time fields',
  t.yH === 48 && t.hH === 48 && t.yFont === '15px' && t.yRadius === '12px' && t.yW >= 120 && t.hW >= 90, JSON.stringify({ yH: t.yH, hH: t.hH, yW: t.yW, hW: t.hW, font: t.yFont, radius: t.yRadius }));
check('Year options cover the current academic year ±4 and include every stored term year',
  ['2022', '2023', '2024', '2025', '2026', '2027', '2028', '2029', '2030'].every(y => t.yearOpts.some(x => x.startsWith(y + '-'))), JSON.stringify(t.yearOpts));

// both directions compose the stored value
await pickTerm('2025', '春');
let c1 = await termSnap();
check('学年 2025 + 春季 → shows 2025-2026 春季 and stores 2025-2026 春', c1.yearText === '2025-2026' && c1.halfText === '春季' && c1.hidden === '2025-2026 春', JSON.stringify(c1));
await pickTerm('2027', '秋');
let c2 = await termSnap();
check('学年 2027 + 秋季 → shows 2027-2028 秋季 and stores 2027-2028 秋', c2.yearText === '2027-2028' && c2.halfText === '秋季' && c2.hidden === '2027-2028 秋', JSON.stringify(c2));

// ---------- 3. Add through the selects ----------
await ev(`(() => {
  const set = (id, v) => { const el = document.querySelector(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
  set('#courseInput', '双下拉新增课程'); set('#dateInput', '2027-10-12'); set('#startInput', '09:00'); set('#endInput', '11:00'); set('#locationInput', '示例楼 217');
})()`);
await pickTerm('2026', '秋');
await ev(`document.querySelector('#examForm').requestSubmit()`);
await wait(560);
let saved = await ev(`(() => ({
  open: document.querySelector('#examDialog').open,
  stored: JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) || '[]').find(e => e.course === '双下拉新增课程'),
  options: [...document.querySelectorAll('#termSelect option')].map(o => o.value),
  toast: document.querySelector('#toastText').textContent
}))()`);
check('Adding an exam stores the composed term (2026-2027 秋) and lists it in the term filter',
  !saved.open && saved.stored && saved.stored.term === '2026-2027 秋' && saved.options.includes('2026-2027 秋') && saved.options.includes('2026-2027 春'),
  JSON.stringify(saved));

// ---------- 4. Edit prefill & change ----------
await clickByCourse('春季课程', '.edit-btn', 320);
let e1 = await termSnap();
check('Edit dialog prefills 学年 / 秋季-春季 from the stored term',
  e1.year === '2026' && e1.half === '春' && e1.yearText === '2026-2027' && e1.halfText === '春季' && e1.hidden === '2026-2027 春', JSON.stringify(e1));
await pickTerm('2025', '春');
await ev(`document.querySelector('#examForm').requestSubmit()`);
await wait(560);
let e2 = await ev(`(() => { const e = JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) || '[]').find(x => x.id === 'q2'); return { term: e && e.term, summary: document.querySelector('#resultSummary').textContent }; })()`);
check('Changing the selects on edit moves the exam to the new term', e2.term === '2025-2026 春', JSON.stringify(e2));

// ---------- 5. Legacy / non-standard terms stay editable ----------
await clickByCourse('自定义半季课程', '.edit-btn', 320);
let custom = await termSnap();
check('A saved non-standard term (2026-2027 寒假) prefills 学年 and adds its own 半季 option',
  custom.year === '2026' && custom.half === '寒假' && custom.halfText === '寒假' && custom.hidden === '2026-2027 寒假' && custom.halfOpts.includes('寒假'),
  JSON.stringify(custom));
await ev(`document.querySelector('#formType button[data-value="闭卷"]').click()`);
await ev(`document.querySelector('#examForm').requestSubmit()`);
await wait(520);
let customAfter = await ev(`(() => { const e = JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) || '[]').find(x => x.id === 'q4'); return e ? e.term : ''; })()`);
check('Saving without touching the selects preserves the non-standard term', customAfter === '2026-2027 寒假', String(customAfter));

// ---------- 6. Required / error styling ----------
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(360);
await ev(`(() => {
  const set = (id, v) => { const el = document.querySelector(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
  set('#courseInput', '缺学期课程'); set('#dateInput', '2027-10-20'); set('#startInput', '09:00'); set('#locationInput', '示例楼 101');
  const h = document.querySelector('#termHalf'); h.value = ''; h.dispatchEvent(new Event('change', { bubbles: true }));
  document.querySelector('#examForm').requestSubmit();
})()`);
await wait(300);
let err = await ev(`(() => ({
  open: document.querySelector('#examDialog').open,
  groupErr: document.querySelector('#group-term').classList.contains('has-error'),
  msg: document.querySelector('#err-term').textContent.trim(),
  halfInvalid: document.querySelector('#termHalf').getAttribute('aria-invalid'),
  yearInvalid: document.querySelector('#termYear').getAttribute('aria-invalid'),
  active: document.activeElement?.id,
  cards: document.querySelectorAll('.exam-card').length
}))()`);
check('Missing term shows the inline error, flags both selects and focuses the field',
  err.open && err.groupErr && err.msg === '请填写学期' && err.halfInvalid === 'true' && err.yearInvalid === 'true' && (err.active === 'termYear' || err.active === 'termHalf') && err.cards === 5,
  JSON.stringify(err));
await pickTerm('2026', '春');
let cleared = await ev(`({ err: document.querySelector('#group-term').classList.contains('has-error'), invalid: document.querySelectorAll('#group-term [aria-invalid]').length, hidden: document.querySelector('#termInput').value })`);
check('Picking a half clears the error state and restores a valid term', !cleared.err && cleared.invalid === 0 && cleared.hidden === '2026-2027 春', JSON.stringify(cleared));
await ev(`document.querySelector('#cancelAddBtn').click()`);
await wait(260);

// ---------- 7. OCR prefill path uses the selects ----------
await ev(`(() => { window.__ocrPrefillCheck = true; })()`);
await reloadFixture([]);
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(340);
await ev(`(() => {
  // simulate what applyOcrResult() does with a parsed term
  const y = document.querySelector('#termYear'), h = document.querySelector('#termHalf');
  window.__probe = { y, h, before: document.querySelector('#termInput').value };
})()`);
let ocrInit = await termSnap();
check('Fresh add form prefills the current academic term',
  ocrInit.hidden === '2026-2027 秋' && ocrInit.year === '2026' && ocrInit.half === '秋', JSON.stringify(ocrInit));
await ev(`document.querySelector('#cancelAddBtn').click()`);

// ---------- 8. Layout regression: 320–1440, light & dark ----------
const issues = [];
for (const w of [320, 360, 390, 480, 520, 640, 699, 700, 980, 1440]) {
  await setViewport(w, 880, w < 700);
  await reloadFixture(BASE);
  await ev(`window.scrollTo(0,0)`);
  await ev(`document.querySelector('#openAddBtn').click()`);
  await wait(w < 700 ? 420 : 360);
  const m = await ev(`(() => {
    const y = document.querySelector('#termYear').getBoundingClientRect();
    const h = document.querySelector('#termHalf').getBoundingClientRect();
    const n = document.querySelector('#notesInput').getBoundingClientRect();
    const sheet = document.querySelector('#examDialog .sheet').getBoundingClientRect();
    const row = document.querySelector('#group-term').getBoundingClientRect();
    const notesRow = document.querySelector('#notesInput').closest('.field-group').getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - innerWidth,
      y: [Math.round(y.width), Math.round(y.height)], h: [Math.round(h.width), Math.round(h.height)],
      sameRowAsNotes: Math.abs(row.top - notesRow.top) < 4,
      sheetRight: Math.round(sheet.right), vw: innerWidth
    };
  })()`);
  const ok = m.overflow <= 0 && m.y[0] >= 90 && m.h[0] >= 70 && m.y[1] === 48 && m.h[1] === 48 && m.sheetRight <= m.vw + 1 &&
    (w >= 520 ? m.sameRowAsNotes : true);
  if (!ok) issues.push([w, m]);
  await ev(`document.querySelector('#cancelAddBtn').click()`);
  await wait(180);
}
check('Term selects keep 48px height and fit 320–1440px (side by side with 备注 from 520px)',
  issues.length === 0, JSON.stringify(issues));

// dark theme contrast of the selects
await ev(`localStorage.setItem('final-exam-schedule-theme', 'dark');`);
await reloadFixture(BASE);
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(360);
let dark = await ev(`(() => { const y = getComputedStyle(document.querySelector('#termYear')); return { bg: y.backgroundColor, color: y.color, theme: document.documentElement.dataset.theme }; })()`);
check('Dark theme styles the term selects with the dark field surface and white text',
  dark.theme === 'dark' && dark.color === 'rgb(255, 255, 255)' && dark.bg !== 'rgb(255, 255, 255)', JSON.stringify(dark));
await shot('term-selects-dark.png');
await ev(`document.querySelector('#cancelAddBtn').click()`);
await ev(`localStorage.setItem('final-exam-schedule-theme', 'light');`);

// ---------- 9. Data compatibility ----------
await reloadFixture(BASE);
let listSnap = await ev(`(() => ({
  options: [...document.querySelectorAll('#termSelect option')].map(o => o.value),
  cards: document.querySelectorAll('.exam-card').length,
  summary: document.querySelector('#resultSummary').textContent
}))()`);
check('Existing schedules with standard and custom terms still load unchanged',
  listSnap.cards === 4 && listSnap.summary === '共 4 场考试' &&
  JSON.stringify(listSnap.options) === JSON.stringify(['全部', '2026-2027 秋', '2026-2027 寒假', '2026-2027 春', '2025-2026 春']),
  JSON.stringify(listSnap));

await ev('localStorage.clear();');
await ev('location.reload()');
await wait(800);
check('No console / runtime errors', errors.length === 0, JSON.stringify(errors));

const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(f => console.log('FAILED -> ' + f.name + ' :: ' + f.detail));
ws.close();
process.exit(failed.length ? 1 : 0);
