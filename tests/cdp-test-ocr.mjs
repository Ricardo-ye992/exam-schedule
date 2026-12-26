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
await wait(750);

async function setFile(selector, fileName) {
  const doc = await send('DOM.getDocument', { depth: -1 });
  const node = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector });
  await send('DOM.setFileInputFiles', { nodeId: node.nodeId, files: [path.join(OUT, fileName).replace(/\\/g, '/')] });
}
async function waitForOcr(maxMs = 90000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    const st = await ev(`({ status: document.querySelector('#ocrStatus').textContent, busy: document.querySelector('#ocrCancel').hidden, resultHidden: document.querySelector('#ocrResult').hidden })`);
    if (/识别完成|识别到 \d+ 场考试|未能从图片|识别失败|仅支持|不能超过/.test(st.status)) return st;
    await wait(400);
  }
  return { status: 'TIMEOUT', busy: false, resultHidden: true };
}
const formExpr = `(() => ({
  course: document.querySelector('#courseInput').value,
  date: document.querySelector('#dateInput').value,
  start: document.querySelector('#startInput').value,
  end: document.querySelector('#endInput').value,
  location: document.querySelector('#locationInput').value,
  type: document.querySelector('#formType button[aria-pressed="true"]').dataset.value,
  inferred: [...document.querySelectorAll('.field-group.is-inferred')].map(e => e.id),
  status: document.querySelector('#ocrStatus').textContent,
  ocrResult: document.querySelector('#ocrResult').textContent,
  preview: !document.querySelector('#ocrPreview').hidden,
  imgSrc: !!document.querySelector('#ocrImage').getAttribute('src')
}))()`;

// 1. Default add dialog has OCR entry, no engine loaded yet
await ev('localStorage.clear(); location.reload();');
await wait(700);
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(250);
let f = await ev(formExpr);
check('OCR entry present, engine not preloaded', f.preview === false && await ev('typeof window.Tesseract') === 'undefined', JSON.stringify(f));

// 2. Realistic exam notice -> full prefill
await setFile('#ocrFile', 'ocr-exam-1.png');
let st = await waitForOcr();
f = await ev(formExpr);
check('Notice 1 OCR prefill matches all 6 fields',
  /识别完成/.test(st.status) && f.course === '示例课程乙' && f.date === '2027-01-07' &&
  f.start === '19:00' && f.end === '21:00' && f.location === '示例楼202' && f.type === '闭卷' &&
  !/检测到多组考试时间/.test(f.ocrResult),
  JSON.stringify(f));
await shot('ocr-prefill-desktop.png');

// 3. Submit OCR-prefilled exam through existing flow
await ev(`document.querySelector('#examForm').requestSubmit()`);
await wait(320);
let conflict = await ev(`({
  open: document.querySelector('#conflictDialog').open,
  title: document.querySelector('#conflictTitle').textContent,
  desc: document.querySelector('#conflictDesc').textContent,
  btn: document.querySelector('#confirmConflictBtn').textContent,
  examStillOpen: document.querySelector('#examDialog').open
})`);
check('Duplicate OCR prefill triggers conflict dialog instead of silent duplicate',
  conflict.open && conflict.title === '疑似重复的考试' && conflict.desc.includes('示例课程乙') &&
  conflict.btn === '仍然添加' && conflict.examStillOpen, JSON.stringify(conflict));
await ev(`document.querySelector('#confirmConflictBtn').click()`);
await wait(420);
let added = await ev(`(() => ({
  courses: [...document.querySelectorAll('.exam-course')].map(e => e.textContent),
  summary: document.querySelector('#resultSummary').textContent,
  stored: JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) || '[]').length,
  dialogOpen: document.querySelector('#examDialog').open,
  toast: document.querySelector('#toastText').textContent
}))()`);
check('OCR-prefilled exam added via existing submit flow',
  added.courses.includes('示例课程乙') && added.stored === 4 && !added.dialogOpen && added.summary === '共 4 场考试',
  JSON.stringify(added));

