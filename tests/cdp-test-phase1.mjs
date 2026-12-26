import fs from 'node:fs';
import path from 'node:path';
import { createHarness, makeReloadSafeEv, testDateKey, TEST_NOW } from './harness.mjs';
const harness = createHarness();
await harness.ensureBrowser();
const OUT = harness.outDir();
const FILE_URL = harness.url();

const KEY = 'final-exam-schedule-v2';
const TODAY = testDateKey();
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
async function reloadClean(fixture) {
  if (fixture === undefined) await ev('localStorage.clear()');
  else await ev(`localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(JSON.stringify(fixture))})`);
  await ev('location.reload()');
  await wait(750);
}
async function setFile(selector, fileName) {
  const doc = await send('DOM.getDocument', { depth: -1 });
  const node = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector });
  await send('DOM.setFileInputFiles', { nodeId: node.nodeId, files: [path.join(OUT, fileName).replace(/\\/g, '/')] });
}
async function fillForm(exam) {
  await ev(`(() => {
    const set = (id, v) => { const el = document.querySelector(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
    set('#courseInput', ${JSON.stringify(exam.course)});
    set('#dateInput', ${JSON.stringify(exam.date)});
    set('#startInput', ${JSON.stringify(exam.start)});
    set('#endInput', ${JSON.stringify(exam.end || '')});
    set('#locationInput', ${JSON.stringify(exam.location)});
    document.querySelector('#formType button[data-value=' + ${JSON.stringify(JSON.stringify(exam.type || '闭卷'))} + ']').click();
  })()`);
}
const stateExpr = `(() => ({
  courses: [...document.querySelectorAll('.exam-course')].map(e => e.textContent),
  stored: JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) || '[]'),
  summary: document.querySelector('#resultSummary').textContent,
  toast: document.querySelector('#toastText').textContent,
  toastActionHidden: document.querySelector('#toastAction').hidden,
  toastActionText: document.querySelector('#toastAction').textContent,
  conflictOpen: document.querySelector('#conflictDialog').open,
  conflictTitle: document.querySelector('#conflictTitle').textContent,
  conflictDesc: document.querySelector('#conflictDesc').textContent,
  conflictBtn: document.querySelector('#confirmConflictBtn').textContent,
  backupOpen: document.querySelector('#backupDialog').open,
  backupDesc: document.querySelector('#backupDialogDesc').textContent,
  examOpen: document.querySelector('#examDialog').open
}))()`;

// Fixture files for import tests
fs.writeFileSync(path.join(OUT, 'backup-merge.json'), JSON.stringify({
  app: 'final-exam-schedule', version: 2, exportedAt: '2026-12-25T05:00:00.000Z',
  exams: [
    { id: 'dup-fin', course: '示例课程乙', datetime: '2027-01-07T19:00', endTime: '21:00', location: '示例楼 202', type: '闭卷', status: 'completed', manual: true, locked: false },
    { id: 'imp-a', course: '导入课程A', datetime: '2027-02-01T09:00', endTime: '11:00', location: '导入楼 101', type: '汇报' },
    { id: 'bad-1', course: '', datetime: '2027-02-02T09:00', location: 'x', type: '闭卷' },
    { id: 'sample-b', course: '导入课程B', datetime: '2027-02-03T14:00', endTime: '16:00', location: '导入楼 202', type: '开卷' }
  ]
}, null, 2));
fs.writeFileSync(path.join(OUT, 'backup-overwrite.json'), JSON.stringify({
  app: 'final-exam-schedule', version: 2,
  exams: [
    { id: 'ov-1', course: '覆盖课程一', datetime: '2026-01-01T09:00', endTime: '10:00', location: '旧楼 101', type: '闭卷', status: 'completed', locked: true, manual: false },
    { id: 'ov-2', course: '覆盖课程二', datetime: '2028-05-05T14:00', endTime: '16:00', location: '新楼 202', type: '开卷', status: 'pending', locked: false, manual: false }
  ]
}, null, 2));
fs.writeFileSync(path.join(OUT, 'backup-bad.json'), '{not valid json');
fs.writeFileSync(path.join(OUT, 'backup-empty.json'), JSON.stringify({ app: 'final-exam-schedule', version: 2, exams: [] }));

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

