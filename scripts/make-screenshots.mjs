// Generates the README screenshots in docs/screenshots/ from the shipped
// index.html + sample data, using a fixed clock so the images are reproducible.
//
//   node scripts/make-screenshots.mjs
//
// Requires a Chromium-based browser (same discovery rules as tests/harness.mjs:
// BROWSER_PATH overrides, CDP_ENDPOINT reuses a running DevTools endpoint).
import fs from 'node:fs';
import path from 'node:path';
import { createHarness } from '../tests/harness.mjs';

const harness = createHarness();
await harness.ensureBrowser();
const OUT = path.join(harness.root, 'docs', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

const KEY = 'final-exam-schedule-v2';
const THEME_KEY = 'final-exam-schedule-theme';
const CLOCK = new Date('2026-12-26T10:00:00+08:00'); // fixed "now" for reproducible images

const SAMPLE = [
  { id: 's1', course: '高等数学', datetime: '2027-01-05T09:00', endTime: '11:00', location: '示例楼 101', type: '闭卷', status: 'pending', manual: false, locked: false, term: '2026-2027 秋', notes: '可带计算器' },
  { id: 's2', course: '大学英语', datetime: '2027-01-05T14:30', endTime: '16:30', location: '示例楼 202', type: '闭卷', status: 'pending', manual: false, locked: false, term: '2026-2027 秋', notes: '' },
  { id: 's3', course: '市场营销策划', datetime: '2027-01-05T19:00', endTime: '21:00', location: '示例楼 303', type: '汇报', status: 'pending', manual: false, locked: false, term: '2026-2027 秋', notes: '小组展示，提前 15 分钟到场' },
  { id: 's4', course: '线性代数', datetime: '2027-01-07T09:00', endTime: '11:00', location: '示例楼 204', type: '闭卷', status: 'pending', manual: false, locked: false, term: '2026-2027 秋', notes: '' },
  { id: 's5', course: '经济学原理', datetime: '2027-01-07T14:00', endTime: '16:00', location: '示例楼 205', type: '开卷', status: 'pending', manual: false, locked: false, term: '2026-2027 秋', notes: '可带教材与笔记' },
  { id: 's6', course: '统计学', datetime: '2027-01-08T09:00', endTime: '11:00', location: '示例楼 206', type: '闭卷', status: 'pending', manual: false, locked: false, term: '2026-2027 秋', notes: '' },
  { id: 's7', course: '管理学基础', datetime: '2027-01-08T14:00', endTime: '16:00', location: '示例楼 207', type: '开卷', status: 'pending', manual: false, locked: false, term: '2026-2027 秋', notes: '' },
  { id: 's8', course: '会计学原理', datetime: '2027-01-11T09:00', endTime: '11:00', location: '示例楼 208', type: '闭卷', status: 'pending', manual: false, locked: false, term: '2026-2027 秋', notes: '' },
  { id: 's9', course: '供应链管理', datetime: '2027-01-12T14:00', endTime: '16:00', location: '示例楼 209', type: '开卷', status: 'pending', manual: false, locked: false, term: '2026-2027 秋', notes: '' },
  { id: 's10', course: '商业案例分析', datetime: '2027-01-12T19:00', endTime: '21:00', location: '示例楼 报告厅', type: '汇报', status: 'pending', manual: false, locked: false, term: '2026-2027 秋', notes: '' }
];

// Three new rows + one row that collides with the sample data so the preview
// shows both "可导入" rows and a "重复，跳过" row.
const BULK_TEXT = [
  '课程,日期,开始,结束,地点,类型,学期,备注',
  '概率论与数理统计,2027-01-13,09:00,11:00,示例楼 210,闭卷,2026-2027 秋,可带计算器',
  '大学语文,2027-01-14,14:00,16:00,示例楼 211,开卷,2026-2027 秋,',
  '组织行为学,2027-01-15,19:00,21:00,示例楼 212,汇报,2026-2027 秋,小组汇报',
  '高等数学,2027-01-05,09:00,11:00,示例楼 101,闭卷,2026-2027 秋,与现有安排重复'
].join('\n');

const wait = (ms) => new Promise(r => setTimeout(r, ms));

const list = await (await fetch(harness.endpoint() + '/json/list')).json();
const page = list.find(t => t.type === 'page');
if (!page) throw new Error('No page target found in the DevTools endpoint.');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

let seq = 0;
const pending = new Map();
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (!msg.id) return;
  const p = pending.get(msg.id);
  if (!p) return;
  pending.delete(msg.id);
  if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
};
function send(method, params = {}) {
  const id = ++seq;
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
}
async function ev(expression) {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
  return res.result.value;
}
async function setViewport(width, height, scale = 1.5, mobile = false) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile });
  await wait(300);
}
async function setClock() {
  await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Shanghai' });
  await ev(`(() => {
    const fixed = new Date(${JSON.stringify(CLOCK.toISOString())}).getTime();
    const RealDate = Date;
    function FakeDate(...args) {
      if (!(this instanceof FakeDate)) return new RealDate(fixed).toString();
      if (args.length === 0) return new RealDate(fixed);
      return new RealDate(...args);
    }
    FakeDate.prototype = RealDate.prototype;
    FakeDate.now = () => fixed;
    FakeDate.parse = RealDate.parse;
    FakeDate.UTC = RealDate.UTC;
    window.Date = FakeDate;
  })()`);
}
async function resetTheme(theme) {
  await ev(`localStorage.setItem(${JSON.stringify(THEME_KEY)}, ${JSON.stringify(theme)})`);
}
async function loadSample() {
  await ev(`localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(JSON.stringify(SAMPLE))})`);
  await ev('location.reload()');
  await wait(900);
  await setClock();
  await wait(350);
}
async function shot(name, { fullPage = false, clip = null } = {}) {
  const params = { format: 'png', fromSurface: true, captureBeyondViewport: fullPage };
  if (clip) params.clip = Object.assign({ scale: 1 }, clip);
  const res = await send('Page.captureScreenshot', params);
  fs.writeFileSync(path.join(OUT, name), Buffer.from(res.data, 'base64'));
  console.log('WROTE ' + name + '  (' + Math.round(res.data.length * 0.75 / 1024) + ' KB)');
}

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Shanghai' });
await setViewport(1440, 1000, 1.5, false);
await send('Page.navigate', { url: harness.url() });
await wait(900);
await setClock();

