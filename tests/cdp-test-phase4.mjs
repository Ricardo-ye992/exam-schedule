import fs from 'node:fs';
import path from 'node:path';
import { createHarness, makeReloadSafeEv, testDateKey } from './harness.mjs';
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
  await wait(200);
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
async function openDetail(id) {
  await ev(`(() => { const b = [...document.querySelectorAll('.exam-card')].find(x => x.dataset.id === ${JSON.stringify(id)}); b.querySelector('.exam-bar-open').click(); })()`);
  await new Promise(r => setTimeout(r, 240));
}
async function editFromDetail(id) {
  await openDetail(id);
  await ev(`document.querySelector('#detailEditBtn').click()`);
  await new Promise(r => setTimeout(r, 300));
}
async function editFromDetailByCourse(course) {
  await ev(`(() => { const b = [...document.querySelectorAll('.exam-card')].find(x => x.querySelector('.exam-course').textContent === ${JSON.stringify(course)}); b.querySelector('.exam-bar-open').click(); })()`);
  await new Promise(r => setTimeout(r, 240));
  await ev(`document.querySelector('#detailEditBtn').click()`);
  await new Promise(r => setTimeout(r, 300));
}
async function reloadFixture(fixture) {
  if (fixture === undefined) await ev('localStorage.clear()');
  else await ev(`localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(JSON.stringify(fixture))})`);
  await ev('location.reload()');
  await wait(780);
}

// ---------- Fixture ----------
const BASE = [
  { id: 'f1', course: '示例课程甲', datetime: '2027-01-05T19:00', endTime: '21:00', location: '示例楼 101', type: '闭卷', status: 'pending', manual: false, locked: false, term: '2026-2027 秋', notes: '' },
  { id: 'f2', course: '示例课程乙', datetime: '2027-01-07T19:00', endTime: '21:00', location: '示例楼 202', type: '闭卷', status: 'completed', manual: true, locked: false, term: '2026-2027 秋', notes: '可带计算器' },
  { id: 'f3', course: '示例课程丙', datetime: '2027-01-08T19:00', endTime: '21:00', location: '示例楼 303', type: '开卷', status: 'pending', manual: false, locked: false, term: '2026-2027 秋', notes: '可带教材与笔记' },
  { id: 'f4', course: '市场营销策划', datetime: '2027-06-10T14:00', endTime: '16:00', location: '示例楼 204', type: '汇报', status: 'pending', manual: false, locked: false, term: '2026-2027 春', notes: '' },
  { id: 'f5', course: '战略管理', datetime: '2027-06-12T09:00', endTime: '11:00', location: '示例楼 205', type: '闭卷', status: 'completed', manual: false, locked: true, term: '2026-2027 春', notes: '' }
];

const snapExpr = `(() => ({
  courses: [...document.querySelectorAll('.exam-course')].map(e => e.textContent),
  summary: document.querySelector('#resultSummary').textContent,
  panelOpen: !document.querySelector('#filterPanel').hidden,
  expanded: document.querySelector('#filterTrigger').getAttribute('aria-expanded'),
  badgeHidden: document.querySelector('#filterBadge').hidden,
  badge: document.querySelector('#filterBadge').textContent,
  triggerLabel: document.querySelector('#filterTrigger').getAttribute('aria-label'),
  activeText: document.querySelector('#filterActive').textContent,
  term: document.querySelector('#termSelect').value,
  termOptions: [...document.querySelectorAll('#termSelect option')].map(o => o.value),
  type: document.querySelector('#typeFilter button[aria-pressed="true"]').dataset.value,
  status: document.querySelector('#statusFilter button[aria-pressed="true"]').dataset.value,
  chips: [...document.querySelectorAll('#activeChips [data-chip]')].map(e => e.dataset.chip + ':' + e.textContent.trim()),
  stats: document.querySelector('#statsLine').innerText.replace(/\\s+/g, ' ').trim(),
  statsHidden: document.querySelector('#statsLine').hidden,
  legend: document.querySelector('#legend').innerText.replace(/\\s+/g, ' ').trim(),
  calTitle: document.querySelector('#calTitle').textContent,
  calDays: [...document.querySelectorAll('#calGrid .has-exam')].map(b => b.dataset.calDate).join(','),
  printMeta: document.querySelector('#printMeta').textContent,
  focusId: document.activeElement?.id || '',
  focusText: (document.activeElement?.textContent || '').trim(),
  emptyTitle: document.querySelector('.empty-title')?.textContent || '',
  stored: JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) || '[]')
}))()`;
const snap = () => ev(snapExpr);

