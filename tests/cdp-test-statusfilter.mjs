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
  await new Promise(r => setTimeout(r, 200));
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
await send('Page.navigate', { url: FILE_URL });
await new Promise(r => setTimeout(r, 750));

const snapExpr = `(() => ({
  courses: [...document.querySelectorAll('.exam-course')].map(e => e.textContent),
  summary: document.querySelector('#resultSummary').textContent,
  type: document.querySelector('#typeFilter button[aria-pressed="true"]').dataset.value,
  status: document.querySelector('#statusFilter button[aria-pressed="true"]').dataset.value,
  empty: !!document.querySelector('.empty-state'),
  overflow: document.documentElement.scrollWidth - innerWidth
}))()`;
async function clickSeg(id, value) {
  if (id === 'statusFilter') {
    await ev(`(() => { const p = document.querySelector('#filterPanel'); if (p.hidden) document.querySelector('#filterTrigger').click(); })()`);
    await new Promise(r => setTimeout(r, 90));
  }
  await ev(`document.querySelector('#${id} button[data-value=${JSON.stringify(value)}]').click()`);
  await new Promise(r => setTimeout(r, 90));
}
async function ensurePanelOpen() {
  await ev(`(() => { const p = document.querySelector('#filterPanel'); if (p.hidden) document.querySelector('#filterTrigger').click(); })()`);
  await new Promise(r => setTimeout(r, 110));
}
async function setSearch(value) {
  await ev(`(() => { const el = document.querySelector('#searchInput'); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await new Promise(r => setTimeout(r, 80));
}

// 1. Default unrestricted
await ev('localStorage.clear(); location.reload();');
await new Promise(r => setTimeout(r, 700));
let s = await ev(snapExpr);
check('Default status filter is 全部 (unrestricted)', s.status === '全部' && s.courses.length === 3 && s.summary === '共 3 场考试', JSON.stringify(s));
await shot('statusfilter-desktop-default.png');

// 2. Mixed fixture
await ev(`localStorage.setItem(${JSON.stringify(KEY)}, JSON.stringify([
  { id: 'e1', course: '示例课程甲', datetime: '2027-01-05T19:00', endTime: '21:00', location: '示例楼 101', type: '闭卷', status: 'completed', manual: true, locked: false },
  { id: 'e2', course: '示例课程乙', datetime: '2027-01-07T19:00', endTime: '21:00', location: '示例楼 202', type: '闭卷', status: 'pending', manual: false, locked: false },
  { id: 'e3', course: '示例课程丙', datetime: '2027-01-08T19:00', endTime: '21:00', location: '示例楼 303', type: '开卷', status: 'pending', manual: false, locked: false },
  { id: 'e4', course: '供应链管理实务', datetime: '2027-01-09T09:00', endTime: '11:00', location: '示例楼 207', type: '汇报', status: 'completed', manual: true, locked: false }
]))`);
await ev('location.reload()');
await new Promise(r => setTimeout(r, 700));

// 3. Status only
await clickSeg('statusFilter', '未完成');
s = await ev(snapExpr);
check('Status 未完成 shows only pending', JSON.stringify(s.courses) === JSON.stringify(['示例课程乙', '示例课程丙']) && s.summary === '找到 2 场考试 · 共 4 场', JSON.stringify(s));
await shot('statusfilter-pending.png');

await clickSeg('statusFilter', '已完成');
s = await ev(snapExpr);
check('Status 已完成 shows only completed', JSON.stringify(s.courses) === JSON.stringify(['示例课程甲', '供应链管理实务']) && s.summary === '找到 2 场考试 · 共 4 场', JSON.stringify(s));
await shot('statusfilter-completed.png');

// 4. Combined with type filter
await clickSeg('typeFilter', '闭卷');
s = await ev(snapExpr);
check('Status 已完成 + type 闭卷 intersects', JSON.stringify(s.courses) === JSON.stringify(['示例课程甲']) && s.summary === '找到 1 场考试 · 共 4 场', JSON.stringify(s));
await clickSeg('statusFilter', '未完成');
s = await ev(snapExpr);
check('Status 未完成 + type 闭卷 intersects', JSON.stringify(s.courses) === JSON.stringify(['示例课程乙']), JSON.stringify(s));

// 5. Combined with search
await clickSeg('typeFilter', '全部');
await setSearch('丙');
s = await ev(snapExpr);
check('Search 丙 + status 未完成', JSON.stringify(s.courses) === JSON.stringify(['示例课程丙']), JSON.stringify(s));
await clickSeg('statusFilter', '已完成');
s = await ev(snapExpr);
check('Search 丙 + status 已完成 -> empty state', s.courses.length === 0 && s.empty && s.summary === '找到 0 场考试 · 共 4 场', JSON.stringify(s));

// 6. All three conditions
await setSearch('乙');
await clickSeg('typeFilter', '闭卷');
await clickSeg('statusFilter', '未完成');
s = await ev(snapExpr);
check('Search + type + status 未完成 all apply', JSON.stringify(s.courses) === JSON.stringify(['示例课程乙']), JSON.stringify(s));
await clickSeg('statusFilter', '已完成');
s = await ev(snapExpr);
check('Search + type + status 已完成 -> empty', s.courses.length === 0 && s.empty, JSON.stringify(s));

// 7. Keyboard navigation on status filter (segment lives in the filter panel, so open it first)
await ensurePanelOpen();
await ev(`document.querySelector('#statusFilter button[data-value="已完成"]').focus()`);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
await new Promise(r => setTimeout(r, 330));
s = await ev(snapExpr);
check('ArrowLeft on status filter moves to 未完成', s.status === '未完成' && JSON.stringify(s.courses) === JSON.stringify(['示例课程乙']), JSON.stringify(s));

// 8. Reset filters via empty state button
await setSearch('不存在的课程');
s = await ev(snapExpr);
check('Empty state appears with active status filter', s.empty, JSON.stringify(s));
await ev(`document.querySelector('[data-action="reset-filters"]').click()`);
await new Promise(r => setTimeout(r, 100));
s = await ev(snapExpr);
check('Reset filters clears status too', s.status === '全部' && s.type === '全部' && s.courses.length === 4, JSON.stringify(s));

// 9. Manual status change while status filter active updates list
await clickSeg('statusFilter', '已完成');
await ev(`document.querySelector('.exam-card[data-id="e1"] .status-toggle').click()`);
await new Promise(r => setTimeout(r, 150));
s = await ev(snapExpr);
check('Manual status change refreshes filtered list', JSON.stringify(s.courses) === JSON.stringify(['供应链管理实务']), JSON.stringify(s));
await clickSeg('statusFilter', '全部');

// 10. Add / edit resets status filter
await clickSeg('statusFilter', '未完成');
await ev(`document.querySelector('#openAddBtn').click()`);
await new Promise(r => setTimeout(r, 260));
await ev(`(() => {
  document.querySelector('#courseInput').value = '新增测试课';
  document.querySelector('#dateInput').value = '2027-01-12';
  document.querySelector('#startInput').value = '14:00';
  document.querySelector('#endInput').value = '16:00';
  document.querySelector('#locationInput').value = '测试楼 301';
  document.querySelector('#examForm').requestSubmit();
})()`);
await new Promise(r => setTimeout(r, 430));
s = await ev(snapExpr);
check('Adding exam resets status filter to 全部', s.status === '全部' && s.courses.length === 5, JSON.stringify(s));

// 11. Locked exam respects status filter
await ev(`(() => {
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const day = now.getFullYear() + '-' + pad(now.getMonth()+1) + '-' + pad(now.getDate());
  const list = JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}));
  list.push({ id: 'locked-past', course: '已过期锁定考试', datetime: day + 'T00:00', endTime: '00:01', location: '旧楼 101', type: '闭卷' });
  localStorage.setItem(${JSON.stringify(KEY)}, JSON.stringify(list));
})()`);
await ev('location.reload()');
await new Promise(r => setTimeout(r, 700));
await clickSeg('statusFilter', '未完成');
s = await ev(snapExpr);
check('Locked completed exam hidden under 未完成', !s.courses.includes('已过期锁定考试') && s.courses.length === 4, JSON.stringify(s));
await clickSeg('statusFilter', '已完成');
s = await ev(snapExpr);
check('Locked completed exam shown under 已完成', s.courses.includes('已过期锁定考试'), JSON.stringify(s));
await clickSeg('statusFilter', '全部');

// 12. Thumb alignment and responsive layout
const alignExpr = `(() => {
  const el = document.querySelector('#statusFilter');
  const t = el.querySelector('.segmented-thumb').getBoundingClientRect();
  const b = el.querySelector('button[aria-pressed="true"]').getBoundingClientRect();
  return { dx: Math.round((t.x - b.x) * 10) / 10, dw: Math.round((t.width - b.width) * 10) / 10 };
})()`;
let alignIssues = [];
await ensurePanelOpen();
for (const w of [320, 360, 390, 520, 699, 700, 768, 980, 1440]) {
  await setViewport(w, 900, w < 700);
  const o = await ev(`Object.assign(${alignExpr}, { overflow: document.documentElement.scrollWidth - innerWidth })`);
  if (Math.abs(o.dx) > 1 || Math.abs(o.dw) > 1 || o.overflow > 0) alignIssues.push([w, o]);
}
check('Status filter thumb aligned and no overflow at 9 widths', alignIssues.length === 0, JSON.stringify(alignIssues));
await setViewport(390, 844, true);
await clickSeg('statusFilter', '已完成');
let m = await ev(`(() => {
  const visible = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const small = [...document.querySelectorAll('button, a, input')].filter(visible).filter(el => !el.closest('dialog:not([open])')).map(el => { const r = el.getBoundingClientRect(); return { label: (el.getAttribute('aria-label') || el.textContent || el.id || el.tagName).slice(0, 20), h: Math.round(r.height) }; }).filter(x => x.h < 44);
  return { overflow: document.documentElement.scrollWidth - innerWidth, small };
})()`);
check('Mobile 390 no overflow / targets >=44', m.overflow <= 0 && m.small.length === 0, JSON.stringify(m));
await shot('statusfilter-mobile-390.png');

check('No console / runtime errors', errors.length === 0, JSON.stringify(errors));
const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(f => console.log('FAILED -> ' + f.name + ' :: ' + f.detail));
ws.close();
process.exit(failed.length ? 1 : 0);