// ---------- 1. Footer present ----------
await reloadClean();
let s = await ev(stateExpr);
let footer = await ev(`(() => {
  const panel = document.querySelector('.tools-panel');
  const r = panel.getBoundingClientRect();
  const b1 = document.querySelector('#exportBackupBtn').getBoundingClientRect();
  const b2 = document.querySelector('#importBackupBtn').getBoundingClientRect();
  const group = document.querySelector('.tools-group[aria-labelledby="backupHeading"]');
  return { visible: r.width > 0 && r.height > 0, exportH: Math.round(b1.height), importH: Math.round(b2.height), title: group.querySelector('.tools-group-title').textContent, overflow: document.documentElement.scrollWidth - innerWidth };
})()`);
check('Tools panel holds the backup group with export/import actions',
  footer.visible && footer.exportH >= 44 && footer.importH >= 44 && footer.title === '备份与恢复' && footer.overflow <= 0, JSON.stringify(footer));

// ---------- 2. Export ----------
const exported = await ev(`(async () => {
  const origCreate = URL.createObjectURL;
  let captured = null;
  URL.createObjectURL = function (blob) { captured = blob; return origCreate.call(URL, blob); };
  const origClick = HTMLAnchorElement.prototype.click;
  let filename = '';
  HTMLAnchorElement.prototype.click = function () { filename = this.download; };
  document.querySelector('#exportBackupBtn').click();
  URL.createObjectURL = origCreate;
  HTMLAnchorElement.prototype.click = origClick;
  const text = captured ? await captured.text() : '';
  return { filename, text, toast: document.querySelector('#toastText').textContent };
})()`);
let parsedExport = null;
try { parsedExport = JSON.parse(exported.text); } catch (err) { parsedExport = null; }
check('Export downloads JSON backup with all exams and metadata',
  exported.filename === 'Exam-Schedule-备份-' + TODAY + '.json' && parsedExport && parsedExport.app === 'exam-schedule' &&
  parsedExport.version === 2 && Array.isArray(parsedExport.exams) && parsedExport.exams.length === 3 &&
  parsedExport.exams.every(e => typeof e.course === 'string' && typeof e.locked === 'boolean') &&
  exported.toast === '已导出备份（3 场考试）', JSON.stringify({ filename: exported.filename, app: parsedExport && parsedExport.app, count: parsedExport && parsedExport.exams.length }));

// ---------- 3. Import: merge ----------
await ev(`document.querySelector('#importBackupBtn').click()`);
await wait(120);
await setFile('#importBackupInput', 'backup-merge.json');
await wait(450);
s = await ev(stateExpr);
check('Import dialog previews valid/invalid counts',
  s.backupOpen && s.backupDesc.includes('备份文件包含 3 场考试（已忽略 1 条无效记录）') && s.backupDesc.includes('当前时间表有 3 场'), JSON.stringify({ open: s.backupOpen, desc: s.backupDesc }));
await shot('phase1-import-dialog.png');
await ev(`document.querySelector('#mergeBackupBtn').click()`);
await wait(450);
s = await ev(stateExpr);
const ids = s.stored.map(e => e.id);
const newA = s.stored.find(e => e.course === '导入课程A');
const newB = s.stored.find(e => e.course === '导入课程B');
check('Merge import adds unique exams, skips duplicate, reassigns id collision',
  s.stored.length === 5 && s.courses.length === 5 && !s.backupOpen &&
  newA && newA.datetime === '2027-02-01T09:00' && newB && newB.datetime === '2027-02-03T14:00' &&
  new Set(ids).size === ids.length && newB.id !== 'sample-b' &&
  s.toast === '已合并导入 2 场考试，跳过 1 场重复', JSON.stringify({ count: s.stored.length, ids, toast: s.toast }));

