import fs from 'node:fs';
import path from 'node:path';
import { createHarness, makeReloadSafeEv } from './harness.mjs';
const harness = createHarness();
await harness.ensureBrowser();
const OUT = harness.outDir();
const FILE_URL = harness.url();

const STORAGE_KEY = 'final-exam-schedule-v2';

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
const loaded = new Promise(resolve => {
  const handler = (e) => { const m = JSON.parse(e.data); if (m.method === 'Page.loadEventFired') { ws.removeEventListener('message', handler); resolve(); } };
  ws.addEventListener('message', handler);
});
await send('Page.navigate', { url: FILE_URL });
await loaded;
await ev('localStorage.clear(); location.reload();');
await new Promise(r => setTimeout(r, 700));


async function editExam(id) {
  await ev(`document.querySelector('.exam-card[data-id="${id}"] .edit-btn').click()`);
  await new Promise(r => setTimeout(r, 320));
}
// 1. Initial copy & edit buttons
let s = await ev(`(() => ({
  count: document.querySelectorAll('.exam-card').length,
  editBtns: [...document.querySelectorAll('.edit-btn')].map(b => ({ label: b.getAttribute('aria-label'), title: b.title, id: b.dataset.id })),
  deleteBtns: document.querySelectorAll('.delete-btn').length,
  title: document.querySelector('#dialogTitle').textContent,
  submit: document.querySelector('#dialogSubmit').textContent,
  intro: document.querySelector('#dialogIntro').textContent
}))()`);
check('Each exam has an edit button', s.count === 3 && s.editBtns.length === 3 && s.deleteBtns === 3, JSON.stringify(s.editBtns));
check('Edit button labels', s.editBtns[0].label === '修改考试：示例课程甲' && s.editBtns[0].title === '修改考试', JSON.stringify(s.editBtns[0]));
check('Initial add-mode copy unchanged', s.title === '添加考试' && s.submit === '添加' && s.intro === '填写后会自动按考试时间排入时间表，并保存在当前浏览器中。', JSON.stringify({ title: s.title, submit: s.submit, intro: s.intro }));
await shot('edit-desktop-light.png');

// 2. Open edit dialog on first exam
await ev(`document.querySelector('.exam-card[data-id="sample-a"] .edit-btn').click()`);
await new Promise(r => setTimeout(r, 380));
let d = await ev(`(() => ({
  open: document.querySelector('#examDialog').open,
  title: document.querySelector('#dialogTitle').textContent,
  submit: document.querySelector('#dialogSubmit').textContent,
  intro: document.querySelector('#dialogIntro').textContent,
  course: document.querySelector('#courseInput').value,
  date: document.querySelector('#dateInput').value,
  start: document.querySelector('#startInput').value,
  end: document.querySelector('#endInput').value,
  location: document.querySelector('#locationInput').value,
  type: document.querySelector('#formType button[aria-pressed="true"]').dataset.value,
  focused: document.activeElement === document.querySelector('#courseInput'),
  dialogOpenClass: document.documentElement.classList.contains('dialog-open')
}))()`);
check('Edit dialog opens prefilled', JSON.stringify(d) === JSON.stringify({
  open: true, title: '修改考试', submit: '保存',
  intro: '修改后会自动重新排序，并同步更新下一场考试与日历。',
  course: '示例课程甲', date: '2027-01-05', start: '19:00', end: '21:00',
  location: '示例楼 101', type: '闭卷', focused: true, dialogOpenClass: true
}), JSON.stringify(d));
await shot('edit-dialog-light.png');

// 3. Validation in edit mode
await ev(`(() => { const el = document.querySelector('#courseInput'); el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#examForm').requestSubmit(); })()`);
await new Promise(r => setTimeout(r, 120));
let v = await ev(`(() => ({
  open: document.querySelector('#examDialog').open,
  err: document.querySelector('#err-course span').textContent,
  invalid: document.querySelector('#courseInput').getAttribute('aria-invalid'),
  stored: localStorage.getItem(${JSON.stringify(STORAGE_KEY)})
}))()`);
check('Edit validation blocks invalid submit', v.open && v.err === '请填写课程名称' && v.invalid === 'true' && v.stored === null, JSON.stringify(v));

