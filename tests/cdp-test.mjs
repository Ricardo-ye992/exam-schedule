// Baseline regression suite for Exam Schedule (rewritten from the original 6-sample-data test).
// Covers: default data, search, filter panel, calendar navigation, add/edit validation,
// delete + undo, mobile sheet, theming and structural accessibility.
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
async function setScheme(scheme) {
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  await wait(200);
}
async function shot(name, fullPage = false) {
  const params = { format: 'png', captureBeyondViewport: fullPage, fromSurface: true };
  if (fullPage) {
    const metrics = await send('Page.getLayoutMetrics');
    const size = metrics.cssContentSize;
    params.clip = { x: 0, y: 0, width: size.width, height: size.height, scale: 1 };
  }
  const res = await send('Page.captureScreenshot', params);
  fs.writeFileSync(path.join(OUT, name), Buffer.from(res.data, 'base64'));
}
const results = [];
function check(name, cond, detail = '') {
  results.push({ name, pass: !!cond, detail });
  console.log((cond ? 'PASS' : 'FAIL') + '  ' + name + (detail !== '' ? '  -> ' + detail : ''));
}
async function reload() {
  await ev('location.reload()');
  await wait(800);
}
async function setSearch(value) {
  await ev(`(() => { const el = document.querySelector('#searchInput'); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await wait(120);
}
const snap = () => ev(`(() => ({
  courses: [...document.querySelectorAll('.exam-course')].map(e => e.textContent),
  times: [...document.querySelectorAll('.exam-when time')].map(e => e.getAttribute('datetime')),
  summary: document.querySelector('#resultSummary').textContent,
  pageSummary: document.querySelector('#pageSummary').textContent,
  emptyTitle: document.querySelector('.empty-title')?.textContent || '',
  clearHidden: document.querySelector('#searchClear').hidden,
  chips: [...document.querySelectorAll('#activeChips [data-chip]')].map(e => e.dataset.chip),
  badgeHidden: document.querySelector('#filterBadge').hidden,
  panelOpen: !document.querySelector('#filterPanel').hidden,
  type: document.querySelector('#typeFilter button[aria-pressed="true"]').dataset.value,
  legend: document.querySelector('#legend').innerText.replace(/\\s+/g, ' ').trim(),
  calTitle: document.querySelector('#calTitle').textContent,
  nextCourse: document.querySelector('.next-course')?.textContent || '',
  countdown: document.querySelector('.countdown')?.textContent || '',
  toast: document.querySelector('#toastText').textContent,
  toastVisible: document.querySelector('#toast').classList.contains('is-visible'),
  toastAction: document.querySelector('#toastAction').hidden ? '' : document.querySelector('#toastAction').textContent,
  stored: JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) || '[]'),
  cards: document.querySelectorAll('.exam-card').length,
  active: document.activeElement?.id || '',
  overflow: document.documentElement.scrollWidth - innerWidth
}))()`);

async function click(sel, ms = 240) {
  await ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
  await new Promise(r => setTimeout(r, ms));
}
async function fillExam(exam) {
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
    document.querySelector('#formType button[data-value=' + ${JSON.stringify(JSON.stringify(exam.type || '闭卷'))} + ']').click();
  })()`);
  await wait(70);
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
await send('DOM.enable');
await setViewport(1440, 1000, false);
await setScheme('light');
await send('Page.navigate', { url: FILE_URL });
await wait(850);
await ev('localStorage.clear();');
await reload();

// ---------- 1. Fresh state: three real exams ----------
let s = await snap();
const title0 = await ev('document.title');
check('Fresh load shows the 3 real exams in chronological order',
  JSON.stringify(s.courses) === JSON.stringify(['示例课程甲', '示例课程乙', '示例课程丙']) &&
  JSON.stringify(s.times) === JSON.stringify(['2027-01-05T19:00', '2027-01-07T19:00', '2027-01-08T19:00']),
  JSON.stringify({ courses: s.courses, times: s.times }));
check('Summary, page range, legend and calendar reflect the defaults',
  s.summary === '共 3 场考试' && s.pageSummary === '3 场考试 · 2027年1月5日 – 1月8日' &&
  s.legend === '闭卷 2 开卷 1 汇报 0' && s.calTitle === '2027年1月',
  JSON.stringify({ summary: s.summary, page: s.pageSummary, legend: s.legend, cal: s.calTitle }));
check('Defaults carry the 2026-2027 秋 term and title keeps the Exam Schedule brand',
  s.stored.length === 0 && title0.startsWith('距《示例课程甲》') && title0.endsWith(' · Exam Schedule'),
  JSON.stringify({ title: title0 }));