// Re-import same file -> all skipped
await ev(`document.querySelector('#importBackupBtn').click()`);
await wait(100);
await setFile('#importBackupInput', 'backup-merge.json');
await wait(450);
await ev(`document.querySelector('#mergeBackupBtn').click()`);
await wait(400);
s = await ev(stateExpr);
check('Repeated merge import skips all existing entries',
  s.stored.length === 5 && s.toast === '已合并导入 0 场考试，跳过 3 场重复', JSON.stringify({ count: s.stored.length, toast: s.toast }));

// Cancel path
await ev(`document.querySelector('#importBackupBtn').click()`);
await wait(100);
await setFile('#importBackupInput', 'backup-merge.json');
await wait(450);
await ev(`document.querySelector('#cancelBackupBtn').click()`);
await wait(300);
s = await ev(stateExpr);
check('Cancel in import dialog changes nothing', !s.backupOpen && s.stored.length === 5, JSON.stringify({ open: s.backupOpen, count: s.stored.length }));

// ---------- 4. Import: overwrite + preserved status ----------
await ev(`document.querySelector('#importBackupBtn').click()`);
await wait(100);
await setFile('#importBackupInput', 'backup-overwrite.json');
await wait(450);
s = await ev(stateExpr);
check('Overwrite preview counts backup vs current',
  s.backupOpen && s.backupDesc.includes('备份文件包含 2 场考试') && s.backupDesc.includes('当前时间表有 5 场'), s.backupDesc);
await ev(`document.querySelector('#overwriteBackupBtn').click()`);
await wait(450);
s = await ev(stateExpr);
const ov1 = s.stored.find(e => e.id === 'ov-1');
const ov2 = s.stored.find(e => e.id === 'ov-2');
check('Overwrite replaces all data and preserves locked/completed fields',
  s.stored.length === 2 && JSON.stringify(s.courses) === JSON.stringify(['覆盖课程一', '覆盖课程二']) &&
  !s.backupOpen && ov1 && ov1.status === 'completed' && ov1.locked === true &&
  ov2 && ov2.status === 'pending' && ov2.locked === false &&
  s.toast === '已用备份覆盖，共 2 场考试', JSON.stringify({ stored: s.stored, toast: s.toast }));

// ---------- 5. Import errors ----------
await reloadClean();
await ev(`document.querySelector('#importBackupBtn').click()`);
await wait(100);
await setFile('#importBackupInput', 'backup-bad.json');
await wait(350);
s = await ev(stateExpr);
check('Invalid JSON reports error and imports nothing', !s.backupOpen && s.courses.length === 3 && s.toast === '备份文件不是有效的 JSON，未导入任何数据', JSON.stringify({ open: s.backupOpen, toast: s.toast }));
await ev(`document.querySelector('#importBackupBtn').click()`);
await wait(100);
await setFile('#importBackupInput', 'backup-empty.json');
await wait(350);
s = await ev(stateExpr);
check('Backup with no valid exams reports error', !s.backupOpen && s.courses.length === 3 && s.toast === '备份文件里没有可导入的考试，未导入任何数据', JSON.stringify({ open: s.backupOpen, toast: s.toast }));

// ---------- 6. Undo delete ----------
await reloadClean();
await ev(`document.querySelector('.exam-card .delete-btn').click()`);
await new Promise(r => setTimeout(r, 280));
await wait(220);
let delOpened = await ev(`document.querySelector('#deleteDialog').open`);
let delDesc = await ev(`document.querySelector('#deleteDesc').textContent`);
check('Delete dialog mentions 5s undo', delOpened && delDesc.includes('可在 5 秒内撤销'), delDesc);
await ev(`document.querySelector('#confirmDeleteBtn').click()`);
await wait(350);
s = await ev(stateExpr);
check('Delete removes exam and shows undo action in toast',
  s.stored.length === 2 && !s.toastActionHidden && s.toastActionText === '撤销' && s.toast === '已删除《示例课程甲》', JSON.stringify({ count: s.stored.length, action: s.toastActionText, toast: s.toast }));