await ev(`(() => {
  document.querySelector('#courseInput').value = '示例课程甲';
  document.querySelector('#courseInput').dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('#endInput').value = '18:00';
  document.querySelector('#examForm').requestSubmit();
})()`);
await new Promise(r => setTimeout(r, 120));
let v2 = await ev(`({ open: document.querySelector('#examDialog').open, err: document.querySelector('#err-end span').textContent })`);
check('Edit validates end after start', v2.open && v2.err === '结束时间需晚于开始时间', JSON.stringify(v2));

// 4. Cancel edit leaves data unchanged
await ev(`document.querySelector('#cancelAddBtn').click()`);
await new Promise(r => setTimeout(r, 220));
let c = await ev(`({ open: document.querySelector('#examDialog').open, count: document.querySelectorAll('.exam-card').length, first: document.querySelector('.exam-course').textContent, dialogOpenClass: document.documentElement.classList.contains('dialog-open') })`);
check('Cancel edit preserves data', !c.open && c.count === 3 && c.first === '示例课程甲' && !c.dialogOpenClass, JSON.stringify(c));

// 5. Full edit: change every field + reorder + type change
await ev(`document.querySelector('.exam-card[data-id="sample-a"] .edit-btn').click()`);
await new Promise(r => setTimeout(r, 300));
await ev(`(() => {
  document.querySelector('#courseInput').value = '国际物流实务（修订）';
  document.querySelector('#dateInput').value = '2027-01-09';
  document.querySelector('#startInput').value = '14:30';
  document.querySelector('#endInput').value = '16:30';
  document.querySelector('#locationInput').value = '示例楼 207';
  document.querySelector('#formType button[data-value="汇报"]').click();
  document.querySelector('#examForm').requestSubmit();
})()`);
await new Promise(r => setTimeout(r, 550));
let e = await ev(`(() => ({
  open: document.querySelector('#examDialog').open,
  courses: [...document.querySelectorAll('.exam-course')].map(x => x.textContent),
  dates: [...document.querySelectorAll('.day-group')].map(x => x.dataset.date),
  cards: [...document.querySelectorAll('.exam-card')].map(x => ({
    course: x.querySelector('.exam-course').textContent,
    when: x.querySelector('.exam-when').innerText.replace(/\\s+/g, ' ').trim(),
    where: x.querySelector('.exam-where').innerText.replace(/\\s+/g, ' ').trim(),
    type: x.querySelector('.type-badge').textContent.trim(),
    id: x.dataset.id
  })),
  summary: document.querySelector('#pageSummary').textContent,
  result: document.querySelector('#resultSummary').textContent,
  next: document.querySelector('.next-course')?.textContent,
  legend: document.querySelector('#legend').innerText.replace(/\\s+/g, ' ').trim(),
  calButtons: [...document.querySelectorAll('#calGrid button')].map(b => b.dataset.calDate),
  toast: document.querySelector('#toastText').textContent,
  stored: JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)}) || '[]')
}))()`);
check('Edit dialog closed after save', !e.open, String(e.open));
check('Edited card shows all updated fields', JSON.stringify(e.cards[2]) === JSON.stringify({
  course: '国际物流实务（修订）',
  when: '考试时间： 2027年1月9日 14:30–16:30',
  where: '考试地点： 示例楼 207',
  type: '汇报',
  id: 'sample-a'
}), JSON.stringify(e.cards[2]));
check('Edited exam re-sorted chronologically', JSON.stringify(e.dates) === JSON.stringify(['2027-01-07', '2027-01-08', '2027-01-09']), JSON.stringify(e.dates));
check('Summary / next / legend / calendar updated', e.summary === '3 场考试 · 2027年1月7日 – 1月9日' && e.result === '共 3 场考试' && e.next === '示例课程乙' && e.legend === '闭卷 1 开卷 1 汇报 1' && JSON.stringify(e.calButtons) === JSON.stringify(['2027-01-07', '2027-01-08', '2027-01-09']), JSON.stringify({ summary: e.summary, result: e.result, next: e.next, legend: e.legend, cal: e.calButtons }));
check('Edit persisted with same id', e.stored.length === 3 && e.stored.find(x => x.id === 'sample-a').course === '国际物流实务（修订）' && e.stored.find(x => x.id === 'sample-a').type === '汇报', JSON.stringify(e.stored.find(x => x.id === 'sample-a')));
check('Save toast feedback', e.toast === '已保存《国际物流实务（修订）》', e.toast);
await shot('edit-after-save.png');