check('Next-up card points at the earliest pending exam', s.nextCourse === '示例课程甲' && /天|小时|分钟|今天|明天/.test(s.countdown), `${s.nextCourse} / ${s.countdown}`);
const lightVals = await ev(`(() => { const cs = getComputedStyle(document.documentElement); const b = getComputedStyle(document.body); return { bg: b.backgroundColor, cell: cs.getPropertyValue('--bg-cell').trim(), accent: cs.getPropertyValue('--accent-fill').trim() }; })()`);
check('Light scheme tokens applied', lightVals.bg === 'rgb(242, 242, 247)' && lightVals.cell.trim() === '#ffffff' && lightVals.accent === '#5856d6', JSON.stringify(lightVals));
check('No horizontal overflow on desktop', s.overflow <= 0, String(s.overflow));
await shot('desktop-light.png', true);

// ---------- 2. Search ----------
await setSearch('乙');
s = await snap();
check('Search by course keyword', JSON.stringify(s.courses) === JSON.stringify(['示例课程乙']) && s.summary === '找到 1 场考试 · 共 3 场' && !s.clearHidden && s.chips.join() === 'query', JSON.stringify({ courses: s.courses, summary: s.summary }));

await setSearch('开卷');
s = await snap();
check('Search matches exam type (开卷)', JSON.stringify(s.courses) === JSON.stringify(['示例课程丙']), JSON.stringify(s.courses));

await setSearch('闭卷');
s = await snap();
check('Search matches exam type (闭卷 → 2)', s.courses.length === 2, JSON.stringify(s.courses));

await setSearch('丙 开卷');
s = await snap();
check('Multi-keyword search narrows to one exam', JSON.stringify(s.courses) === JSON.stringify(['示例课程丙']), JSON.stringify(s.courses));

await setSearch('不存在的课程');
s = await snap();
check('No-match search shows the empty state', s.courses.length === 0 && s.emptyTitle === '没有找到相关考试' && s.summary === '找到 0 场考试 · 共 3 场', JSON.stringify({ empty: s.emptyTitle, summary: s.summary }));
await ev(`document.querySelector('[data-action="reset-filters"]').click()`);
await wait(160);
s = await snap();
check('Empty-state reset clears the search', s.courses.length === 3 && s.summary === '共 3 场考试' && s.clearHidden === true && s.chips.length === 0, JSON.stringify({ courses: s.courses.length, summary: s.summary }));

await setSearch('甲');
await ev(`document.querySelector('#searchClear').click()`);
await wait(140);
s = await snap();
check('Clear-search button restores all exams', s.courses.length === 3 && s.clearHidden === true, JSON.stringify({ courses: s.courses.length, clearHidden: s.clearHidden }));

// ---------- 3. Filter panel ----------
const segHiddenWhenClosed = await ev(`getComputedStyle(document.querySelector('#filterPanel')).display === 'none' && document.querySelector('#typeFilter').closest('#filterPanel') !== null`);
check('Type/status/term filters are tucked inside the closed panel', segHiddenWhenClosed && s.panelOpen === false);

await ev(`document.querySelector('#filterTrigger').click()`);
await wait(200);
await ev(`document.querySelector('#typeFilter button[data-value="开卷"]').click()`);
await wait(200);
s = await snap();
check('Choosing 开卷 in the panel filters the list', s.panelOpen && s.type === '开卷' && JSON.stringify(s.courses) === JSON.stringify(['示例课程丙']) && s.badgeHidden === false, JSON.stringify({ courses: s.courses, type: s.type }));

await setSearch('闭卷');
s = await snap();
check('Search and type filter combine to an empty result', s.courses.length === 0 && s.emptyTitle === '没有找到相关考试' && s.chips.join() === 'query,type', JSON.stringify({ chips: s.chips, empty: s.emptyTitle }));
await setSearch('');
await ev(`document.querySelector('#typeFilter button[data-value="全部"]').click()`);
await wait(160);