await shot('phase1-undo-toast.png');
await ev(`document.querySelector('#toastAction').click()`);
await wait(350);
s = await ev(stateExpr);
check('Undo restores deleted exam with same id and fields',
  s.stored.length === 3 && s.stored.some(e => e.id === 'sample-a' && e.datetime === '2027-01-05T19:00' && e.location === '示例楼 101') &&
  s.toast === '已撤销删除《示例课程甲》' && s.toastActionHidden, JSON.stringify({ count: s.stored.length, toast: s.toast, actionHidden: s.toastActionHidden }));

// Undo expires after 5s
await ev(`document.querySelector('.exam-card .delete-btn').click()`);
await new Promise(r => setTimeout(r, 280));
await wait(250);
await ev(`document.querySelector('#confirmDeleteBtn').click()`);
await wait(300);
await wait(5300);
s = await ev(stateExpr);
check('Undo action expires after 5 seconds', s.stored.length === 2 && s.toastActionHidden && s.toastActionText === '', JSON.stringify({ count: s.stored.length, actionHidden: s.toastActionHidden, text: s.toastActionText }));

// ---------- 7. Duplicate detection on add ----------
await reloadClean();
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(260);
await fillForm({ course: '示例课程乙', date: '2027-01-07', start: '19:00', end: '21:00', location: '示例楼 202', type: '闭卷' });
await ev(`document.querySelector('#examForm').requestSubmit()`);
await wait(320);
s = await ev(stateExpr);
check('Exact duplicate triggers duplicate dialog and keeps form open',
  s.conflictOpen && s.conflictTitle === '疑似重复的考试' && s.conflictDesc.includes('示例课程乙') && s.conflictDesc.includes('2027年1月7日 19:00–21:00') &&
  s.conflictBtn === '仍然添加' && s.examOpen && s.courses.length === 3, JSON.stringify({ title: s.conflictTitle, desc: s.conflictDesc, btn: s.conflictBtn, examOpen: s.examOpen, count: s.courses.length }));
await shot('phase1-duplicate-dialog.png');
await ev(`document.querySelector('#cancelConflictBtn').click()`);
await wait(280);
s = await ev(stateExpr);
check('Cancel duplicate returns to form without adding',
  !s.conflictOpen && s.examOpen && s.courses.length === 3 && (await ev(`document.querySelector('#courseInput').value`)) === '示例课程乙', JSON.stringify({ conflictOpen: s.conflictOpen, examOpen: s.examOpen, count: s.courses.length }));
await ev(`document.querySelector('#examForm').requestSubmit()`);
await wait(280);
await ev(`document.querySelector('#confirmConflictBtn').click()`);
await wait(500);
s = await ev(stateExpr);
check('Confirm duplicate adds the exam anyway',
  !s.conflictOpen && !s.examOpen && s.stored.length === 4 && s.courses.filter(c => c === '示例课程乙').length === 2 &&
  s.toast === '已添加《示例课程乙》', JSON.stringify({ count: s.stored.length, toast: s.toast }));

// ---------- 8. Overlap detection & boundary ----------
await reloadClean();
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(260);
await fillForm({ course: '时间重叠测试', date: '2027-01-07', start: '20:00', end: '22:00', location: '测试楼 101', type: '闭卷' });
await ev(`document.querySelector('#examForm').requestSubmit()`);
await wait(320);
s = await ev(stateExpr);
check('Overlapping exam triggers conflict dialog',
  s.conflictOpen && s.conflictTitle === '考试时间冲突' && s.conflictDesc.includes('示例课程乙') && s.conflictDesc.includes('2027年1月7日 19:00–21:00'), JSON.stringify({ title: s.conflictTitle, desc: s.conflictDesc }));
await ev(`document.querySelector('#confirmConflictBtn').click()`);
await wait(480);
s = await ev(stateExpr);
check('Confirm overlap adds exam', s.stored.length === 4 && !s.conflictOpen && s.toast === '已添加《时间重叠测试》', JSON.stringify({ count: s.stored.length, toast: s.toast }));