// 4. Second notice with 开卷
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(220);
await setFile('#ocrFile', 'ocr-exam-2.png');
st = await waitForOcr();
f = await ev(formExpr);
check('Notice 2 OCR detects 开卷 and all fields',
  /识别完成/.test(st.status) && f.course === '示例课程丙' && f.date === '2027-01-08' &&
  f.start === '19:00' && f.end === '21:00' && f.location === '示例楼303' && f.type === '开卷',
  JSON.stringify(f));
await ev(`document.querySelector('#cancelAddBtn').click()`);
await wait(180);

// 5. Notice without explicit type -> default 闭卷 marked inferred
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(220);
await setFile('#ocrFile', 'ocr-exam-3.png');
st = await waitForOcr();
f = await ev(formExpr);
check('Missing exam type falls back to 闭卷 and is marked inferred',
  /识别完成/.test(st.status) && f.type === '闭卷' && f.inferred.includes('group-type') && f.location === '示例楼101',
  JSON.stringify(f));

// 6. Multiple exams detected -> confirm queue dialog (start from an empty schedule so nothing is a duplicate)
await ev(`localStorage.setItem(${JSON.stringify(KEY)}, '[]'); location.reload();`);
await wait(780);
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(300);
await setFile('#ocrFile', 'ocr-exam-multi.png');
st = await waitForOcr();
let mq = await ev(`(() => ({
  open: document.querySelector('#bulkDialog').open,
  title: document.querySelector('#bulkTitle').textContent,
  intro: document.querySelector('#bulkIntro').textContent,
  textHidden: document.querySelector('#bulkText').hidden,
  fileHidden: document.querySelector('#bulkFileRow').hidden,
  summary: document.querySelector('#bulkSummary').textContent,
  btn: document.querySelector('#bulkImportBtn').textContent,
  btnDisabled: document.querySelector('#bulkImportBtn').disabled,
  items: [...document.querySelectorAll('#bulkList .bulk-item')].map(li => ({ title: li.querySelector('.bulk-item-title').textContent.trim(), meta: li.querySelector('.bulk-item-meta').textContent.trim(), checked: li.querySelector('input') ? li.querySelector('input').checked : false, disabled: li.querySelector('input') ? li.querySelector('input').disabled : null }))
}))()`);
check('Multiple exams detected -> confirm queue dialog lists each exam',
  /识别到 2 场考试/.test(st.status) && mq.open && mq.title === '确认识别结果' && /多场考试/.test(mq.intro) &&
  mq.textHidden && mq.fileHidden && mq.items.length === 2 && mq.items.every(it => it.checked && !it.disabled) &&
  mq.summary === '识别到 2 场考试 · 已选 2 场' && mq.btn === '导入 2 项' && !mq.btnDisabled,
  JSON.stringify({ st: st.status, mq }));

const queueNames = mq.items.map(it => (it.title.split('重复，跳过').pop() || '').trim());
check('OCR queue holds the two exams from the image (示例课程乙, 示例课程丙)',
  queueNames[0] === '示例课程乙' && queueNames[1] === '示例课程丙' &&
  mq.items[0].meta.includes('2027年1月7日 19:00–21:00') && mq.items[0].meta.includes('示例楼202') &&
  mq.items[1].meta.includes('2027年1月8日 19:00–21:00') && mq.items[1].meta.includes('示例楼303') &&
  mq.items[0].meta.includes('2026-2027 秋') && mq.items[1].meta.includes('2026-2027 秋'),
  JSON.stringify({ names: queueNames, items: mq.items }));

await ev(`document.querySelectorAll('#bulkList input[data-bulk-index]')[1].click()`);
await wait(180);
let mqToggle = await ev(`({ summary: document.querySelector('#bulkSummary').textContent, btn: document.querySelector('#bulkImportBtn').textContent, disabled: document.querySelector('#bulkImportBtn').disabled, checked: [...document.querySelectorAll('#bulkList input[data-bulk-index]')].map(i => i.checked) })`);
check('Unchecking an item in the OCR queue updates the summary and import button',
  mqToggle.disabled === false && mqToggle.btn === '导入 1 项' && mqToggle.summary === '识别到 2 场考试 · 已选 1 场' && JSON.stringify(mqToggle.checked) === JSON.stringify([true, false]),
  JSON.stringify(mqToggle));