await ev(`(() => { const b = document.querySelector('#typeFilter button[aria-pressed="true"]'); b.focus(); b.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); })()`);
await wait(200);
s = await snap();
check('Arrow keys move the segmented selection', s.type === '开卷' && JSON.stringify(s.courses) === JSON.stringify(['示例课程丙']), JSON.stringify({ type: s.type, courses: s.courses }));
await ev(`document.querySelector('#filterDone').click()`);
await wait(180);
s = await snap();
check('完成 dismisses the panel and returns focus to the trigger', !s.panelOpen && s.active === 'filterTrigger' && s.type === '开卷', JSON.stringify({ open: s.panelOpen, active: s.active }));
await ev(`document.querySelector('#filterTrigger').click()`);
await wait(180);
await ev(`document.querySelector('#filterClear').click()`);
await wait(200);
await ev(`document.querySelector('#filterDone').click()`);
await wait(180);
s = await snap();
check('重置 inside the panel clears every filter', s.type === '全部' && s.chips.length === 0 && s.badgeHidden && s.courses.length === 3, JSON.stringify({ type: s.type, summary: s.summary }));

// ---------- 4. Calendar navigation ----------
await ev(`document.querySelector('#calGrid button[data-cal-date="2027-01-07"]').click()`);
await wait(700);
s = await snap();
check('Clicking a calendar day jumps focus to that day heading', s.active === 'day-2027-01-07', s.active);
await shot('desktop-light-jump.png', false);
await ev(`window.scrollTo(0,0); document.querySelector('#calNext').click();`);
await wait(150);
check('Calendar next month', (await ev(`document.querySelector('#calTitle').textContent`)) === '2027年2月');
await ev(`document.querySelector('#calPrev').click();`);
await wait(150);
check('Calendar previous month', (await ev(`document.querySelector('#calTitle').textContent`)) === '2027年1月');

// ---------- 5. Add exam: validation + success ----------
await ev(`window.scrollTo(0,0); document.querySelector('#openAddBtn').click()`);
await wait(350);
let dlg = await ev(`({ open: document.querySelector('#examDialog').open, active: document.activeElement?.id, term: document.querySelector('#termInput').value, submit: document.querySelector('#dialogSubmit').textContent, title: document.querySelector('#dialogTitle').textContent })`);
check('Add dialog opens focused on the course field with add-mode copy', dlg.open && dlg.active === 'courseInput' && dlg.title === '添加考试' && dlg.submit === '添加' && dlg.term === '2026-2027 秋', JSON.stringify(dlg));

await ev(`document.querySelector('#examForm').requestSubmit()`);
await wait(180);
let errs = await ev(`({ messages: [...document.querySelectorAll('#examForm .field-group.has-error .field-error span')].map(e => e.textContent.trim()).filter(Boolean), active: document.activeElement?.id, invalid: document.querySelectorAll('#examForm [aria-invalid="true"]').length })`);
check('Empty form shows inline errors and focuses the first invalid field',
  errs.messages.includes('请填写课程名称') && errs.messages.includes('请选择考试日期') && errs.messages.includes('请选择开始时间') && errs.messages.includes('请填写考试地点') &&
  errs.active === 'courseInput' && errs.invalid === 4 && !errs.messages.includes('请填写学期'),
  JSON.stringify(errs));
await shot('desktop-light-add-errors.png', false);

// choose a date a few days from today so the exam stays upcoming regardless of when the suite runs
const addDate = await ev(`(() => { const d = new Date(); d.setDate(d.getDate() + 3); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })()`);
await fillExam({ course: '概率论与数理统计', date: addDate, start: '09:00', end: '08:00', location: '理学楼 204', type: '开卷' });
await ev(`document.querySelector('#examForm').requestSubmit()`);
await wait(180);
errs = await ev(`({ messages: [...document.querySelectorAll('#examForm .field-group.has-error .field-error span')].map(e => e.textContent.trim()).filter(Boolean), active: document.activeElement?.id, open: document.querySelector('#examDialog').open })`);
check('End-before-start is rejected on the end field', errs.messages.length === 1 && errs.messages[0] === '结束时间需晚于开始时间' && errs.active === 'endInput' && errs.open, JSON.stringify(errs));