// Touching boundary 21:00 start after 19:00-21:00 should NOT conflict
await reloadClean();
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(260);
await fillForm({ course: '边界衔接考试', date: '2027-01-07', start: '21:00', end: '22:00', location: '测试楼 102', type: '闭卷' });
await ev(`document.querySelector('#examForm').requestSubmit()`);
await wait(420);
s = await ev(stateExpr);
check('Back-to-back exam (starts at previous end) adds without conflict',
  !s.conflictOpen && !s.examOpen && s.courses.length === 4 && s.toast === '已添加《边界衔接考试》', JSON.stringify({ conflictOpen: s.conflictOpen, count: s.courses.length, toast: s.toast }));

// Start inside another exam without endTime -> overlap
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(260);
await fillForm({ course: '无结束时间重叠', date: '2027-01-07', start: '19:30', end: '', location: '测试楼 103', type: '闭卷' });
await ev(`document.querySelector('#examForm').requestSubmit()`);
await wait(320);
s = await ev(stateExpr);
check('Start-only exam starting inside another exam is flagged as overlap',
  s.conflictOpen && s.conflictTitle === '考试时间冲突', JSON.stringify({ open: s.conflictOpen, title: s.conflictTitle }));
await ev(`document.querySelector('#cancelConflictBtn').click()`);
await wait(250);
await ev(`document.querySelector('#cancelAddBtn').click()`);
await wait(220);

// Edit self (same slot, different location) should not conflict with itself
await click('.exam-card[data-id="sample-b"] .edit-btn', 320);
await wait(300);
await ev(`(() => { const el = document.querySelector('#locationInput'); el.value = '示例楼 206'; document.querySelector('#examForm').requestSubmit(); })()`);
await wait(420);
s = await ev(stateExpr);
check('Editing an exam does not conflict with itself',
  !s.conflictOpen && !s.examOpen && s.stored.find(e => e.id === 'sample-b').location === '示例楼 206', JSON.stringify({ conflictOpen: s.conflictOpen, toast: s.toast }));

// Edit into overlap with another exam -> conflict dialog says 仍然保存
await click('.exam-card[data-id="sample-b"] .edit-btn', 320);
await wait(300);
await ev(`(() => {
  const set = (id, v) => { const el = document.querySelector(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
  set('#dateInput', '2027-01-08'); set('#startInput', '20:00'); set('#endInput', '22:00');
  document.querySelector('#examForm').requestSubmit();
})()`);
await wait(320);
s = await ev(stateExpr);
check('Editing into another exam slot flags overlap with save wording',
  s.conflictOpen && s.conflictTitle === '考试时间冲突' && s.conflictDesc.includes('示例课程丙') && s.conflictBtn === '仍然保存', JSON.stringify({ open: s.conflictOpen, desc: s.conflictDesc, btn: s.conflictBtn }));
await ev(`document.querySelector('#confirmConflictBtn').click()`);
await wait(450);
s = await ev(stateExpr);
check('Confirm overlap save applies the edit',
  !s.conflictOpen && s.stored.find(e => e.id === 'sample-b').datetime === '2027-01-08T20:00' && s.toast === '已保存《示例课程乙》', JSON.stringify({ toast: s.toast }));

// ---------- 9. Lock correction via rescheduling ----------
function pad(n) { return String(n).padStart(2, '0'); }
const y = TEST_NOW;
const yesterday = new Date(y.getFullYear(), y.getMonth(), y.getDate() - 1);
const yd = yesterday.getFullYear() + '-' + pad(yesterday.getMonth() + 1) + '-' + pad(yesterday.getDate());
await reloadClean([
  { id: 'locked-wrong', course: '误锁定考试', datetime: yd + 'T09:00', endTime: '11:00', location: '旧楼 101', type: '闭卷', status: 'completed', locked: true, manual: false }
]);
s = await ev(stateExpr);
check('Fixture starts locked', s.stored[0].locked === true && s.stored[0].status === 'completed', JSON.stringify(s.stored[0]));
await click('.edit-btn', 320);
await wait(300);
await ev(`(() => {
  const set = (id, v) => { const el = document.querySelector(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
  set('#dateInput', '2028-03-01'); set('#startInput', '09:00'); set('#endInput', '11:00');
  document.querySelector('#examForm').requestSubmit();
})()`);
await wait(500);
s = await ev(stateExpr);
check('Correcting lock to a future schedule unlocks and resets to 未完成',
  s.stored[0].locked === false && s.stored[0].status === 'pending' && s.stored[0].manual === false &&
  s.stored[0].datetime === '2028-03-01T09:00' && s.toast === '已保存《误锁定考试》，已按新时间恢复为未完成',
  JSON.stringify({ stored: s.stored[0], toast: s.toast }));

