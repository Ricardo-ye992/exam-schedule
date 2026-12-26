// Focused suite for the sidebar 考试日历: stacked bars inside day cells (no dots, no month timeline).
// Also guards that the main 考试安排 list stays on its original card layout.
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
  await wait(260);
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
async function reloadFixture(fixture) {
  if (fixture === undefined) await ev('localStorage.clear()');
  else await ev(`localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(JSON.stringify(fixture))})`);
  await ev('location.reload()');
  await wait(800);
}

// Dec 2026: one crowded day (4 exams, 3 overlap in the morning), two single-exam days.
const FIX = [
  { id: 'c1', course: '示例课程甲', datetime: '2026-12-25T09:00', endTime: '11:00', location: '示例楼 101', type: '闭卷', status: 'pending', locked: false, term: '2026-2027 秋' },
  { id: 'c2', course: '示例课程乙', datetime: '2026-12-25T09:30', endTime: '10:30', location: '示例楼 202', type: '开卷', status: 'pending', locked: false, term: '2026-2027 秋' },
  { id: 'c3', course: '示例课程丙', datetime: '2026-12-25T10:00', endTime: '12:00', location: '示例楼 303', type: '汇报', status: 'completed', manual: true, locked: false, term: '2026-2027 秋' },
  { id: 'c4', course: '战略管理', datetime: '2026-12-25T14:00', endTime: '16:00', location: '示例楼 204', type: '闭卷', status: 'pending', locked: false, term: '2026-2027 秋' },
  { id: 'c5', course: '市场营销策划', datetime: '2026-12-28T09:00', endTime: '11:00', location: '示例楼 204', type: '汇报', status: 'pending', locked: false, term: '2026-2027 秋' },
  { id: 'c6', course: '运营管理', datetime: '2026-12-31T14:00', endTime: '16:00', location: '示例楼 205', type: '闭卷', status: 'pending', locked: false, term: '2026-2027 秋' }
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
await setViewport(1440, 1000, false);
await send('Page.navigate', { url: FILE_URL });
await wait(850);

// ---------- 0. Scope guard: main 考试安排 list is still the original cards ----------
await reloadFixture();
let scope = await ev(`({
  cards: document.querySelectorAll('.exam-card').length,
  stacks: document.querySelectorAll('.day-stack').length,
  cardHasWhen: !!document.querySelector('.exam-card .exam-when time'),
  cardHasStatus: !!document.querySelector('.exam-card .status-toggle'),
  cardHasEdit: !!document.querySelector('.exam-card .edit-btn'),
  examBarLeft: document.querySelectorAll('.exam-bar').length,
  detailDialog: !!document.querySelector('#detailDialog')
})`);
check('Main 考试安排 list stays on the original card layout (untouched by the calendar change)',
  scope.cards === 3 && scope.stacks === 3 && scope.cardHasWhen && scope.cardHasStatus && scope.cardHasEdit && scope.examBarLeft === 0 && !scope.detailDialog,
  JSON.stringify(scope));

// ---------- 1. No dots, no timeline: the card is just the month grid + legend ----------
await reloadFixture(FIX);
let shape = await ev(`({
  calDots: document.querySelectorAll('.cal-dot').length,
  calDotsWrap: document.querySelectorAll('.cal-dots').length,
  legendDots: document.querySelectorAll('.legend-dot').length,
  agenda: document.querySelectorAll('.cal-agenda, #calAgenda, .cal-agenda-day, .cal-agenda-bar').length,
  cardChildren: [...document.querySelector('.cal-card').children].map(c => c.className || c.id),
  extraButtons: [...document.querySelectorAll('.cal-card button')].filter(b => !b.closest('#calGrid') && !b.closest('.cal-head')).length,
  calBarRadius: getComputedStyle(document.querySelector('#calGrid .cal-bar')).borderRadius,
  calBarH: Math.round(document.querySelector('#calGrid .cal-bar').getBoundingClientRect().height),
  calBarW: Math.round(document.querySelector('#calGrid .cal-bar').getBoundingClientRect().width)
})`);
check('No round dots and no month timeline: calendar card holds only title, month nav, weekdays, grid and legend',
  shape.calDots === 0 && shape.calDotsWrap === 0 && shape.legendDots === 0 && shape.agenda === 0 &&
  shape.extraButtons === 0 &&
  shape.cardChildren.join('|') === 'side-head|cal-head|cal-weekdays|cal-grid|legend',
  JSON.stringify(shape));
check('Calendar markers are flat rounded strips (4px high, 2px radius), not dots',
  shape.calBarRadius === '2px' && shape.calBarH === 4 && shape.calBarW >= 5, JSON.stringify(shape));

// ---------- 2. Day cells stack bars vertically ----------
let cell = await ev(`(() => {
  const c = document.querySelector('#calGrid .cal-cell[data-cal-date="2026-12-25"]');
  const bars = [...c.querySelectorAll('.cal-bar')].map(b => { const r = b.getBoundingClientRect(); return { type: b.dataset.type, x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) }; });
  const stack = c.querySelector('.cal-stack');
  const more = c.querySelector('.cal-more');
  return { dir: getComputedStyle(stack).flexDirection, gap: getComputedStyle(stack).rowGap, bars, more: more ? more.textContent : '', count: bars.length, label: c.getAttribute('aria-label') };
})()`);
check('Day with 4 exams stacks 3 bars top-to-bottom + "+1" chip (no overlap)',
  cell.dir === 'column' && cell.count === 3 && cell.more === '+1' &&
  cell.bars.every((b, i) => i === 0 || b.y > cell.bars[i - 1].y) &&
  cell.bars[0].x === cell.bars[1].x && cell.bars[1].x === cell.bars[2].x, JSON.stringify(cell));
check('Stacked bars are coloured by exam type and widths differ by duration',
  cell.bars[0].type === '闭卷' && cell.bars[1].type === '开卷' && cell.bars[2].type === '汇报' &&
  cell.bars[0].w > cell.bars[1].w, JSON.stringify(cell.bars));
check('Day cell label lists count and types for screen readers',
  cell.label.includes('4 场考试') && cell.label.includes('闭卷') && cell.label.includes('开卷') && cell.label.includes('汇报'), cell.label);

let widths = await ev(`(() => {
  const rows = [...document.querySelectorAll('#calGrid .cal-cell')];
  const box = (el) => { const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top) }; };
  const exam = rows.find(c => c.dataset.calDate === '2026-12-25');
  const sameRow = rows.filter(c => Math.abs(c.getBoundingClientRect().top - exam.getBoundingClientRect().top) < 2);
  const otherExamRow = rows.find(c => c.dataset.calDate === '2026-12-28');
  const otherRow = rows.filter(c => Math.abs(c.getBoundingClientRect().top - otherExamRow.getBoundingClientRect().top) < 2);
  return { exam: box(exam), sameRow: sameRow.map(box), other: box(otherExamRow), otherRow: otherRow.map(box) };
})()`);
const flatEq = (arr) => arr.every(x => x.h === arr[0].h && x.top === arr[0].top);
check('Calendar cells in the same week row share one height / baseline',
  flatEq(widths.sameRow) && flatEq(widths.otherRow) && widths.sameRow.length === 7 &&
  widths.sameRow.every(x => x.h === widths.exam.h) && widths.exam.h >= 56,
  JSON.stringify({ exam: widths.exam, heights: widths.sameRow.map(x => x.h), otherRow: widths.otherRow.map(x => x.h) }));

// ---------- 3. Long exam, missing end time ----------
await reloadFixture([
  { id: 'l1', course: '超长名称的毕业设计答辩汇报课程', datetime: '2026-12-20T08:00', endTime: '18:00', location: '报告厅', type: '汇报', status: 'pending', locked: false, term: '2026-2027 秋' },
  { id: 'l2', course: '无结束时间课程', datetime: '2026-12-20T19:00', location: '示例楼 101', type: '开卷', status: 'pending', locked: false, term: '2026-2027 秋' }
]);
let longDay = await ev(`(() => {
  const c = document.querySelector('#calGrid .cal-cell[data-cal-date="2026-12-20"]');
  const bars = [...c.querySelectorAll('.cal-bar')].map(b => { const r = b.getBoundingClientRect(); return { type: b.dataset.type, w: Math.round(r.width), h: Math.round(r.height) }; });
  const cell = c.getBoundingClientRect();
  const stack = c.querySelector('.cal-stack').getBoundingClientRect();
  return { bars, cellH: Math.round(cell.height), inside: stack.bottom <= cell.bottom + 0.5, label: c.getAttribute('aria-label') };
})()`);
check('A 10-hour exam and a 45-minute (no end time) exam still fit as two stacked bars inside the cell',
  longDay.bars.length === 2 && longDay.bars[0].h === 4 && longDay.bars[1].h === 4 && longDay.inside &&
  longDay.bars[0].w >= longDay.bars[1].w && longDay.label.includes('2 场考试') && longDay.label.includes('汇报') && longDay.label.includes('开卷'),
  JSON.stringify(longDay));

// ---------- 4. Day with many exams caps the stack at 3 ----------
await reloadFixture([
  { id: 'm1', course: '课程一', datetime: '2026-12-22T08:00', endTime: '09:00', location: 'A101', type: '闭卷', status: 'pending', locked: false, term: '2026-2027 秋' },
  { id: 'm2', course: '课程二', datetime: '2026-12-22T09:00', endTime: '10:00', location: 'A102', type: '开卷', status: 'pending', locked: false, term: '2026-2027 秋' },
  { id: 'm3', course: '课程三', datetime: '2026-12-22T10:00', endTime: '11:00', location: 'A103', type: '汇报', status: 'pending', locked: false, term: '2026-2027 秋' },
  { id: 'm4', course: '课程四', datetime: '2026-12-22T11:00', endTime: '12:00', location: 'A104', type: '闭卷', status: 'pending', locked: false, term: '2026-2027 秋' },
  { id: 'm5', course: '课程五', datetime: '2026-12-22T14:00', endTime: '15:00', location: 'A105', type: '开卷', status: 'pending', locked: false, term: '2026-2027 秋' }
]);
let many = await ev(`(() => {
  const c = document.querySelector('#calGrid .cal-cell[data-cal-date="2026-12-22"]');
  const stack = c.querySelector('.cal-stack');
  return { bars: stack.querySelectorAll('.cal-bar').length, more: c.querySelector('.cal-more') ? c.querySelector('.cal-more').textContent : '', cellH: Math.round(c.getBoundingClientRect().height), stackBottom: Math.round(stack.getBoundingClientRect().bottom), cellBottom: Math.round(c.getBoundingClientRect().bottom), label: c.getAttribute('aria-label') };
})()`);
check('Five exams on one day: 3 bars + "+2" chip, all inside the cell',
  many.bars === 3 && many.more === '+2' && many.stackBottom <= many.cellBottom && many.label.includes('5 场考试'), JSON.stringify(many));

// ---------- 5. Interaction: tapping a day cell jumps to that day ----------
await reloadFixture(FIX);
await ev(`document.querySelector('#calGrid .cal-cell[data-cal-date="2026-12-28"]').click()`);
await wait(600);
let jumped = await ev(`({ active: document.activeElement?.id, flash: !!document.querySelector('.day-group[data-date="2026-12-28"]') })`);
check('Tapping a day cell jumps to that day in the schedule list', jumped.active === 'day-2026-12-28' && jumped.flash, JSON.stringify(jumped));

// ---------- 6. Month navigation rebuilds the grid and legend counts ----------
await ev(`document.querySelector('#calNext').click()`);
await wait(240);
let nextMonth = await ev(`({ title: document.querySelector('#calTitle').textContent, examCells: document.querySelectorAll('#calGrid .has-exam').length, bars: document.querySelectorAll('#calGrid .cal-bar').length, legend: document.querySelector('#legend').innerText.replace(/\\s+/g, ' ').trim(), agenda: document.querySelectorAll('.cal-agenda').length })`);
check('Empty month shows a clean grid with no cells or bars (legend still counts the whole term)',
  nextMonth.title === '2027年1月' && nextMonth.examCells === 0 && nextMonth.bars === 0 &&
  nextMonth.legend === '闭卷 3 开卷 1 汇报 2' && nextMonth.agenda === 0, JSON.stringify(nextMonth));
await ev(`document.querySelector('#calPrev').click()`);
await wait(240);
let backMonth = await ev(`({ title: document.querySelector('#calTitle').textContent, examCells: document.querySelectorAll('#calGrid .has-exam').length, bars: document.querySelectorAll('#calGrid .cal-bar').length })`);
check('Going back restores December exam cells and stacked bars', backMonth.title === '2026年12月' && backMonth.examCells === 3 && backMonth.bars === 5, JSON.stringify(backMonth));

// ---------- 7. Responsive ----------
const calWidths = [320, 390, 480, 640, 768, 980, 1024, 1280, 1440];
let layoutIssues = [];
for (const w of calWidths) {
  await setViewport(w, 900, w < 700);
  await wait(220);
  const o = await ev(`(() => {
    const cal = document.querySelector('.cal-card');
    const r = cal.getBoundingClientRect();
    const visible = r.width > 0 && r.height > 0;
    const cells = [...document.querySelectorAll('#calGrid .cal-cell')].filter(c => c.getBoundingClientRect().width > 0);
    const stacks = [...document.querySelectorAll('#calGrid .cal-stack')].map(s => { const sr = s.getBoundingClientRect(); const cr = s.closest('.cal-cell').getBoundingClientRect(); return sr.bottom <= cr.bottom + 0.6 && sr.right <= cr.right + 0.6; });
    return {
      overflow: document.documentElement.scrollWidth - innerWidth,
      calVisible: visible,
      calW: Math.round(r.width),
      cellOverflow: cells.filter(c => c.scrollWidth > c.clientWidth + 1).length,
      stackSpill: stacks.filter(x => !x).length
    };
  })()`);
  const ok = w >= 980
    ? (o.overflow <= 0 && o.calVisible && o.cellOverflow === 0 && o.stackSpill === 0 && o.calW >= 280)
    : (o.overflow <= 0 && !o.calVisible);
  if (!ok) layoutIssues.push([w, o]);
  if (w === 1440 || w === 1024 || w === 390) console.log('  width ' + w + ': ' + JSON.stringify(o));
}
check('Calendar card fits 980–1440px (bars stay inside cells, no overflow); hidden with the sidebar below 980px and the page never scrolls sideways',
  layoutIssues.length === 0, JSON.stringify(layoutIssues));

// ---------- 8. Dark theme ----------
await setViewport(1440, 1000, false);
await ev(`localStorage.setItem('final-exam-schedule-theme', 'dark');`);
await reloadFixture(FIX);
let dark = await ev(`(() => {
  const b = document.querySelector('#calGrid .cal-bar[data-type="闭卷"]');
  const cell = document.querySelector('#calGrid .cal-cell[data-cal-date="2026-12-25"]');
  return { theme: document.documentElement.dataset.theme, barBg: getComputedStyle(b).backgroundColor, cellBg: getComputedStyle(cell).backgroundColor };
})()`);
check('Dark theme keeps solid fills for the stacked bars', dark.theme === 'dark' && dark.barBg !== 'rgb(255, 255, 255)' && dark.barBg !== 'rgba(0, 0, 0, 0)', JSON.stringify(dark));
await shot('calbars-desktop-dark.png');
await ev(`document.querySelector('#themeToggle').click()`);
await wait(200);
await shot('calbars-desktop-light.png');
await setViewport(390, 844, true);
await wait(300);
await shot('calbars-mobile-390.png');
await ev(`localStorage.setItem('final-exam-schedule-theme', 'light');`);

check('No console / runtime errors', errors.length === 0, JSON.stringify(errors));

await ev('localStorage.clear();');
await ev('location.reload();');
await wait(700);
const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(f => console.log('FAILED -> ' + f.name + ' :: ' + f.detail));
ws.close();
process.exit(failed.length ? 1 : 0);