await ev(`document.querySelectorAll('#bulkList input[data-bulk-index]')[1].click()`);
await wait(180);
let mqBack = await ev(`({ summary: document.querySelector('#bulkSummary').textContent, btn: document.querySelector('#bulkImportBtn').textContent })`);
check('Re-checking restores the queue button', mqBack.summary === '识别到 2 场考试 · 已选 2 场' && mqBack.btn === '导入 2 项', JSON.stringify(mqBack));

// 6c. Confirm queue -> both exams added, every sheet closes
await ev(`document.querySelector('#bulkImportBtn').click()`);
await wait(560);
let mqAfter = await ev(`({
  bulkOpen: document.querySelector('#bulkDialog').open,
  examOpen: document.querySelector('#examDialog').open,
  count: JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) || '[]').length,
  courses: [...document.querySelectorAll('.exam-course')].map(e => e.textContent),
  summary: document.querySelector('#resultSummary').textContent,
  toast: document.querySelector('#toastText').textContent
})`);
check('Confirming the OCR queue imports both exams and closes every sheet',
  !mqAfter.bulkOpen && !mqAfter.examOpen && mqAfter.count === 2 && mqAfter.summary === '共 2 场考试' &&
  JSON.stringify(mqAfter.courses) === JSON.stringify(['示例课程乙', '示例课程丙']) &&
  mqAfter.toast === '已批量导入 2 场考试',
  JSON.stringify(mqAfter));

// 7. Reset / cancel cleanup
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(300);
await ev(`document.querySelector('#ocrReset').click()`);
await wait(140);
f = await ev(formExpr);
check('Remove image clears preview and inferred marks', !f.preview && !f.imgSrc && f.inferred.length === 0, JSON.stringify(f));
await ev(`document.querySelector('#cancelAddBtn').click()`);
await wait(180);

// 8. Unsupported file type error
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(200);
fs.writeFileSync(path.join(OUT, 'ocr-invalid.txt'), 'not an image');
await setFile('#ocrFile', 'ocr-invalid.txt');
st = await waitForOcr();
check('Unsupported file type gives clear error', /仅支持/.test(st.status), JSON.stringify(st));

// 9. Oversized file error
fs.writeFileSync(path.join(OUT, 'ocr-too-big.png'), Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(10 * 1024 * 1024)]));
await setFile('#ocrFile', 'ocr-too-big.png');
st = await waitForOcr();
check('Oversized file gives clear error', /不能超过 10 MB/.test(st.status), JSON.stringify(st));
await ev(`document.querySelector('#cancelAddBtn').click()`);
await wait(180);

// 10. Mobile 320/390 layout with OCR entry
for (const w of [320, 390, 700, 1440]) {
  await setViewport(w, 900, w < 700);
  await ev(`document.querySelector('#openAddBtn').click()`);
  await wait(180);
  const m = await ev(`(() => {
    const small = [...document.querySelectorAll('#examDialog button')].filter(e => e.offsetParent !== null).map(e => ({ t: e.textContent.trim().slice(0, 10), h: Math.round(e.getBoundingClientRect().height) })).filter(x => x.h < 44);
    return { overflow: document.documentElement.scrollWidth - innerWidth, small };
  })()`);
  check(`Dialog with OCR entry fits at ${w}px (no overflow, targets >=44)`, m.overflow <= 0 && m.small.length === 0, JSON.stringify(m));
  if (w === 390) await shot('ocr-dialog-mobile-390.png');
  await ev(`document.querySelector('#cancelAddBtn').click()`);
  await wait(150);
}

check('No console / runtime errors', errors.length === 0, JSON.stringify(errors));
const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(x => console.log('FAILED -> ' + x.name + ' :: ' + x.detail));
ws.close();
process.exit(failed.length ? 1 : 0);