// Editing locked exam while staying in the past keeps it locked
await reloadClean([
  { id: 'locked-past', course: '仍过期考试', datetime: yd + 'T09:00', endTime: '11:00', location: '旧楼 102', type: '闭卷', status: 'completed', locked: true, manual: false }
]);
await click('.edit-btn', 320);
await wait(300);
await ev(`(() => { const el = document.querySelector('#endInput'); el.value = '12:00'; el.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#examForm').requestSubmit(); })()`);
await wait(480);
s = await ev(stateExpr);
check('Editing locked exam but deadline stays past keeps it locked',
  s.stored[0].locked === true && s.stored[0].status === 'completed' && s.stored[0].endTime === '12:00' && s.toast === '已保存《仍过期考试》',
  JSON.stringify({ stored: s.stored[0], toast: s.toast }));

// ---------- 10. Layout checks ----------
await reloadClean();
for (const w of [320, 390, 640, 980, 1440]) {
  await setViewport(w, 900, w < 700);
  const m = await ev(`(() => {
    const visible = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const small = [...document.querySelectorAll('button, a, input')].filter(visible).filter(el => !el.closest('dialog:not([open])')).map(el => { const r = el.getBoundingClientRect(); return { label: (el.getAttribute('aria-label') || el.textContent || el.id || el.tagName).trim().slice(0, 16), w: Math.round(r.width), h: Math.round(r.height) }; }).filter(x => x.w < 44 || x.h < 44);
    const footer = document.querySelector('.tools-panel').getBoundingClientRect();
    return { overflow: document.documentElement.scrollWidth - innerWidth, small, footerVisible: footer.width > 0 && footer.height > 0 };
  })()`);
  const sizeOk = w >= 700 || m.small.length === 0;
  check(`Layout fits at ${w}px with backup footer${w < 700 ? ' and >=44 targets' : ''}`, m.overflow <= 0 && m.footerVisible && sizeOk, JSON.stringify(m));
}
await setViewport(390, 844, true);
await reloadClean();
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(260);
await fillForm({ course: '移动端冲突', date: '2027-01-07', start: '19:00', end: '21:00', location: '移动楼 101', type: '闭卷' });
await ev(`document.querySelector('#examForm').requestSubmit()`);
await wait(320);
let mob = await ev(`(() => {
  const d = document.querySelector('#conflictDialog');
  const b = [...d.querySelectorAll('button')].map(x => Math.round(x.getBoundingClientRect().height));
  return { open: d.open, overflow: document.documentElement.scrollWidth - innerWidth, btnH: b, title: document.querySelector('#conflictTitle').textContent };
})()`);
check('Mobile 390 conflict dialog fits with >=44 targets', mob.open && mob.overflow <= 0 && mob.btnH.every(h => h >= 44), JSON.stringify(mob));
await shot('phase1-conflict-mobile.png');
await ev(`document.querySelector('#cancelConflictBtn').click()`);
await wait(200);
await ev(`document.querySelector('#cancelAddBtn').click()`);
await wait(200);

check('No console / runtime errors', errors.length === 0, JSON.stringify(errors));
const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(x => console.log('FAILED -> ' + x.name + ' :: ' + x.detail));
ws.close();
process.exit(failed.length ? 1 : 0);