// 6. Esc close then add mode still clean
await ev(`document.querySelector('#openAddBtn').click()`);
await new Promise(r => setTimeout(r, 260));
let a = await ev(`({ title: document.querySelector('#dialogTitle').textContent, submit: document.querySelector('#dialogSubmit').textContent, intro: document.querySelector('#dialogIntro').textContent, course: document.querySelector('#courseInput').value, type: document.querySelector('#formType button[aria-pressed="true"]').dataset.value })`);
check('Add dialog resets to add-mode copy', a.title === '添加考试' && a.submit === '添加' && a.course === '' && a.type === '闭卷' && a.intro === '填写后会自动按考试时间排入时间表，并保存在当前浏览器中。', JSON.stringify(a));
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await new Promise(r => setTimeout(r, 220));
let esc = await ev(`({ open: document.querySelector('#examDialog').open, dialogOpenClass: document.documentElement.classList.contains('dialog-open') })`);
check('Escape closes edit/add dialog', !esc.open && !esc.dialogOpenClass, JSON.stringify(esc));

// 7. Edit while filtering resets filters and shows updated exam
await ev(`(() => {
  const el = document.querySelector('#searchInput'); el.value = '乙'; el.dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('#typeFilter button[data-value="闭卷"]').click();
})()`);
await new Promise(r => setTimeout(r, 150));
await editExam('sample-b');
await new Promise(r => setTimeout(r, 260));
await ev(`(() => {
  document.querySelector('#locationInput').value = '示例楼 206';
  document.querySelector('#examForm').requestSubmit();
})()`);
await new Promise(r => setTimeout(r, 450));
let f = await ev(`({ query: document.querySelector('#searchInput').value, active: document.querySelector('#typeFilter button[aria-pressed="true"]').dataset.value, count: document.querySelectorAll('.exam-card').length, where: [...document.querySelectorAll('.exam-where')].map(x => x.innerText.replace(/\\s+/g,' ').trim()) })`);
check('Edit while filtering resets filters', f.query === '' && f.active === '全部' && f.count === 3 && f.where[0].includes('示例楼 206'), JSON.stringify(f));

// 8. Dark mode edit dialog screenshot
await editExam('sample-c');
await setScheme('dark');
await new Promise(r => setTimeout(r, 320));
await shot('edit-dialog-dark.png');
await ev(`document.querySelector('#cancelAddBtn').click()`);
await setScheme('light');

// 9. Mobile layout & target sizes
await setViewport(320, 700, true);
await ev('window.scrollTo(0,0)');
await new Promise(r => setTimeout(r, 260));
let m320 = await ev(`(() => {
  const visible = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const small = [...document.querySelectorAll('button, a, input')].filter(visible).filter(el => !el.closest('dialog:not([open])')).map(el => { const r = el.getBoundingClientRect(); return { label: (el.getAttribute('aria-label') || el.textContent || el.id || el.tagName).slice(0, 20), w: Math.round(r.width), h: Math.round(r.height) }; }).filter(x => x.w < 44 || x.h < 44);
  return { overflow: document.documentElement.scrollWidth - innerWidth, small, editCount: document.querySelectorAll('.exam-card').length };
})()`);
check('Mobile 320 no overflow / targets >=44', m320.overflow <= 0 && m320.small.length === 0 && m320.editCount === 3, JSON.stringify(m320));
await shot('edit-mobile-320.png');

await setViewport(390, 844, true);
await new Promise(r => setTimeout(r, 260));
await editExam('sample-c');
await new Promise(r => setTimeout(r, 350));
await shot('edit-sheet-mobile-390.png');
await ev(`document.querySelector('#cancelAddBtn').click()`);

check('No console / runtime errors', errors.length === 0, JSON.stringify(errors));
const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(f => console.log('FAILED -> ' + f.name + ' :: ' + f.detail));
ws.close();
process.exit(failed.length ? 1 : 0);
