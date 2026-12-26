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
  await wait(180);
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
  await wait(750);
}
async function selectTerm(value) {
  await ev(`(() => { const s = document.querySelector('#termSelect'); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await wait(220);
}
async function fillForm(exam) {
  await ev(`(() => {
    const set = (id, v) => { const el = document.querySelector(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
    set('#courseInput', ${JSON.stringify(exam.course)});
    set('#dateInput', ${JSON.stringify(exam.date)});
    set('#startInput', ${JSON.stringify(exam.start)});
    set('#endInput', ${JSON.stringify(exam.end || '')});
    set('#locationInput', ${JSON.stringify(exam.location)});
    const wantTerm = ${JSON.stringify(exam.term || '')};
    if (wantTerm !== '') {
      const tm = String(wantTerm).match(/^(\\d{4})-\\d{4}\\s*(.+)$/);
      if (tm) {
        const ty = document.querySelector('#termYear'), th = document.querySelector('#termHalf');
        ty.value = tm[1]; ty.dispatchEvent(new Event('change', { bubbles: true }));
        th.value = tm[2]; th.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    if (${JSON.stringify(exam.notes || '')} !== '') set('#notesInput', ${JSON.stringify(exam.notes || '')});
    document.querySelector('#formType button[data-value=' + ${JSON.stringify(JSON.stringify(exam.type || '闭卷'))} + ']').click();
  })()`);
}
const snapExpr = `(() => ({
  courses: [...document.querySelectorAll('.exam-course')].map(e => e.textContent),
  notes: [...document.querySelectorAll('.exam-card .exam-notes')].map(e => e.textContent.trim()),
  summary: document.querySelector('#resultSummary').textContent,
  chips: [...document.querySelectorAll('#activeChips [data-chip]')].map(e => e.dataset.chip + ':' + e.textContent.trim()),
  termBarGone: !document.querySelector('#termBar'),
  termValue: document.querySelector('#termSelect').value,
  termOptions: [...document.querySelectorAll('#termSelect option')].map(o => o.value),
  statsHidden: document.querySelector('#statsLine').hidden,
  statsText: document.querySelector('#statsLine').innerText.replace(/\\s+/g, ' ').trim(),
  calTitle: document.querySelector('#calTitle').textContent,
  legendText: document.querySelector('#legend').innerText.replace(/\\s+/g, ' ').trim(),
  printMeta: document.querySelector('#printMeta').textContent,
  stored: JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) || '[]'),
  toast: document.querySelector('#toastText').textContent,
  empty: !!document.querySelector('.empty-state')
}))()`;

const fixture = [
  { id: 't1', course: '秋季课程一', datetime: '2027-01-05T19:00', endTime: '21:00', location: 'A101', type: '闭卷', status: 'pending', locked: false, term: '2026-2027 秋', notes: '开卷可带资料' },
  { id: 't2', course: '秋季课程二', datetime: '2027-01-07T19:00', endTime: '21:00', location: 'A102', type: '开卷', status: 'completed', manual: true, locked: false, term: '2026-2027 秋', notes: '' },
  { id: 't3', course: '春季课程一', datetime: '2026-06-10T09:00', endTime: '11:00', location: 'B201', type: '汇报', status: 'completed', manual: false, locked: true, term: '2025-2026 春', notes: '' },
  { id: 't4', course: '未分学期课程', datetime: '2027-02-01T09:00', endTime: '11:00', location: 'C301', type: '闭卷', status: 'pending', locked: false, notes: '' }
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
await send('DOM.enable');
await setViewport(1440, 1000, false);
await send('Page.navigate', { url: FILE_URL });
await wait(800);

// ---------- 1. Notes & term in add / edit ----------
await reloadFixture();

// test-only helper: drive the 学年 / 秋季-春季 selects the way a user would
await ev(`window.__setTerm = function (term) {
  const m = String(term).match(/^(\d{4})-\d{4}\s*(.+)$/);
  if (!m) return;
  const y = document.querySelector('#termYear'), h = document.querySelector('#termHalf');
  y.value = m[1]; y.dispatchEvent(new Event('change', { bubbles: true }));
  h.value = m[2]; h.dispatchEvent(new Event('change', { bubbles: true }));
}`);
let s = await ev(snapExpr);
check('Default data seeds term options from built-in exams (old header term bar removed)',
  s.termBarGone && JSON.stringify(s.termOptions) === JSON.stringify(['全部', '2026-2027 秋']) && s.courses.length === 3 && s.termValue === '全部',
  JSON.stringify({ gone: s.termBarGone, options: s.termOptions }));
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(300);
let formFields = await ev(`({
  term: document.querySelector('#termInput').value,
  year: document.querySelector('#termYear').value,
  half: document.querySelector('#termHalf').value,
  yearOpts: [...document.querySelectorAll('#termYear option')].map(o => o.textContent),
  halfOpts: [...document.querySelectorAll('#termHalf option')].map(o => o.textContent),
  notes: document.querySelector('#notesInput').value,
  maxNotes: document.querySelector('#notesInput').getAttribute('maxlength'),
  required: document.querySelector('#termYear').required,
  ariaRequired: document.querySelector('#termYear').getAttribute('aria-required'),
  halfRequired: document.querySelector('#termHalf').required
})`);
check('Add form prefills term as 学年 + 秋季/春季 selects (required) and exposes optional notes field',
  formFields.term === '2026-2027 秋' && formFields.year === '2026' && formFields.half === '秋' &&
  formFields.yearOpts.includes('2026-2027') && formFields.yearOpts.includes('2025-2026') && JSON.stringify(formFields.halfOpts) === JSON.stringify(['秋季', '春季']) &&
  formFields.notes === '' && formFields.maxNotes === '100' && formFields.required === true && formFields.ariaRequired === 'true' && formFields.halfRequired === true,
  JSON.stringify(formFields));
await ev(`(() => { const y = document.querySelector('#termYear'); y.value = '2025'; y.dispatchEvent(new Event('change', { bubbles: true })); const h = document.querySelector('#termHalf'); h.value = '春'; h.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await wait(120);
let composed = await ev(`({ hidden: document.querySelector('#termInput').value, year: document.querySelector('#termYear').value, half: document.querySelector('#termHalf').value })`);
check('Choosing 2025-2026 + 春季 composes term 2025-2026 春', composed.hidden === '2025-2026 春' && composed.year === '2025' && composed.half === '春', JSON.stringify(composed));
await ev(`(() => { const y = document.querySelector('#termYear'); y.value = '2026'; y.dispatchEvent(new Event('change', { bubbles: true })); const h = document.querySelector('#termHalf'); h.value = '秋'; h.dispatchEvent(new Event('change', { bubbles: true })); })()`);
// a blank term value must block submission with an inline error (fill the rest so the term is the only invalid field)
await fillForm({ course: '备注测试课程', date: '2027-01-12', start: '14:00', end: '16:00', location: '测试楼 301', type: '闭卷', notes: '开卷可带教材、计算器' });
await ev(`(() => { const h = document.querySelector('#termHalf'); h.value = ''; h.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#examForm').requestSubmit(); })()`);
await wait(280);
const reqTerm = await ev(`({ open: document.querySelector('#examDialog').open, err: document.querySelector('#err-term').textContent.trim(), invalid: document.querySelector('#termHalf').getAttribute('aria-invalid'), active: document.activeElement?.id, cards: document.querySelectorAll('.exam-card').length })`);
check('Term is required: empty term blocks submit with inline error',
  reqTerm.open && reqTerm.err.includes('请填写学期') && reqTerm.invalid === 'true' && (reqTerm.active === 'termYear' || reqTerm.active === 'termHalf') && reqTerm.cards === 3, JSON.stringify(reqTerm));
await fillForm({ course: '备注测试课程', date: '2027-01-12', start: '14:00', end: '16:00', location: '测试楼 301', type: '闭卷', term: '2026-2027 秋', notes: '开卷可带教材、计算器' });
await ev(`document.querySelector('#examForm').requestSubmit()`);
await wait(520);
s = await ev(snapExpr);
const added = s.stored.find(e => e.course === '备注测试课程');
check('Adding exam stores term and notes and card shows notes',
  added && added.term === '2026-2027 秋' && added.notes === '开卷可带教材、计算器' &&
  s.notes.some(t => t.includes('开卷可带教材、计算器')) && s.termBarGone && s.termOptions.join('|') === '全部|2026-2027 秋' &&
  s.termValue === '全部' && s.chips.length === 0, JSON.stringify({ added, notes: s.notes, termOptions: s.termOptions }));

await clickByCourse('备注测试课程', '.edit-btn', 320);
let editPrefill = await ev(`({ term: document.querySelector('#termInput').value, notes: document.querySelector('#notesInput').value, title: document.querySelector('#dialogTitle').textContent })`);
check('Edit dialog prefills term and notes', editPrefill.term === '2026-2027 秋' && editPrefill.notes === '开卷可带教材、计算器' && editPrefill.title === '修改考试', JSON.stringify(editPrefill));
await ev(`(() => { const el = document.querySelector('#notesInput'); el.value = '只带黑色签字笔'; el.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#examForm').requestSubmit(); })()`);
await wait(520);
s = await ev(snapExpr);
check('Editing notes updates card and storage',
  s.notes.some(t => t.includes('只带黑色签字笔')) && !s.notes.some(t => t.includes('开卷可带教材')) &&
  s.stored.find(e => e.course === '备注测试课程').notes === '只带黑色签字笔', JSON.stringify({ notes: s.notes, stored: s.stored.find(e => e.course === '备注测试课程') }));

// blank notes -> no notes element on card
await reloadFixture();
check('Cards without notes render no notes row', (await ev(`document.querySelectorAll('.exam-card .exam-notes').length`)) === 0);

// ---------- 2. Term switcher & scoped views ----------
await reloadFixture(fixture);
s = await ev(snapExpr);
check('Term switcher appears with sorted options, default 全部',
  s.termBarGone && s.termValue === '全部' && JSON.stringify(s.termOptions) === JSON.stringify(['全部', '2026-2027 秋', '2026-2027 春', '2025-2026 春']) &&
  s.courses.length === 4 && s.summary === '共 4 场考试' && s.chips.length === 0, JSON.stringify({ opts: s.termOptions, summary: s.summary }));
await shot('phase3-term-bar.png');

await selectTerm('2026-2027 秋');
s = await ev(snapExpr);
check('Selecting term filters list, summary, chips and stats',
  JSON.stringify(s.courses) === JSON.stringify(['秋季课程一', '秋季课程二']) && s.summary === '找到 2 场考试 · 共 4 场' &&
  s.chips.length === 1 && s.chips[0].startsWith('term:') && s.chips[0].includes('2026-2027 秋') &&
  s.statsText.includes('已完成 1') && s.statsText.includes('未完成 1') && s.statsText.includes('闭卷 1') && s.statsText.includes('开卷 1') && s.statsText.includes('汇报 0'),
  JSON.stringify({ courses: s.courses, summary: s.summary, chips: s.chips, stats: s.statsText }));
check('Calendar and legend follow selected term (Jan 2027, 2 exams)',
  s.calTitle === '2027年1月' && s.legendText === '闭卷 1 开卷 1 汇报 0' &&
  (await ev(`[...document.querySelectorAll('#calGrid .has-exam')].map(b => b.dataset.calDate).join(',')`)) === '2027-01-05,2027-01-07',
  JSON.stringify({ cal: s.calTitle, legend: s.legendText }));

await selectTerm('2025-2026 春');
s = await ev(snapExpr);
check('Switching term moves calendar to that term and excludes untagged exams',
  JSON.stringify(s.courses) === JSON.stringify(['春季课程一']) && s.summary === '找到 1 场考试 · 共 4 场' &&
  s.calTitle === '2026年6月' && s.legendText === '闭卷 0 开卷 0 汇报 1' &&
  s.statsText.includes('已完成 1') && s.statsText.includes('未完成 0'), JSON.stringify({ courses: s.courses, cal: s.calTitle, legend: s.legendText, stats: s.statsText }));
await shot('phase3-term-filter.png');

await selectTerm('全部');
s = await ev(snapExpr);
check('Choosing 全部学期 restores all exams and clears term chip',
  s.courses.length === 4 && s.summary === '共 4 场考试' && s.chips.length === 0 && s.termValue === '全部', JSON.stringify({ courses: s.courses, summary: s.summary }));

// term chip removal
await selectTerm('2026-2027 秋');
await ev(`document.querySelector('#activeChips [data-chip="term"]').click()`);
await wait(220);
s = await ev(snapExpr);
check('Removing term chip resets term filter and refreshes views',
  s.termValue === '全部' && s.courses.length === 4 && s.chips.length === 0 && s.summary === '共 4 场考试' &&
  s.legendText === '闭卷 2 开卷 1 汇报 1', JSON.stringify({ term: s.termValue, courses: s.courses, legend: s.legendText }));

// empty state reset clears term
await selectTerm('2025-2026 春');
await ev(`document.querySelector('#typeFilter button[data-value="开卷"]').click()`);
await wait(200);
s = await ev(snapExpr);
check('Term + type with no match shows empty state', s.empty && s.courses.length === 0 && s.statsHidden === true, JSON.stringify({ empty: s.empty, statsHidden: s.statsHidden }));
await ev(`document.querySelector('[data-action="reset-filters"]').click()`);
await wait(250);
s = await ev(snapExpr);
check('Empty-state reset clears term, type and chips',
  s.termValue === '全部' && s.courses.length === 4 && s.chips.length === 0 && !s.empty, JSON.stringify({ term: s.termValue, courses: s.courses.length, chips: s.chips }));

// Add while term active prefills term
await selectTerm('2025-2026 春');
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(300);
check('Add dialog inherits active term', (await ev(`document.querySelector('#termInput').value`)) === '2025-2026 春');
await fillForm({ course: '春季新增', date: '2026-06-12', start: '09:00', end: '11:00', location: 'D101', type: '闭卷' });
await ev(`document.querySelector('#examForm').requestSubmit()`);
await wait(520);
s = await ev(snapExpr);
const springNew = s.stored.find(e => e.course === '春季新增');
check('Exam added under active term is tagged and filters reset to show all',
  springNew && springNew.term === '2025-2026 春' && s.termValue === '全部' && s.courses.length === 5 && s.summary === '共 5 场考试' && s.chips.length === 0,
  JSON.stringify({ term: springNew && springNew.term, value: s.termValue, count: s.courses.length }));

// Edit term changes: move untagged exam into 秋
await clickByCourse('未分学期课程', '.edit-btn', 320);
await ev(`(() => { const y = document.querySelector('#termYear'), h = document.querySelector('#termHalf'); y.value = '2026'; y.dispatchEvent(new Event('change', { bubbles: true })); h.value = '秋'; h.dispatchEvent(new Event('change', { bubbles: true })); const n = document.querySelector('#notesInput'); n.value = '补录学期'; n.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#examForm').requestSubmit(); })()`);
await wait(520);
await selectTerm('2026-2027 秋');
s = await ev(snapExpr);
check('Editing term moves exam into that term view and shows added notes',
  s.courses.includes('未分学期课程') && s.courses.length === 3 && s.notes.some(t => t.includes('补录学期')) &&
  s.stored.find(e => e.id === 't4').term === '2026-2027 秋', JSON.stringify({ courses: s.courses, notes: s.notes }));

// Adding an exam with a brand-new term creates its option; moving that only exam out removes it
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(300);
await fillForm({ course: '秋季课程', date: '2027-10-20', start: '09:00', end: '11:00', location: 'E101', type: '闭卷', term: '2027-2028 秋' });
await ev(`document.querySelector('#examForm').requestSubmit()`);
await wait(520);
s = await ev(snapExpr);
check('New term becomes available as soon as an exam uses it',
  s.termOptions.includes('2027-2028 秋') && s.termValue === '全部' && s.courses.length === 6,
  JSON.stringify({ options: s.termOptions, count: s.courses.length }));
await selectTerm('2027-2028 秋');
s = await ev(snapExpr);
check('Term with a single exam shows only that exam', JSON.stringify(s.courses) === JSON.stringify(['秋季课程']), JSON.stringify(s.courses));
await clickByCourse('秋季课程', '.edit-btn', 320);
await ev(`(() => { const y = document.querySelector('#termYear'), h = document.querySelector('#termHalf'); y.value = '2026'; y.dispatchEvent(new Event('change', { bubbles: true })); h.value = '秋'; h.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#examForm').requestSubmit(); })()`);
await wait(550);
s = await ev(snapExpr);
check('Editing away the last exam of a term removes its option and resets switcher',
  JSON.stringify(s.termOptions) === JSON.stringify(['全部', '2026-2027 秋', '2025-2026 春']) &&
  !s.termOptions.includes('2027-2028 秋') && s.termValue === '全部' && s.courses.length === 6,
  JSON.stringify({ options: s.termOptions, value: s.termValue, count: s.courses.length }));

// print meta with term + type filter
await selectTerm('2026-2027 秋');
s = await ev(snapExpr);
check('Print meta describes active term and visible count',
  s.printMeta.includes('学期：2026-2027 秋') && s.printMeta.includes('当前显示 4 场 / 共 6 场'), s.printMeta);
await selectTerm('全部');
await wait(150);
check('Print meta clears when no filters are active', (await ev(`document.querySelector('#printMeta').textContent`)) === '');

// ---------- 3. Print media ----------
await reloadFixture(fixture);
await selectTerm('2026-2027 秋');
await send('Emulation.setEmulatedMedia', { media: 'print' });
// card border-color has a 0.3s transition; wait for it to settle before sampling print colours
await wait(560);
const printed = await ev(`(() => {
  const cs = sel => getComputedStyle(document.querySelector(sel));
  const bar = document.querySelectorAll('.exam-card')[0];
  const bcs = getComputedStyle(bar);
  const notesEl = bar.querySelector('.exam-notes');
  const meta = document.querySelector('#printMeta');
  return {
    topbar: cs('.topbar').display,
    controls: cs('.controls').display,
    resultsBar: cs('.results-bar').display,
    stats: cs('.stats-line').display,
    footer: cs('.page-footer').display,
    sidebar: cs('.sidebar').display,
    filterPanel: cs('#filterPanel').display,
    toast: cs('.toast').display,
    actions: getComputedStyle(bar.querySelector('.card-actions')).display,
    foot: getComputedStyle(bar.querySelector('.exam-foot')).display,
    cardBg: bcs.backgroundColor,
    cardBorder: bcs.borderTopColor + ' ' + bcs.borderTopWidth,
    bodyBg: getComputedStyle(document.body).backgroundColor,
    titleColor: getComputedStyle(bar.querySelector('.exam-course')).color,
    badgeColor: getComputedStyle(bar.querySelector('.type-badge')).color,
    notesDisplay: notesEl ? getComputedStyle(notesEl).display : 'none',
    notesColor: notesEl ? getComputedStyle(notesEl).color : '',
    metaDisplay: getComputedStyle(meta).display,
    metaText: meta.textContent,
    cards: document.querySelectorAll('.exam-card').length
  };
})()`);
check('Print media hides chrome and switches to high-contrast paper layout',
  printed.topbar === 'none' && printed.controls === 'none' && printed.resultsBar === 'none' && printed.stats === 'none' &&
  printed.footer === 'none' && printed.sidebar === 'none' && printed.filterPanel === 'none' && printed.toast === 'none' &&
  printed.actions === 'none' && printed.foot === 'none' && printed.cards === 2 &&
  printed.cardBg === 'rgb(255, 255, 255)' && printed.bodyBg === 'rgb(255, 255, 255)' &&
  /^rgba?\((0|4), (0|4), (0|4)[,)]/.test(printed.cardBorder) && printed.cardBorder.endsWith('1px') &&
  printed.titleColor === 'rgb(0, 0, 0)' && printed.badgeColor === 'rgb(0, 0, 0)' &&
  printed.notesDisplay === 'flex' && printed.notesColor === 'rgb(0, 0, 0)' &&
  printed.metaDisplay === 'block' && printed.metaText.includes('学期：2026-2027 秋'),
  JSON.stringify(printed));
await shot('phase3-print-preview.png');
await send('Emulation.setEmulatedMedia', { media: '' });
await wait(200);
const screenAgain = await ev(`({ topbar: getComputedStyle(document.querySelector('.topbar')).display, footer: getComputedStyle(document.querySelector('.page-footer')).display, controls: getComputedStyle(document.querySelector('.controls')).display })`);
check('Leaving print media restores normal UI', screenAgain.topbar !== 'none' && screenAgain.footer !== 'none' && screenAgain.controls !== 'none', JSON.stringify(screenAgain));

// Print button triggers window.print
await ev(`window.__printed = 0; window.__origPrint = window.print; window.print = function () { window.__printed += 1; };`);
await ev(`document.querySelector('#printBtn').click()`);
await wait(120);
let printUi = await ev(`(() => {
  const btn = document.querySelector('#printBtn');
  const card = btn.closest('.tools-group');
  return { printed: window.__printed, title: card.querySelector('.tools-group-title').textContent, h: Math.round(btn.getBoundingClientRect().height), overflow: document.documentElement.scrollWidth - innerWidth };
})()`);
await ev(`window.print = window.__origPrint;`);
check('Print button lives in the tools panel print group and invokes printing', printUi.printed === 1 && printUi.title === '打印清单' && printUi.h === 44 && printUi.overflow <= 0, JSON.stringify(printUi));

// ---------- 4. Backup includes term & notes ----------
await reloadFixture(fixture);
const backup = await ev(`(async () => {
  const origCreate = URL.createObjectURL; let captured = null;
  URL.createObjectURL = function (blob) { captured = blob; return origCreate.call(URL, blob); };
  const origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {};
  document.querySelector('#exportBackupBtn').click();
  URL.createObjectURL = origCreate; HTMLAnchorElement.prototype.click = origClick;
  const text = captured ? await captured.text() : '';
  return text;
})()`);
let parsedBackup = null;
try { parsedBackup = JSON.parse(backup); } catch (err) { parsedBackup = null; }
const bx = parsedBackup ? parsedBackup.exams.find(e => e.id === 't1') : null;
const bx2 = parsedBackup ? parsedBackup.exams.find(e => e.id === 't4') : null;
check('Backup export keeps term and notes fields',
  bx && bx.term === '2026-2027 秋' && bx.notes === '开卷可带资料' && bx2 && bx2.term === '2026-2027 春' && bx2.notes === '',
  JSON.stringify({ bx, bx2 }));

// ---------- 5. Responsive ----------
await reloadFixture(fixture);
for (const w of [320, 390, 520, 640, 980, 1440]) {
  await setViewport(w, 900, w < 700);
  // 学期 selector now lives inside the filter panel: open it to measure the control.
  await ev(`document.querySelector('#filterTrigger').click()`);
  await wait(w < 700 ? 380 : 180);
  const m = await ev(`(() => {
    const visible = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const small = [...document.querySelectorAll('button, a, input, select')].filter(visible).filter(el => !el.closest('dialog:not([open])')).map(el => { const r = el.getBoundingClientRect(); return { label: (el.getAttribute('aria-label') || el.textContent || el.id || el.tagName).trim().slice(0, 16), w: Math.round(r.width), h: Math.round(r.height) }; }).filter(x => x.w < 44 || x.h < 44);
    const term = document.querySelector('#termSelect').getBoundingClientRect();
    return { overflow: document.documentElement.scrollWidth - innerWidth, small, panelOpen: !document.querySelector('#filterPanel').hidden, termW: Math.round(term.width), termH: Math.round(term.height), printedMeta: getComputedStyle(document.querySelector('#printMeta')).display, notes: document.querySelectorAll('.exam-notes').length };
  })()`);
  await ev(`document.querySelector('#filterDone').click()`);
  await wait(150);
  const sizeOk = w >= 700 || m.small.length === 0;
  check(`Layout with term filter & notes fits at ${w}px${w < 700 ? ' (targets >=44)' : ''}`,
    m.overflow <= 0 && m.panelOpen && m.termH >= 44 && m.notes >= 1 && m.printedMeta === 'none' && sizeOk, JSON.stringify(m));
}

await setViewport(320, 720, true);
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(300);
const dlg320 = await ev(`(() => {
  const grid = document.querySelector('.extra-grid');
  const small = [...document.querySelectorAll('#examDialog button, #examDialog input')].filter(el => el.offsetParent !== null).map(el => ({ id: el.id, h: Math.round(el.getBoundingClientRect().height), w: Math.round(el.getBoundingClientRect().width) })).filter(x => x.h < 44 || x.w < 44);
  return { cols: getComputedStyle(grid).gridTemplateColumns.split(' ').length, overflow: document.documentElement.scrollWidth - innerWidth, small, termH: Math.round(document.querySelector('#termYear').getBoundingClientRect().height), termHalfH: Math.round(document.querySelector('#termHalf').getBoundingClientRect().height), termW: Math.round(document.querySelector('#termYear').getBoundingClientRect().width), termHalfW: Math.round(document.querySelector('#termHalf').getBoundingClientRect().width), notesH: Math.round(document.querySelector('#notesInput').getBoundingClientRect().height) };
})()`);
check('Add form stacks term/notes at 320px with 48px inputs and no overflow',
  dlg320.cols === 1 && dlg320.overflow <= 0 && dlg320.small.length === 0 && dlg320.termH === 48 && dlg320.termHalfH === 48 && dlg320.termW >= 100 && dlg320.termHalfW >= 80 && dlg320.notesH === 48, JSON.stringify(dlg320));
await ev(`document.querySelector('.sheet-body').scrollTop = 9999`);
await wait(150);
await shot('phase3-form-mobile-320.png');
await setViewport(640, 800, false);
await wait(250);
const dlg640 = await ev(`(() => { const grid = document.querySelector('.extra-grid'); return { cols: getComputedStyle(grid).gridTemplateColumns.split(' ').length, overflow: document.documentElement.scrollWidth - innerWidth }; })()`);
check('Add form places term and notes side by side at 640px', dlg640.cols === 2 && dlg640.overflow <= 0, JSON.stringify(dlg640));
await shot('phase3-form-desktop-640.png');
await ev(`document.querySelector('#cancelAddBtn').click()`);
await wait(200);

// dark theme smoke
await setViewport(1280, 900, false);
await ev(`localStorage.setItem('final-exam-schedule-theme', 'dark'); location.reload();`);
await wait(750);
await selectTerm('2026-2027 秋');
await requestAnimationFrameShot('phase3-dark.png');
console.log('');

async function requestAnimationFrameShot(name) {
  await wait(150);
  await shot(name);
}

check('No console / runtime errors', errors.length === 0, JSON.stringify(errors));
const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(x => console.log('FAILED -> ' + x.name + ' :: ' + x.detail));
ws.close();
process.exit(failed.length ? 1 : 0);