// 1) desktop light — calendar + timeline + first cards, viewport-sized hero image
await resetTheme('light');
await loadSample();
await setViewport(1440, 1040, 1.5, false);
await wait(400);
await shot('desktop-light.png');

// 2) desktop dark — same scene, dark theme
await ev(`localStorage.setItem(${JSON.stringify(THEME_KEY)}, 'dark')`);
await ev('location.reload()');
await wait(900);
await setClock();
await wait(400);
await shot('desktop-dark.png');

// 3) mobile 390 — narrow layout (calendar stacks above the list)
await ev(`localStorage.setItem(${JSON.stringify(THEME_KEY)}, 'light')`);
await ev('location.reload()');
await wait(900);
await setClock();
await setViewport(390, 844, 2, true);
await wait(450);
await shot('mobile-390.png');

// 4) filter panel open on desktop
await setViewport(1440, 1000, 1.5, false);
await ev('location.reload()');
await wait(900);
await setClock();
await wait(350);
await ev(`document.querySelector('#filterTrigger').click()`);
await wait(420);
await shot('filter-panel.png');
await ev(`document.querySelector('#filterClose').click()`);
await wait(300);

// 5) bulk import dialog with preview rows (entry: 添加考试 sheet → 批量导入 row)
await ev(`document.querySelector('#filterClear').click()`);
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(300);
await ev(`document.querySelector('#openBulkBtn').click()`);
await wait(420);
await ev(`(() => { const t = document.querySelector('#bulkText'); t.value = ${JSON.stringify(BULK_TEXT)}; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await wait(420);
await shot('bulk-import.png');
await ev(`document.querySelector('#cancelBulkBtn').click()`);
await wait(250);

// make sure the screenshot run leaves no stale theme in the shared browser
await ev(`localStorage.removeItem(${JSON.stringify(THEME_KEY)})`);
try { ws.close(); } catch (err) { /* already closed */ }
console.log('Done. Screenshots written to ' + OUT);
// The DevTools WebSocket keeps the event loop alive in some browser builds;
// exit explicitly once every image has been flushed to disk.
process.exit(0);