async function click(sel, ms = 140) {
  await ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
  await wait(ms);
}
async function selectTerm(value) {
  await ev(`(() => { const s = document.querySelector('#termSelect'); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await wait(220);
}
async function setSearch(value) {
  await ev(`(() => { const el = document.querySelector('#searchInput'); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await wait(160);
}
async function installDownloadStub() {
  await ev(`(() => {
    window.__dl = null; window.__blob = null; window.__blobType = '';
    URL.createObjectURL = function (b) { window.__blob = b; window.__blobType = b.type || ''; return 'blob:exam-schedule-test'; };
    URL.revokeObjectURL = function () {};
    HTMLAnchorElement.prototype.click = function () { window.__dl = { name: this.download, href: this.getAttribute('href') }; };
  })()`);
}
const setBulkText = async (text) => {
  await ev(`(() => { const t = document.querySelector('#bulkText'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await wait(240);
};
const bulkSnapExpr = `(() => ({
  open: document.querySelector('#bulkDialog').open,
  title: document.querySelector('#bulkTitle').textContent,
  intro: document.querySelector('#bulkIntro').textContent,
  summary: document.querySelector('#bulkSummary').textContent,
  btn: document.querySelector('#bulkImportBtn').textContent,
  btnDisabled: document.querySelector('#bulkImportBtn').disabled,
  textHidden: document.querySelector('#bulkText').hidden,
  fileHidden: document.querySelector('#bulkFileRow').hidden,
  textValue: document.querySelector('#bulkText').value,
  items: [...document.querySelectorAll('#bulkList .bulk-item')].map(li => ({
    cls: li.className,
    title: li.querySelector('.bulk-item-title').textContent.trim(),
    meta: li.querySelector('.bulk-item-meta') ? li.querySelector('.bulk-item-meta').textContent : '',
    checked: li.querySelector('input') ? li.querySelector('input').checked : null,
    disabled: li.querySelector('input') ? li.querySelector('input').disabled : null,
    index: li.querySelector('input') ? li.querySelector('input').dataset.bulkIndex : ''
  })),
  toast: document.querySelector('#toastText').textContent,
  courses: [...document.querySelectorAll('.exam-course')].map(e => e.textContent),
  summaryText: document.querySelector('#resultSummary').textContent,
  stored: JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) || '[]'),
  studyDialogOpen: document.querySelector('#examDialog').open,
  focusId: document.activeElement?.id || ''
}))()`;
const bulkSnap = () => ev(bulkSnapExpr);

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
await wait(850);

// ============================================================
// A. Naming: Exam Schedule everywhere users can see it
// ============================================================
await reloadFixture([]);
let brand = await ev(`({
  title: document.title,
  h1: document.querySelector('.page-title').textContent,
  hasEyebrow: !!document.querySelector('.page-head .eyebrow'),
  brand: document.querySelector('.brand-name').textContent,
  brandLabel: document.querySelector('.brand').getAttribute('aria-label'),
  brandHref: document.querySelector('.brand').getAttribute('href'),
  meta: document.querySelector('meta[name="description"]') ? document.querySelector('meta[name="description"]').content : ''
})`);
check('Empty schedule: tab title and top-bar brand keep Exam Schedule, page heading reads 我的考试安排',
  brand.title === 'Exam Schedule' && brand.h1 === '我的考试安排' && brand.hasEyebrow === false && brand.brand === 'Exam Schedule' &&
  brand.brandLabel.includes('Exam Schedule') && brand.brandHref === '#main',
  JSON.stringify(brand));

await reloadFixture(BASE);
let titleNow = await ev('document.title');
check('Title countdown keeps the Exam Schedule brand', / · Exam Schedule$/.test(titleNow) && titleNow.includes('示例课程甲'), titleNow);

// Backup export naming + payload
await installDownloadStub();
await click('#exportBackupBtn', 220);
const backupExport = await ev(`(async () => ({ dl: window.__dl, text: window.__blob ? await window.__blob.text() : '', toast: document.querySelector('#toastText').textContent }))()`);
let backupJson = null;
try { backupJson = JSON.parse(backupExport.text); } catch (err) { backupJson = null; }
check('Backup export uses Exam-Schedule filename and exam-schedule app id',
  backupExport.dl && backupExport.dl.name === 'Exam-Schedule-备份-' + TODAY + '.json' && backupJson && backupJson.app === 'exam-schedule' && backupJson.version === 2 &&
  backupJson.exams.length === 5 && backupJson.exams.find(e => e.id === 'f3').term === '2026-2027 秋' && backupJson.exams.find(e => e.id === 'f3').notes === '可带教材与笔记' &&
  backupExport.toast === '已导出备份（5 场考试）',
  JSON.stringify({ dl: backupExport.dl, app: backupJson && backupJson.app, count: backupJson && backupJson.exams.length }));

// ICS export naming + content
await installDownloadStub();
await click('#exportCalendarBtn', 220);
const icsExport = await ev(`(async () => ({ dl: window.__dl, type: window.__blobType, text: window.__blob ? await window.__blob.text() : '', toast: document.querySelector('#toastText').textContent }))()`);
const unfoldedIcs = icsExport.text.replace(/\r?\n[ \t]/g, '');
const veventCount = (unfoldedIcs.match(/BEGIN:VEVENT/g) || []).length;
check('Calendar export uses Exam-Schedule filename, PRODID, calendar name and UID domain',
  icsExport.dl && icsExport.dl.name === 'Exam-Schedule-日历-' + TODAY + '.ics' && icsExport.text.startsWith('BEGIN:VCALENDAR\r\n') && icsExport.text.endsWith('END:VCALENDAR\r\n') &&
  unfoldedIcs.includes('PRODID:-//Exam Schedule//CN') && unfoldedIcs.includes('X-WR-CALNAME:Exam Schedule') &&
  unfoldedIcs.includes('UID:f1@exam-schedule.local') && unfoldedIcs.includes('UID:f3@exam-schedule.local') && unfoldedIcs.includes('UID:f4@exam-schedule.local') &&
  veventCount === 3 && !unfoldedIcs.includes('UID:f2@') && !unfoldedIcs.includes('UID:f5@') &&
  icsExport.toast === '已导出日历文件（3 场考试，含提前提醒）',
  JSON.stringify({ dl: icsExport.dl, veventCount, toast: icsExport.toast }));

check('ICS description carries term and notes (folded safely)',
  unfoldedIcs.includes('学期：2026-2027 秋') && unfoldedIcs.includes('备注：可带教材与笔记') &&
  unfoldedIcs.includes('学期：2026-2027 春') && unfoldedIcs.includes('DESCRIPTION:考试类型：开卷\\n考试地点：示例楼 303\\n考试时间：2027年1月8日 19:00–21:00\\n学期：2026-2027 秋\\n备注：可带教材与笔记'),
  unfoldedIcs.slice(unfoldedIcs.indexOf('SUMMARY:【开卷】'), unfoldedIcs.indexOf('SUMMARY:【开卷】') + 260));

await reloadFixture([]);
await installDownloadStub();
await click('#exportCalendarBtn', 200);
const emptyExport = await ev(`({ dl: window.__dl, toast: document.querySelector('#toastText').textContent })`);
check('Empty schedule exports nothing and explains why', emptyExport.dl === null && emptyExport.toast === '没有未完成的考试可导出到日历', JSON.stringify(emptyExport));

// ============================================================
// B. Unified filter panel: term (hard category) + type + status
// ============================================================
await reloadFixture(BASE);
const layout = await ev(`({
  controlsKids: document.querySelector('.controls').children.length,
  typeInPanel: document.querySelector('#filterPanel').contains(document.querySelector('#typeFilter')),
  statusInPanel: document.querySelector('#filterPanel').contains(document.querySelector('#statusFilter')),
  termInPanel: document.querySelector('#filterPanel').contains(document.querySelector('#termSelect')),
  typeOutside: !!document.querySelector('#typeFilter') && !document.querySelector('#filterPanel').contains(document.querySelector('#typeFilter')),
  termBarGone: !document.querySelector('#termBar') && !document.querySelector('.term-bar'),
  groups: [...document.querySelectorAll('#filterPanel .filter-group')].map(g => g.querySelector('.filter-group-label').textContent),
  termLabel: document.querySelector('label[for="termSelect"]').textContent
})`);
check('Filter panel is the only home for 学期 / 考试类型 / 完成状态 (no term bar, no toolbar type segment)',
  layout.controlsKids === 2 && layout.typeInPanel && layout.statusInPanel && layout.termInPanel && !layout.typeOutside && layout.termBarGone &&
  JSON.stringify(layout.groups) === JSON.stringify(['学期', '考试类型', '完成状态']) && layout.termLabel === '学期', JSON.stringify(layout));

let s = await snap();
check('Default filter state: panel closed, term 全部学期 first, no badge, all 5 exams',
  !s.panelOpen && s.expanded === 'false' && s.badgeHidden && s.badge === '' && s.activeText === '未设置筛选条件' &&
  s.term === '全部' && JSON.stringify(s.termOptions) === JSON.stringify(['全部', '2026-2027 秋', '2026-2027 春']) &&
  s.type === '全部' && s.status === '全部' && s.chips.length === 0 && s.courses.length === 5 && s.summary === '共 5 场考试' &&
  s.stats.includes('已完成 2') && s.stats.includes('未完成 3') && s.stats.includes('闭卷 3') && s.stats.includes('开卷 1') && s.stats.includes('汇报 1') &&
  s.legend === '闭卷 3 开卷 1 汇报 1',
  JSON.stringify({ opts: s.termOptions, summary: s.summary, stats: s.stats, legend: s.legend }));

await click('#filterTrigger', 220);
s = await snap();
check('Opening the panel shows all three groups and focuses the active status segment',
  s.panelOpen && s.expanded === 'true' && s.focusText === '全部' && s.activeText === '未设置筛选条件', JSON.stringify({ open: s.panelOpen, focus: s.focusText }));

// term only
await selectTerm('2026-2027 秋');
s = await snap();
check('Term filter applies immediately, panel stays open, badge/active text/chips update',
  s.panelOpen && JSON.stringify(s.courses) === JSON.stringify(['示例课程甲', '示例课程乙', '示例课程丙']) &&
  s.summary === '找到 3 场考试 · 共 5 场' && !s.badgeHidden && s.badge === '1' &&
  s.triggerLabel === '筛选（已启用 1 项条件）' && s.activeText === '已选：2026-2027 秋' &&
  JSON.stringify(s.chips) === JSON.stringify(['term:2026-2027 秋']),
  JSON.stringify({ courses: s.courses, badge: s.badge, active: s.activeText, chips: s.chips }));
check('Term also scopes stats, legend, calendar and print meta',
  s.stats.includes('已完成 1') && s.stats.includes('未完成 2') && s.stats.includes('闭卷 2') && s.stats.includes('开卷 1') && s.stats.includes('汇报 0') &&
  s.legend === '闭卷 2 开卷 1 汇报 0' && s.calTitle === '2027年1月' && s.calDays === '2027-01-05,2027-01-07,2027-01-08' &&
  s.printMeta === '学期：2026-2027 秋 · 当前显示 3 场 / 共 5 场',
  JSON.stringify({ stats: s.stats, legend: s.legend, cal: s.calTitle, days: s.calDays, meta: s.printMeta }));

// term + type
await click('#typeFilter button[data-value="闭卷"]', 180);
s = await snap();
check('Term ∩ type narrows to 2 and keeps panel open',
  s.panelOpen && JSON.stringify(s.courses) === JSON.stringify(['示例课程甲', '示例课程乙']) &&
  s.summary === '找到 2 场考试 · 共 5 场' && s.badge === '2' && s.triggerLabel === '筛选（已启用 2 项条件）' &&
  s.activeText === '已选：2026-2027 秋 · 闭卷' && JSON.stringify(s.chips) === JSON.stringify(['term:2026-2027 秋', 'type:闭卷']) &&
  s.type === '闭卷' && s.stats.includes('已完成 1') && s.stats.includes('未完成 1'),
  JSON.stringify({ courses: s.courses, badge: s.badge, active: s.activeText, chips: s.chips }));

// term + type + status
await click('#statusFilter button[data-value="未完成"]', 180);
s = await snap();
check('Term ∩ type ∩ status narrows to 1 with badge 3',
  s.panelOpen && JSON.stringify(s.courses) === JSON.stringify(['示例课程甲']) &&
  s.summary === '找到 1 场考试 · 共 5 场' && s.badge === '3' && s.triggerLabel === '筛选（已启用 3 项条件）' &&
  s.activeText === '已选：2026-2027 秋 · 闭卷 · 未完成' &&
  JSON.stringify(s.chips) === JSON.stringify(['term:2026-2027 秋', 'type:闭卷', 'status:未完成']),
  JSON.stringify({ courses: s.courses, badge: s.badge, active: s.activeText, chips: s.chips }));
await shot('phase4-filter-panel-active.png');

// + search
await setSearch('财务');
s = await snap();
check('Search intersects with term, type and status (0 matches, chip added)',
  s.courses.length === 0 && s.emptyTitle === '没有找到相关考试' && s.summary === '找到 0 场考试 · 共 5 场' && s.chips.length === 4 &&
  JSON.stringify(s.chips) === JSON.stringify(['query:搜索：财务', 'term:2026-2027 秋', 'type:闭卷', 'status:未完成']) && s.statsHidden === true,
  JSON.stringify({ summary: s.summary, chips: s.chips, empty: s.emptyTitle }));
await click('#searchClear', 160);
s = await snap();
check('Clearing search restores the 3-condition result', JSON.stringify(s.courses) === JSON.stringify(['示例课程甲']) && s.chips.length === 3, JSON.stringify(s.courses));

// remove one chip (status)
await click('#activeChips [data-chip="status"]', 180);
s = await snap();
check('Removing status chip keeps term + type',
  s.status === '全部' && JSON.stringify(s.courses) === JSON.stringify(['示例课程甲', '示例课程乙']) &&
  s.summary === '找到 2 场考试 · 共 5 场' && s.badge === '2' && s.activeText === '已选：2026-2027 秋 · 闭卷' &&
  JSON.stringify(s.chips) === JSON.stringify(['term:2026-2027 秋', 'type:闭卷']),
  JSON.stringify({ status: s.status, courses: s.courses, chips: s.chips }));

// reset inside panel
await click('#filterTrigger', 200);
await click('#filterClear', 220);
s = await snap();
check('重置 clears term, type, status and search while keeping the panel open',
  s.panelOpen && s.badgeHidden && s.badge === '' && s.triggerLabel === '筛选' && s.activeText === '未设置筛选条件' &&
  s.chips.length === 0 && s.term === '全部' && s.type === '全部' && s.status === '全部' &&
  s.courses.length === 5 && s.summary === '共 5 场考试' && s.legend === '闭卷 3 开卷 1 汇报 1' &&
  s.printMeta === '',
  JSON.stringify({ open: s.panelOpen, active: s.activeText, summary: s.summary }));

// 完成 closes + focus
await selectTerm('2026-2027 春');
await click('#typeFilter button[data-value="汇报"]', 180);
await click('#filterDone', 200);
s = await snap();
check('完成 closes the panel, restores focus to trigger and keeps the chosen filters',
  !s.panelOpen && s.expanded === 'false' && s.focusId === 'filterTrigger' &&
  JSON.stringify(s.courses) === JSON.stringify(['市场营销策划']) && s.badge === '2' && s.activeText === '已选：2026-2027 春 · 汇报' &&
  s.calTitle === '2027年6月' && s.calDays === '2027-06-10,2027-06-12' && s.legend === '闭卷 1 开卷 0 汇报 1',
  JSON.stringify({ open: s.panelOpen, focus: s.focusId, courses: s.courses, cal: s.calTitle }));

// Escape closes
await click('#filterTrigger', 200);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await wait(180);
s = await snap();
check('Escape closes the panel and returns focus without clearing filters',
  !s.panelOpen && s.focusId === 'filterTrigger' && s.badge === '2' && JSON.stringify(s.courses) === JSON.stringify(['市场营销策划']), JSON.stringify({ open: s.panelOpen, focus: s.focusId }));

// outside click closes
await click('#filterTrigger', 200);
await click('.page-title', 180);
s = await snap();
check('Clicking outside closes the panel', !s.panelOpen && s.expanded === 'false' && s.badge === '2', JSON.stringify({ open: s.panelOpen }));

// keyboard arrows across type segmented (inside panel)
await click('#filterTrigger', 200);
await click('#filterClear', 220);
await ev(`document.querySelector('#typeFilter button[data-value="全部"]').focus()`);
const key = async (k, code, vk) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk }); await wait(190); return snap(); };
s = await key('ArrowRight', 'ArrowRight', 39);
check('Type segment: ArrowRight moves 全部 → 开卷 and applies immediately', s.type === '开卷' && JSON.stringify(s.courses) === JSON.stringify(['示例课程丙']) && s.badge === '1', JSON.stringify({ type: s.type, courses: s.courses }));
s = await key('ArrowRight', 'ArrowRight', 39);
check('Type segment: ArrowRight moves 开卷 → 闭卷', s.type === '闭卷' && JSON.stringify(s.courses) === JSON.stringify(['示例课程甲', '示例课程乙', '战略管理']), JSON.stringify({ type: s.type, courses: s.courses }));
s = await key('End', 'End', 35);
check('Type segment: End jumps to 汇报', s.type === '汇报' && JSON.stringify(s.courses) === JSON.stringify(['市场营销策划']), JSON.stringify({ type: s.type, courses: s.courses }));
s = await key('Home', 'Home', 36);
check('Type segment: Home returns to 全部 and clears badge', s.type === '全部' && s.courses.length === 5 && s.badgeHidden, JSON.stringify({ type: s.type, badgeHidden: s.badgeHidden }));
await click('#filterClose', 160);

// ============================================================
// C. Term as a hard category: required on forms, inferred for legacy data
// ============================================================
await reloadFixture([]);
await click('#openAddBtn', 320);
let addForm = await ev(`({
  open: document.querySelector('#examDialog').open,
  term: document.querySelector('#termInput').value,
  year: document.querySelector('#termYear').value,
  half: document.querySelector('#termHalf').value,
  halfLabel: document.querySelector('#termHalf').selectedOptions[0] ? document.querySelector('#termHalf').selectedOptions[0].textContent : '',
  yearLabel: document.querySelector('#termYear').selectedOptions[0] ? document.querySelector('#termYear').selectedOptions[0].textContent : '',
  yearCount: document.querySelectorAll('#termYear option').length,
  halfOpts: [...document.querySelectorAll('#termHalf option')].map(o => o.textContent),
  required: document.querySelector('#termYear').required && document.querySelector('#termHalf').required,
  ariaRequired: document.querySelector('#termYear').getAttribute('aria-required'),
  hasErrorEl: !!document.querySelector('#err-term'),
  noFreeText: !document.querySelector('#termList') && document.querySelector('#termInput').type === 'hidden'
})`);
check('Add dialog prefills 学年 + 秋季/春季 selects (required, no free-text term box)',
  addForm.open && addForm.term === '2026-2027 秋' && addForm.year === '2026' && addForm.half === '秋' &&
  addForm.yearLabel === '2026-2027' && addForm.halfLabel === '秋季' && addForm.yearCount >= 7 &&
  JSON.stringify(addForm.halfOpts) === JSON.stringify(['秋季', '春季']) &&
  addForm.required && addForm.ariaRequired === 'true' && addForm.hasErrorEl && addForm.noFreeText, JSON.stringify(addForm));

// changing the two selects updates the stored term both ways
await ev(`(() => { const y = document.querySelector('#termYear'); y.value = '2025'; y.dispatchEvent(new Event('change', { bubbles: true })); const h = document.querySelector('#termHalf'); h.value = '春'; h.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await wait(120);
let sw = await ev(`({ term: document.querySelector('#termInput').value, quarter: document.querySelector('#termYear').selectedOptions[0].textContent + ' ' + document.querySelector('#termHalf').selectedOptions[0].textContent })`);
check('Selecting 2025-2026 + 春季 shows 2025-2026 春季 and stores 2025-2026 春',
  sw.term === '2025-2026 春' && sw.quarter === '2025-2026 春季', JSON.stringify(sw));
await ev(`(() => { const y = document.querySelector('#termYear'); y.value = '2026'; y.dispatchEvent(new Event('change', { bubbles: true })); const h = document.querySelector('#termHalf'); h.value = '秋'; h.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await wait(100);

await ev(`(() => {
  const set = (id, v) => { const el = document.querySelector(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
  set('#courseInput', '学期必填测试'); set('#dateInput', '2027-01-20'); set('#startInput', '09:00'); set('#endInput', '11:00');
  set('#locationInput', '示例楼 101');
  // blank the half select to simulate a missing term (the selects have no empty option for users)
  const h = document.querySelector('#termHalf'); h.value = ''; h.dispatchEvent(new Event('change', { bubbles: true }));
  document.querySelector('#formType button[data-value="闭卷"]').click();
  document.querySelector('#examForm').requestSubmit();
})()`);
await wait(320);
let blocked = await ev(`({
  open: document.querySelector('#examDialog').open,
  err: document.querySelector('#err-term').textContent.trim(),
  invalid: document.querySelector('#termHalf').getAttribute('aria-invalid'),
  active: document.activeElement?.id,
  cards: document.querySelectorAll('.exam-card').length
})`);
check('Clearing 学期 blocks submission with inline error and focus on the field',
  blocked.open && blocked.err === '请填写学期' && blocked.invalid === 'true' && (blocked.active === 'termYear' || blocked.active === 'termHalf') && blocked.cards === 0, JSON.stringify(blocked));

await ev(`(() => { const h = document.querySelector('#termHalf'); h.value = '秋'; h.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#examForm').requestSubmit(); })()`);
await wait(520);
s = await snap();
const addedTerm = s.stored.find(e => e.course === '学期必填测试');
check('Providing 学期 saves the exam with that term and exposes it in the term filter',
  addedTerm && addedTerm.term === '2026-2027 秋' && JSON.stringify(s.termOptions) === JSON.stringify(['全部', '2026-2027 秋']) && s.courses.length === 1,
  JSON.stringify({ term: addedTerm && addedTerm.term, options: s.termOptions }));

// legacy record without term is classified on load, not dropped
await reloadFixture([{ id: 'old1', course: '旧数据课程', datetime: '2027-03-02T14:00', endTime: '16:00', location: '示例楼 216', type: '开卷' }]);
s = await snap();
await click('.exam-card .edit-btn', 320);
let legacyTerm = await ev(`document.querySelector('#termInput').value`);
await click('#cancelAddBtn', 180);
check('Legacy exam saved without a term is auto-classified from its date (2026-2027 春)',
  JSON.stringify(s.termOptions) === JSON.stringify(['全部', '2026-2027 春']) && s.courses.length === 1 && legacyTerm === '2026-2027 春',
  JSON.stringify({ options: s.termOptions, legacyTerm }));

// season boundaries via bulk preview (Feb/Jul → spring, Aug → next autumn)
await reloadFixture([]);
await click('#openBulkBtn', 300);
await setBulkText([
  '春季边界课程\t2027-02-01 09:00-11:00\t示例楼 216\t闭卷',
  '春季末课程\t2027-07-31 09:00-11:00\t示例楼 216\t闭卷',
  '秋季首课程\t2027-08-01 09:00-11:00\t示例楼 216\t闭卷'
].join('\n'));
let bs = await bulkSnap();
check('Missing term in imports is derived by academic calendar (Feb/Jul → 春, Aug → 秋)',
  bs.items.length === 3 && bs.items[0].meta.includes('2026-2027 春') && bs.items[1].meta.includes('2026-2027 春') && bs.items[2].meta.includes('2027-2028 秋'),
  JSON.stringify(bs.items.map(i => i.meta)));
await click('#cancelBulkBtn', 180);

// ============================================================
// D. Bulk import (CSV / TSV / plain text / ICS / file upload)
// ============================================================
await reloadFixture(BASE);
await click('#openBulkBtn', 320);
bs = await bulkSnap();
check('Bulk dialog opens empty with paste + file modes in the footer card',
  bs.open && bs.title === '批量导入' && /列顺序不限/.test(bs.intro) && !bs.textHidden && !bs.fileHidden &&
  bs.summary === '粘贴文本或选择文件后在这里预览' && bs.btn === '导入' && bs.btnDisabled && bs.items.length === 0 && bs.focusId === 'bulkText',
  JSON.stringify({ open: bs.open, title: bs.title, summary: bs.summary, focus: bs.focusId }));

// D1. Header CSV with shuffled columns, BOM, quoted comma, inherited term
const csvShuffled = '\uFEFF备注,课程名称,考试类型,考试地点,结束时间,开始时间,考试日期,学期\n' +
  '"开卷,可带公式表",管理信息系统,开卷,示例楼 209,11:00,09:00,2027-01-11,2026-2027 秋\n' +
  ',运营管理,闭卷,示例楼 213,21:00,19:00,2027-01-12,';
await setBulkText(csvShuffled);
bs = await bulkSnap();
check('CSV with shuffled header, BOM and quoted comma previews 2 valid exams',
  bs.items.length === 2 && bs.items.every(i => !/is-duplicate|is-invalid/.test(i.cls) && i.checked && !i.disabled) &&
  bs.summary === '解析到 2 场考试 · 已选 2 场' && bs.btn === '导入 2 项' && !bs.btnDisabled &&
  bs.items[0].title === '管理信息系统' && bs.items[0].meta.includes('2027年1月11日 09:00–11:00') && bs.items[0].meta.includes('示例楼 209') &&
  bs.items[0].meta.includes('开卷') && bs.items[0].meta.includes('2026-2027 秋') && bs.items[0].meta.includes('开卷,可带公式表') &&
  bs.items[1].title === '运营管理' && bs.items[1].meta.includes('2027年1月12日 19:00–21:00') && bs.items[1].meta.includes('闭卷') && bs.items[1].meta.includes('2026-2027 秋'),
  JSON.stringify({ summary: bs.summary, btn: bs.btn, items: bs.items.map(i => i.meta) }));
await shot('phase4-bulk-preview.png');
await click('#bulkImportBtn', 500);
bs = await bulkSnap();
const imp1 = bs.stored.find(e => e.course === '管理信息系统');
const imp2 = bs.stored.find(e => e.course === '运营管理');
let order = bs.courses.indexOf('管理信息系统');
check('Importing adds both exams with parsed fields, sorted and persisted',
  !bs.open && bs.stored.length === 7 && bs.courses.length === 7 && bs.summaryText === '共 7 场考试' &&
  imp1 && imp1.datetime === '2027-01-11T09:00' && imp1.endTime === '11:00' && imp1.location === '示例楼 209' && imp1.type === '开卷' && imp1.term === '2026-2027 秋' && imp1.notes === '开卷,可带公式表' && imp1.status === 'pending' &&
  imp2 && imp2.datetime === '2027-01-12T19:00' && imp2.endTime === '21:00' && imp2.location === '示例楼 213' && imp2.type === '闭卷' && imp2.term === '2026-2027 秋' && imp2.notes === '' &&
  order === bs.courses.indexOf('示例课程丙') + 1 && bs.courses.indexOf('运营管理') === order + 1 &&
  bs.toast === '已批量导入 2 场考试',
  JSON.stringify({ open: bs.open, count: bs.stored.length, imp1, imp2, order, courses: bs.courses, toast: bs.toast }));

// D2. TSV without header: duplicate (existing + in-batch) and invalid row
await click('#openBulkBtn', 300);
await setBulkText([
  '管理信息系统\t2027-01-11 09:00-11:00\t示例楼 209\t开卷\t2026-2027 秋',
  '审计学\t2027-01-14 14:00-16:00\t示例楼 210\t闭卷\t2026-2027 秋',
  '审计学\t2027-01-14 14:00-16:00\t示例楼 210\t闭卷\t2026-2027 秋',
  '无地点课程\t2027-01-15 09:00-11:00\t\t闭卷\t2026-2027 秋'
].join('\n'));
bs = await bulkSnap();
const invItem = bs.items.find(i => i.cls.includes('is-invalid'));
const dupItems = bs.items.filter(i => i.cls.includes('is-duplicate'));
check('TSV preview flags existing duplicate, in-batch duplicate and invalid row',
  bs.items.length === 4 && dupItems.length === 2 && dupItems.every(i => i.disabled && i.checked === false) &&
  invItem && invItem.title.includes('无法导入') && invItem.title.includes('第 4 行') && invItem.meta.includes('缺少考试地点') &&
  bs.summary === '解析到 3 场考试 · 2 场重复 · 1 条无法导入 · 已选 1 场' && bs.btn === '导入 1 项' && !bs.btnDisabled,
  JSON.stringify({ summary: bs.summary, btn: bs.btn, items: bs.items.map(i => ({ cls: i.cls, title: i.title, meta: i.meta, checked: i.checked, disabled: i.disabled })) }));

// checkbox toggling drives summary + button
await ev(`document.querySelector('#bulkList input[data-bulk-index="1"]').click()`);
await wait(160);
bs = await bulkSnap();
check('Unchecking an item updates the selected count and disables import',
  bs.summary === '解析到 3 场考试 · 2 场重复 · 1 条无法导入 · 已选 0 场' && bs.btn === '导入' && bs.btnDisabled, JSON.stringify({ summary: bs.summary, btn: bs.btn }));
await ev(`document.querySelector('#bulkList input[data-bulk-index="1"]').click()`);
await wait(160);
bs = await bulkSnap();
check('Re-checking restores the import button', bs.btn === '导入 1 项' && !bs.btnDisabled, bs.btn);
await click('#bulkImportBtn', 500);
bs = await bulkSnap();
check('Import adds only the checked valid exam and reports skipped duplicates',
  !bs.open && bs.stored.length === 8 && bs.courses.includes('审计学') && !bs.courses.includes('无地点课程') &&
  bs.stored.filter(e => e.course === '审计学').length === 1 && bs.toast === '已批量导入 1 场考试，跳过 2 场重复',
  JSON.stringify({ count: bs.stored.length, toast: bs.toast }));

// D3. Only duplicates → import stays disabled
await click('#openBulkBtn', 300);
await setBulkText('示例课程甲\t2027-01-05 19:00-21:00\t示例楼 101\t闭卷\t2026-2027 秋');
bs = await bulkSnap();
check('All-duplicate input leaves import disabled',
  bs.items.length === 1 && bs.items[0].cls.includes('is-duplicate') && bs.items[0].disabled &&
  bs.summary === '解析到 1 场考试 · 1 场重复 · 已选 0 场' && bs.btn === '导入' && bs.btnDisabled,
  JSON.stringify({ summary: bs.summary, btn: bs.btn, disabled: bs.btnDisabled }));

// D4. Chinese comma delimiter (same dialog, replace text)
await setBulkText('大学英语，2027-01-16 09:00-11:00，示例楼 211，闭卷，2026-2027 秋');
bs = await bulkSnap();
check('Full-width Chinese comma delimiter is detected',
  bs.items.length === 1 && bs.items[0].title === '大学英语' && bs.items[0].meta.includes('2027年1月16日 09:00–11:00') &&
  bs.items[0].meta.includes('示例楼 211') && bs.items[0].meta.includes('闭卷') && bs.items[0].meta.includes('2026-2027 秋') &&
  bs.summary === '解析到 1 场考试 · 已选 1 场', JSON.stringify(bs.items.map(i => i.meta)));

// D5. Plain text line (no delimiter)
await setBulkText('高等数学 2027-01-17 14:00-16:00 示例楼214 闭卷');
bs = await bulkSnap();
check('Plain-text line (space separated) parses into a complete exam',
  bs.items.length === 1 && bs.items[0].title === '高等数学' && bs.items[0].meta.includes('2027年1月17日 14:00–16:00') &&
  bs.items[0].meta.includes('示例楼214') && bs.items[0].meta.includes('闭卷') && bs.items[0].meta.includes('2026-2027 秋'),
  JSON.stringify(bs.items.map(i => i.meta)));
await click('#cancelBulkBtn', 200);
s = await snap();
check('Cancelling bulk import leaves data untouched', s.courses.length === 8 && s.stored.length === 8, String(s.courses.length));

// D6. ICS round-trip: export -> import into a clean schedule
await reloadFixture(BASE);
await installDownloadStub();
await click('#exportCalendarBtn', 220);
const exportedIcs = await ev(`(async () => window.__blob ? await window.__blob.text() : '')()`);
await reloadFixture([]);
await click('#openBulkBtn', 300);
await setBulkText(exportedIcs);
bs = await bulkSnap();
check('Exported .ics re-imports as 3 exams with 学期 and 备注 intact',
  bs.items.length === 3 && bs.items.every(i => i.checked && !/is-duplicate|is-invalid/.test(i.cls)) &&
  bs.summary === '解析到 3 场考试 · 已选 3 场' &&
  bs.items[0].title === '示例课程甲' && bs.items[0].meta.includes('2027年1月5日 19:00–21:00') && bs.items[0].meta.includes('示例楼 101') && bs.items[0].meta.includes('闭卷') && bs.items[0].meta.includes('2026-2027 秋') &&
  bs.items[1].title === '示例课程丙' && bs.items[1].meta.includes('开卷') && bs.items[1].meta.includes('可带教材与笔记') &&
  bs.items[2].title === '市场营销策划' && bs.items[2].meta.includes('汇报') && bs.items[2].meta.includes('2026-2027 春'),
  JSON.stringify(bs.items.map(i => i.meta)));
await click('#bulkImportBtn', 500);
bs = await bulkSnap();
const src = [BASE[0], BASE[2], BASE[3]];
const roundTripOk = src.every(ex => {
  const got = bs.stored.find(e => e.course === ex.course);
  return got && got.datetime === ex.datetime && got.endTime === ex.endTime && got.location === ex.location && got.type === ex.type && got.term === ex.term && got.notes === ex.notes && got.status === 'pending';
});
check('ICS round-trip restores every field and closes the queue',
  !bs.open && bs.stored.length === 3 && roundTripOk && bs.toast === '已批量导入 3 场考试',
  JSON.stringify({ stored: bs.stored, toast: bs.toast }));

// D7. Raw .ics with UTC times, folded SUMMARY and escaped characters
const zStart = new Date(Date.UTC(2027, 0, 18, 1, 0, 0));
const zEnd = new Date(Date.UTC(2027, 0, 18, 3, 0, 0));
const p2 = (n) => String(n).padStart(2, '0');
const expectStart = p2(zStart.getHours()) + ':' + p2(zStart.getMinutes());
const expectEnd = p2(zEnd.getHours()) + ':' + p2(zEnd.getMinutes());
const rawIcs = [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Other App//EN', 'BEGIN:VEVENT', 'UID:raw@example.com',
  'DTSTART:20270118T010000Z', 'DTEND:20270118T030000Z',
  'SUMMARY:【开卷】跨时区', ' 课程测试', 'LOCATION:示例楼 215',
  'DESCRIPTION:考试类型：开卷\\n考试地点：示例楼 215\\n学期：2026-2027 秋\\n备注：UTC 时间转本地\\,带逗号',
  'END:VEVENT', 'END:VCALENDAR', ''
].join('\r\n');
await reloadFixture([]);
await click('#openBulkBtn', 300);
await setBulkText(rawIcs);
bs = await bulkSnap();
check('Foreign .ics with UTC times, folded SUMMARY and escaped comma imports correctly',
  bs.items.length === 1 && bs.items[0].title === '跨时区课程测试' &&
  bs.items[0].meta.includes('2027年1月18日 ' + expectStart + '–' + expectEnd) &&
  bs.items[0].meta.includes('示例楼 215') && bs.items[0].meta.includes('开卷') && bs.items[0].meta.includes('2026-2027 秋') &&
  bs.items[0].meta.includes('UTC 时间转本地,带逗号'),
  JSON.stringify({ expectStart, expectEnd, items: bs.items.map(i => i.title + ' | ' + i.meta) }));

// D8. File upload through the real <input type=file>
const uploadPath = path.join(OUT, 'bulk-upload.csv');
fs.writeFileSync(uploadPath, '\uFEFF课程名称,考试日期,开始时间,结束时间,考试地点,考试类型,学期,备注\r\n质量管理学,2027-01-19,09:00,11:00,示例楼 212,闭卷,2026-2027 秋,可带计算器\r\n', 'utf8');
await click('#cancelBulkBtn', 200);
await reloadFixture(BASE);
await click('#openBulkBtn', 300);
const doc = await send('DOM.getDocument', { depth: -1 });
const fileInput = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#bulkFileInput' });
await send('DOM.setFileInputFiles', { nodeId: fileInput.nodeId, files: [uploadPath.replace(/\\/g, '/')] });
await wait(650);
bs = await bulkSnap();
check('Choosing a .csv file fills the textarea and previews its exam',
  bs.items.length === 1 && bs.items[0].title === '质量管理学' && bs.items[0].meta.includes('2027年1月19日 09:00–11:00') &&
  bs.items[0].meta.includes('示例楼 212') && bs.items[0].meta.includes('可带计算器') && bs.textValue.includes('质量管理学') &&
  bs.summary === '解析到 1 场考试 · 已选 1 场' && !bs.btnDisabled,
  JSON.stringify({ summary: bs.summary, items: bs.items.map(i => i.title + ' | ' + i.meta) }));
await click('#bulkImportBtn', 520);
bs = await bulkSnap();
check('File-backed import adds the exam and clears the file input',
  !bs.open && bs.stored.length === 6 && bs.stored.some(e => e.course === '质量管理学' && e.term === '2026-2027 秋' && e.notes === '可带计算器') &&
  bs.courses.length === 6 && bs.summaryText === '共 6 场考试' && bs.toast === '已批量导入 1 场考试',
  JSON.stringify({ count: bs.stored.length, toast: bs.toast }));

// D9. Import while filtered: filters reset so the new exam is revealed
await reloadFixture(BASE);
await click('#filterTrigger', 200);
await selectTerm('2026-2027 秋');
await click('#typeFilter button[data-value="闭卷"]', 180);
await click('#statusFilter button[data-value="未完成"]', 180);
s = await snap();
check('Filtered view prepared before bulk import', JSON.stringify(s.courses) === JSON.stringify(['示例课程甲']) && s.badge === '3', JSON.stringify(s.courses));
await click('#openBulkBtn', 300);
const panelAfterOpenBulk = await ev(`!document.querySelector('#filterPanel').hidden`);
await setBulkText('毕业设计汇报,2027-06-20 09:00-11:00,示例楼报告厅,汇报,2026-2027 春');
await click('#bulkImportBtn', 520);
s = await snap();
check('Importing resets active filters so the new exam is visible',
  !panelAfterOpenBulk && s.badgeHidden && s.activeText === '未设置筛选条件' && s.term === '全部' && s.type === '全部' && s.status === '全部' &&
  s.chips.length === 0 && s.courses.length === 6 && s.courses.includes('毕业设计汇报') && s.summary === '共 6 场考试',
  JSON.stringify({ panelAfterOpenBulk, active: s.activeText, courses: s.courses, summary: s.summary }));

// ============================================================
// E. Narrow-screen top bar (longer English wordmark) + a11y
// ============================================================
await reloadFixture(BASE);
const barIssues = [];
for (const w of [320, 360, 380, 381, 390, 480, 520, 699, 700, 980, 1440]) {
  await setViewport(w, 860, w < 700);
  const o = await ev(`(() => {
    const b = document.querySelector('#themeToggle').getBoundingClientRect();
    const a = document.querySelector('#openAddBtn').getBoundingClientRect();
    const br = document.querySelector('.brand').getBoundingClientRect();
    const pageRight = document.querySelector('.page').getBoundingClientRect().right;
    return { overflow: document.documentElement.scrollWidth - innerWidth, themeRightGap: Math.round(pageRight - b.right), addRightGap: Math.round(pageRight - a.right),
      themeW: Math.round(b.width), addW: Math.round(a.width), addH: Math.round(a.height), addLabel: document.querySelector('#openAddBtn').getAttribute('aria-label'),
      addLabelShown: getComputedStyle(document.querySelector('#openAddBtn span')).display !== 'none',
      brandLeft: Math.round(br.left), brandH: Math.round(br.height), topH: Math.round(document.querySelector('.topbar-inner').getBoundingClientRect().height) };
  })()`);
  const ok = o.overflow <= 0 && o.themeRightGap >= 12 && o.themeRightGap <= 24 && o.themeW >= 44 && o.addW >= 44 && o.addH >= 44 &&
    o.brandLeft >= 12 && o.addRightGap > 0 && (w >= 381 || (!o.addLabelShown && o.addLabel === '添加考试'));
  if (!ok) barIssues.push([w, o]);
  if (w === 320) await shot('phase4-topbar-320.png');
  if (w === 700) await shot('phase4-topbar-700.png');
}
check('Top bar fits 320–1440px with brand, add and theme controls (add label collapses ≤380px)',
  barIssues.length === 0 && (await ev(`getComputedStyle(document.querySelector('#openAddBtn span')).display !== 'none'`)), JSON.stringify(barIssues));

await setViewport(320, 760, true);
await click('#filterTrigger', 420);
const sheet320 = await ev(`(() => {
  const p = document.querySelector('#filterPanel'); const r = p.getBoundingClientRect();
  const small = [...p.querySelectorAll('button')].map(e => Math.round(e.getBoundingClientRect().height)).filter(h => h < 44);
  const kids = ['#termSelect', '#typeFilter', '#statusFilter', '#filterDone'].map(sel => { const x = document.querySelector(sel).getBoundingClientRect(); return { sel, w: Math.round(x.width), right: Math.round(x.right), inView: x.right <= innerWidth + 1 && x.left >= -1 }; });
  return { position: getComputedStyle(p).position, width: Math.round(r.width), vw: innerWidth, bottom: Math.round(innerHeight - r.bottom), small, kids, overflow: document.documentElement.scrollWidth - innerWidth };
})()`);
check('At 320px the filter panel is a full-width bottom sheet with all 3 groups inside the viewport',
  sheet320.position === 'fixed' && sheet320.width === sheet320.vw && sheet320.bottom === 0 && sheet320.small.length === 0 &&
  sheet320.kids.every(k => k.inView && k.w >= (k.sel === '#filterDone' ? 44 : 200)) && sheet320.overflow <= 0, JSON.stringify(sheet320));
await shot('phase4-filter-sheet-320.png');
await click('#filterClose', 200);

check('No console / runtime errors', errors.length === 0, JSON.stringify(errors));
const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(f => console.log('FAILED -> ' + f.name + ' :: ' + f.detail));
ws.close();
process.exit(failed.length ? 1 : 0);