await ev(`(() => { const el = document.querySelector('#endInput'); el.value = '10:30'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await ev(`document.querySelector('#examForm').requestSubmit()`);
await wait(620);
s = await snap();
const addedExam = s.stored.find(e => e.course === '概率论与数理统计');
check('Adding succeeds, closes the dialog and sorts the exam first',
  !(await ev(`document.querySelector('#examDialog').open`)) && s.courses[0] === '概率论与数理统计' && s.times[0] === addDate + 'T09:00' && s.cards === 4,
  JSON.stringify({ courses: s.courses, first: s.times[0], cards: s.cards }));
check('New exam keeps the prefilled term, type and end time',
  addedExam && addedExam.term === '2026-2027 秋' && addedExam.type === '开卷' && addedExam.endTime === '10:30' && addedExam.notes === '' && addedExam.status === 'pending',
  JSON.stringify(addedExam));
check('Summary, storage, next-up and toast update after adding',
  s.summary === '共 4 场考试' && s.stored.length === 4 && s.nextCourse === '概率论与数理统计' && s.countdown === '3 天后' && s.toast === '已添加《概率论与数理统计》',
  JSON.stringify({ summary: s.summary, next: s.nextCourse, countdown: s.countdown, toast: s.toast }));
check('Focus lands on the new day heading', s.active === 'day-' + addDate, s.active);
await shot('desktop-light-after-add.png', true);

await reload();
s = await snap();
check('Added exam persists after reload', s.cards === 4 && s.courses[0] === '概率论与数理统计' && s.stored.length === 4, JSON.stringify({ cards: s.cards, first: s.courses[0] }));

// ---------- 6. Delete + undo ----------
await click('.delete-btn', 280);
let del = await ev(`({ open: document.querySelector('#deleteDialog').open, desc: document.querySelector('#deleteDesc').textContent, active: document.activeElement?.id })`);
check('Delete confirmation names the exam and mentions undo', del.open && del.desc.includes('概率论与数理统计') && del.desc.includes('可在 5 秒内撤销') && del.active === 'cancelDeleteBtn', JSON.stringify(del));
await ev(`document.querySelector('#cancelDeleteBtn').click()`);
await wait(220);
s = await snap();
check('Cancelling delete keeps the exam', s.cards === 4 && !(await ev(`document.querySelector('#deleteDialog').open`)));

await click('.delete-btn', 280);
await ev(`document.querySelector('#confirmDeleteBtn').click()`);
await wait(520);
s = await snap();
check('Confirming delete removes the exam and offers undo',
  s.cards === 3 && s.summary === '共 3 场考试' && s.stored.length === 3 && s.toast === '已删除《概率论与数理统计》' && s.toastAction === '撤销' && s.nextCourse === '示例课程甲',
  JSON.stringify({ cards: s.cards, summary: s.summary, toast: s.toast, action: s.toastAction }));
await ev(`document.querySelector('#toastAction').click()`);
await wait(300);
s = await snap();
check('Undo restores the deleted exam in place', s.cards === 4 && s.courses[0] === '概率论与数理统计' && s.toast === '已撤销删除《概率论与数理统计》', JSON.stringify({ cards: s.cards, first: s.courses[0], toast: s.toast }));

await click('.delete-btn', 280);
await ev(`document.querySelector('#confirmDeleteBtn').click()`);
await wait(520);
await reload();
s = await snap();
check('Deletion persists after reload', s.cards === 3 && s.summary === '共 3 场考试', JSON.stringify({ cards: s.cards, summary: s.summary }));

// ---------- 7. Mobile (390) layout, add sheet, dark scheme ----------
await setViewport(390, 844, true);
await wait(250);
await ev('window.scrollTo(0, 0)');
await wait(220);
let mob = await ev(`(() => {
  const visible = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const small = [...document.querySelectorAll('button, a, input, select')].filter(visible).filter(el => !el.closest('dialog:not([open])') && !el.closest('[hidden]')).map(el => { const r = el.getBoundingClientRect(); return { label: (el.getAttribute('aria-label') || el.textContent || el.id || el.tagName).replace(/\\s+/g, ' ').trim().slice(0, 20), w: Math.round(r.width), h: Math.round(r.height) }; }).filter(x => x.w < 44 || x.h < 44);
  return {
    overflow: document.documentElement.scrollWidth - innerWidth,
    sidebar: getComputedStyle(document.querySelector('.sidebar')).display,
    topH: Math.round(document.querySelector('.topbar').getBoundingClientRect().height),
    small
  };
})()`);
check('Mobile 390: no overflow, sidebar hidden, all touch targets ≥44px',
  mob.overflow <= 0 && mob.sidebar === 'none' && mob.small.length === 0, JSON.stringify(mob));
await shot('mobile-light-top.png', false);

await ev(`window.scrollTo(0,0); document.querySelector('#openAddBtn').click()`);
await wait(450);
let msheet = await ev(`(() => {
  const r = document.querySelector('#examDialog .sheet').getBoundingClientRect();
  const add = document.querySelector('#openAddBtn').getBoundingClientRect();
  return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height), vh: innerHeight, right: Math.round(r.right), vw: innerWidth,
    addW: Math.round(add.width), addLabelShown: getComputedStyle(document.querySelector('#openAddBtn span')).display !== 'none' };
})()`);
check('Mobile add sheet fits the viewport and keeps a ≥44px add button',
  msheet.top >= 0 && msheet.bottom <= msheet.vh + 1 && msheet.right <= msheet.vw + 1 && msheet.addW >= 44 && msheet.addLabelShown === true, JSON.stringify(msheet));
await ev(`document.querySelector('#examForm').requestSubmit()`);
await wait(200);
let merrs = await ev(`(() => {
  const bad = [...document.querySelectorAll('#examForm .field-group.has-error')].map(g => { const r = g.getBoundingClientRect(); return { id: g.id, top: Math.round(r.top), bottom: Math.round(r.bottom) }; });
  const sheet = document.querySelector('#examDialog .sheet').getBoundingClientRect();
  return { bad: bad.length, active: document.activeElement?.id, sheetTop: Math.round(sheet.top), sheetBottom: Math.round(sheet.bottom), vh: innerHeight };
})()`);
check('Mobile form errors are shown inline and stay inside the sheet', merrs.bad === 4 && merrs.active === 'courseInput' && merrs.sheetBottom <= merrs.vh + 1, JSON.stringify(merrs));
await shot('mobile-light-add-errors.png', false);

await ev(`document.querySelector('#cancelAddBtn').click()`);
await wait(260);

// Escape closes the sheet
await ev(`window.scrollTo(0,0); document.querySelector('#openAddBtn').click()`);
await wait(300);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
await wait(280);
let esc = await ev(`({ open: document.querySelector('#examDialog').open, cls: document.documentElement.className })`);
check('Escape closes the add sheet and unlocks page scroll', esc.open === false && !esc.cls.includes('dialog-open'), JSON.stringify(esc));

await setScheme('dark');
await wait(300);
let darkMob = await ev(`(() => { const b = getComputedStyle(document.body); return { bg: b.backgroundColor, scheme: document.documentElement.dataset.theme }; })()`);
check('Dark scheme applies on mobile', darkMob.bg === 'rgb(0, 0, 0)' && darkMob.scheme === 'dark', JSON.stringify(darkMob));
await shot('mobile-dark-top.png', false);

await setViewport(1440, 1000, false);
await wait(300);
await ev(`window.scrollTo(0,0)`);
await wait(200);
await shot('desktop-dark.png', true);
await setScheme('light');
await wait(250);

// ---------- 8. Structural accessibility ----------
let a11y = await ev(`(() => {
  const visible = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const unnamedButtons = [...document.querySelectorAll('button')].filter(visible).filter(b => !b.textContent.trim() && !b.getAttribute('aria-label') && !b.closest('#filterPanel')).map(b => b.outerHTML.slice(0, 90));
  const inputs = [...document.querySelectorAll('input')].map(i => ({ id: i.id, type: i.type, label: i.labels && i.labels.length ? i.labels[0].textContent.trim() : (i.getAttribute('aria-label') || '') }));
  // hidden file pickers (backup / OCR / bulk) are proxy controls opened by a labelled button,
  // and #termInput is the hidden mirror of the labelled 学年 / 秋季或春季 selects
  const noLabelInputs = inputs.filter(i => !i.label && i.type !== 'file' && i.type !== 'hidden');
  const ids = [...document.querySelectorAll('[id]')].map(e => e.id);
  const dupIds = ids.filter((id, idx) => ids.indexOf(id) !== idx);
  return { unnamedButtons, noLabelInputs, dupIds, lang: document.documentElement.lang };
})()`);
check('All visible buttons have accessible names', a11y.unnamedButtons.length === 0, JSON.stringify(a11y.unnamedButtons));
check('All inputs are labelled', a11y.noLabelInputs.length === 0, JSON.stringify(a11y.noLabelInputs));
check('No duplicate element ids', a11y.dupIds.length === 0, JSON.stringify(a11y.dupIds));
check('Document language is zh-CN', a11y.lang === 'zh-CN', a11y.lang);

// ---------- 9. Reset to fresh defaults for the delivered file ----------
await ev('localStorage.clear();');
await reload();
s = await snap();
check('Final reset returns to the 3 seed exams', s.cards === 3 && s.summary === '共 3 场考试', JSON.stringify({ cards: s.cards, summary: s.summary }));
check('No console / runtime errors', consoleErrors.length === 0, JSON.stringify(consoleErrors));

const failed = results.filter(r => !r.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) { console.log('FAILED:'); failed.forEach(f => console.log(' - ' + f.name + ' :: ' + f.detail)); }
fs.writeFileSync(path.join(OUT, 'test-results.json'), JSON.stringify({ results, consoleErrors, a11y, mob, msheet, merrs }, null, 2));
ws.close();
process.exit(failed.length ? 1 : 0);
