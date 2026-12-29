// Focused suite for the information-architecture pass:
//  1) 批量导入 lives inside the 添加考试 sheet as a second entry row next to 从图片识别 (v1.3.0 U1);
//     the page head carries no bulk button any more and the edit sheet hides the bulk row
//  2) the footer is ONE 数据与工具 panel grouped by task: 备份与恢复 / 日历与提醒 / 打印清单
//  3) summary count + chips + stats share one results bar (no separate stats strip)
//  4) all original capabilities behave the same through the moved entries
import fs from 'node:fs';
import path from 'node:path';
import { createHarness } from './harness.mjs';
import { connect, CLOCK_SHIM_SOURCE } from './cdp-client.mjs';
const harness = createHarness();
await harness.ensureBrowser();
const OUT = harness.outDir();
const FILE_URL = harness.url();

const KEY = 'final-exam-schedule-v2';
const wait = (ms) => new Promise(r => setTimeout(r, ms));

const { send, ev, errors, close } = await connect(harness);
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

const FIX = [
  { id: 'x1', course: '示例课程甲', datetime: '2027-01-05T19:00', endTime: '21:00', location: '示例楼 101', type: '闭卷', status: 'pending', locked: false, term: '2026-2027 秋' },
  { id: 'x2', course: '示例课程乙', datetime: '2027-01-07T19:00', endTime: '21:00', location: '示例楼 202', type: '闭卷', status: 'completed', manual: true, locked: false, term: '2026-2027 秋' },
  { id: 'x3', course: '示例课程丙', datetime: '2027-01-08T19:00', endTime: '21:00', location: '示例楼 303', type: '开卷', status: 'pending', locked: false, term: '2026-2027 秋' },
  { id: 'x4', course: '市场营销策划', datetime: '2027-06-10T14:00', endTime: '16:00', location: '示例楼 204', type: '汇报', status: 'pending', locked: false, term: '2026-2027 春' }
];

await send('Page.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: CLOCK_SHIM_SOURCE });
await send('Runtime.enable');
await send('Log.enable');
await setViewport(1440, 1000, false);
await send('Page.navigate', { url: FILE_URL });
await wait(850);

// ---------- 0. Structure: one tools panel, three task groups, no leftover footer cards ----------
await reloadFixture(FIX);
let ia = await ev(`(() => {
  const footer = document.querySelector('.page-footer');
  const panel = footer ? footer.querySelector('.tools-panel') : null;
  const groups = [...document.querySelectorAll('.tools-group')];
  const head = document.querySelector('.page-head');
  const bulkBtn = document.querySelector('#openBulkBtn');
  return {
    hasPanel: !!panel,
    panelTitle: panel ? panel.querySelector('.tools-title').textContent : '',
    panelInFooter: !!panel && panel.closest('.page-footer') !== null,
    footerCards: document.querySelectorAll('.backup-card').length,
    groups: groups.map(g => ({
      title: g.querySelector('.tools-group-title').textContent,
      ids: [...g.querySelectorAll('button')].map(b => b.id)
    })),
    groupCount: groups.length,
    bulkInAddSheet: !!bulkBtn && bulkBtn.closest('#examDialog') !== null,
    bulkInHead: !!document.querySelector('.page-head #openBulkBtn, .page-head-action'),
    bulkRow: !!document.querySelector('#bulkImportRow'),
    bulkRowHiddenInList: bulkBtn ? !bulkBtn.closest('dialog') : false,
    headHasH1: !!head.querySelector('h1.page-title'),
    h1: document.querySelector('.page-title').textContent,
    footerNick: !!document.querySelector('.backup-card, .backup-title, .backup-desc, .backup-actions')
  };
})()`);
check('Footer is a single 数据与工具 panel — four stacked cards are gone',
  ia.hasPanel && ia.panelInFooter && ia.panelTitle === '数据与工具' && ia.footerCards === 0 && !ia.footerNick,
  JSON.stringify({ panel: ia.panelTitle, cards: ia.footerCards, leftovers: ia.footerNick }));
check('Panel groups actions by task: 备份与恢复 / 日历与提醒 / 打印清单',
  ia.groupCount === 3 &&
  JSON.stringify(ia.groups.map(g => g.title)) === JSON.stringify(['备份与恢复', '日历与提醒', '打印清单']) &&
  JSON.stringify(ia.groups[0].ids) === JSON.stringify(['exportBackupBtn', 'importBackupBtn']) &&
  JSON.stringify(ia.groups[1].ids) === JSON.stringify(['exportCalendarBtn', 'remindToggle', 'feedBtn']) &&
  JSON.stringify(ia.groups[2].ids) === JSON.stringify(['printBtn']),
  JSON.stringify(ia.groups));
check('批量导入 moved into the 添加考试 sheet entry card; the page head has no bulk button any more',
  ia.bulkInAddSheet && ia.bulkRow && !ia.bulkInHead && ia.headHasH1 && ia.h1 === '我的考试安排',
  JSON.stringify({ inAddSheet: ia.bulkInAddSheet, row: ia.bulkRow, inHead: ia.bulkInHead, h1: ia.h1 }));

// each group explains itself once via a short note
let notes = await ev(`[...document.querySelectorAll('.tools-group')].map(g => ({ title: g.querySelector('.tools-group-title').textContent, note: (g.querySelector('.tools-note') || {}).textContent || '', buttons: g.querySelectorAll('button').length }))`);
check('Each group carries one short note instead of a separate descriptive card',
  notes.length === 3 && notes.every(n => n.note.length >= 12 && n.note.length <= 80 && n.buttons >= 1), JSON.stringify(notes));

// ---------- 1. Results bar: count + chips + stats in one row ----------
let rb = await ev(`(() => {
  const bar = document.querySelector('.results-bar');
  const kids = [...bar.children].map(c => c.className);
  const meta = bar.querySelector('.results-meta');
  const stats = bar.querySelector('#statsLine');
  const bodyHasStats = [...document.body.children].some(el => el.id === 'statsLine');
  const line = (el) => Math.round(el.getBoundingClientRect().top);
  return {
    kids,
    statsInsideBar: !!meta && meta.contains(stats),
    statInBarTop: line(stats),
    countTop: line(document.querySelector('#resultSummary')),
    metaRightOfCount: Math.round(bar.querySelector('#resultSummary').getBoundingClientRect().left) < Math.round(meta.getBoundingClientRect().left),
    statsHidden: stats.hidden,
    statsText: stats.innerText.replace(/\\s+/g, ' ').trim(),
    sortNote: !!bar.querySelector('.sort-note'),
    bodyHasStats
  };
})()`);
check('Results bar merges count, active chips, stats and the sort note into one strip',
  JSON.stringify(rb.kids) === JSON.stringify(['results-left', 'results-meta']) && rb.statsInsideBar && !rb.bodyHasStats &&
  rb.metaRightOfCount && rb.sortNote && !rb.statsHidden && Math.abs(rb.statInBarTop - rb.countTop) <= 2 &&
  rb.statsText.includes('已完成 1') && rb.statsText.includes('未完成 3') && rb.statsText.includes('闭卷 2'),
  JSON.stringify(rb));

// stats hide when list empty (e.g. search with no match)
await ev(`(() => { const el = document.querySelector('#searchInput'); el.value = '不存在'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await wait(200);
let empty = await ev(`({ statsHidden: document.querySelector('#statsLine').hidden, statsText: document.querySelector('#statsLine').textContent, summary: document.querySelector('#resultSummary').textContent, chips: document.querySelectorAll('#activeChips [data-chip]').length })`);
check('Empty result hides stats inside the bar and keeps the count + chip visible',
  empty.statsHidden && empty.statsText === '' && empty.summary === '找到 0 场考试 · 共 4 场' && empty.chips === 1, JSON.stringify(empty));
await ev(`document.querySelector('#searchClear').click()`);
await wait(180);

// ---------- 2. 批量导入 inside the add sheet drives the same bulk dialog ----------
// The two entry rows sit side by side at the top of the add sheet; the edit sheet hides the bulk row.
let entry = await ev(`(() => {
  const addRows = [...document.querySelectorAll('#ocrImport .ocr-import-head')];
  return addRows.map(r => ({ row: r.id || 'ocr', hidden: r.hidden, buttons: [...r.querySelectorAll('button')].map(b => b.id) }));
})()`);
check('Add sheet entry card holds two rows: 从图片识别 then 批量导入',
  entry.length === 2 && entry[0].row === 'ocr' && entry[0].buttons.join() === 'ocrTrigger' &&
  entry[1].row === 'bulkImportRow' && entry[1].buttons.join() === 'openBulkBtn' && !entry[1].hidden,
  JSON.stringify(entry));
await ev(`document.querySelector('.exam-card[data-id="x1"] .edit-btn').click()`);
await wait(320);
let editRow = await ev(`({ open: document.querySelector('#examDialog').open, rowHidden: document.querySelector('#bulkImportRow').hidden, ocrVisible: !!document.querySelector('#ocrTrigger').offsetParent })`);
check('Edit sheet hides the 批量导入 row but keeps 从图片识别',
  editRow.open && editRow.rowHidden && editRow.ocrVisible, JSON.stringify(editRow));
await ev(`document.querySelector('#cancelAddBtn').click()`);
await wait(200);

await ev(`document.querySelector('#openAddBtn').click()`);
await wait(300);
const addOpen = await ev(`({ addOpen: document.querySelector('#examDialog').open, bulkRowHidden: document.querySelector('#bulkImportRow').hidden })`);
await ev(`document.querySelector('#openBulkBtn').click()`);
await wait(320);
let bulk = await ev(`({
  open: document.querySelector('#bulkDialog').open,
  addStillOpen: document.querySelector('#examDialog').open,
  discardOpen: document.querySelector('#discardDialog').open,
  title: document.querySelector('#bulkTitle').textContent,
  textVisible: !document.querySelector('#bulkText').hidden,
  fileVisible: !document.querySelector('#bulkFileRow').hidden,
  focused: document.activeElement?.id
})`);
check('批量导入 inside the add sheet closes the add sheet and opens the bulk dialog (paste + file modes, focus on textarea)',
  addOpen.addOpen && !addOpen.bulkRowHidden && bulk.open && !bulk.addStillOpen && !bulk.discardOpen &&
  bulk.title === '批量导入' && bulk.textVisible && bulk.fileVisible && bulk.focused === 'bulkText', JSON.stringify(bulk));
await ev(`document.querySelector('#cancelBulkBtn').click()`);
await wait(200);

// ---------- 3. Backup + calendar exports still work from the grouped panel ----------
await ev(`(() => {
  window.__dl = []; window.__blob = null;
  URL.createObjectURL = function (b) { window.__blob = b; window.__blobType = b.type || ''; return 'blob:test'; };
  URL.revokeObjectURL = function () {};
  HTMLAnchorElement.prototype.click = function () { window.__dl.push(this.download); };
})()`);
await ev(`document.querySelector('#exportBackupBtn').click()`);
await wait(220);
let bk = await ev(`(async () => ({ dl: window.__dl.slice(), text: window.__blob ? await window.__blob.text() : '', type: window.__blobType, toast: document.querySelector('#toastText').textContent }))()`);
let bkJson = null;
try { bkJson = JSON.parse(bk.text); } catch (e) { bkJson = null; }
check('导出备份 from the panel still downloads a full v2 JSON backup',
  bk.dl.length === 1 && /^Exam-Schedule-备份-\d{4}-\d{2}-\d{2}\.json$/.test(bk.dl[0]) &&
  bkJson && bkJson.app === 'exam-schedule' && bkJson.version === 2 && bkJson.exams.length === 4 &&
  bk.type === 'application/json' && bk.toast === '已导出备份（4 场考试）', JSON.stringify({ dl: bk.dl, count: bkJson && bkJson.exams.length }));

await ev(`window.__dl = []; window.__blob = null;`);
await ev(`document.querySelector('#exportCalendarBtn').click()`);
await wait(220);
let ic = await ev(`(async () => ({ dl: window.__dl.slice(), text: window.__blob ? await window.__blob.text() : '', type: window.__blobType, toast: document.querySelector('#toastText').textContent }))()`);
check('导出日历 (.ics) from the panel still exports pending future exams with reminders',
  ic.dl.length === 1 && /^Exam-Schedule-日历-\d{4}-\d{2}-\d{2}\.ics$/.test(ic.dl[0]) &&
  ic.text.startsWith('BEGIN:VCALENDAR\r\n') && (ic.text.match(/BEGIN:VEVENT/g) || []).length === 3 &&
  (ic.text.match(/TRIGGER:-PT24H/g) || []).length === 3 && ic.type.indexOf('text/calendar') === 0 &&
  ic.toast === '已导出日历文件（3 场考试，含提前提醒）', JSON.stringify({ dl: ic.dl, events: (ic.text.match(/BEGIN:VEVENT/g) || []).length }));

// ---------- 4. Reminder toggle + print still work ----------
let before = await ev(`document.querySelector('#remindToggle').getAttribute('aria-pressed')`);
await ev(`document.querySelector('#remindToggle').click()`);
await wait(220);
let after = await ev(`({ pressed: document.querySelector('#remindToggle').getAttribute('aria-pressed'), label: document.querySelector('#remindToggleLabel').textContent, pref: localStorage.getItem('final-exam-schedule-remind'), toast: document.querySelector('#toastText').textContent })`);
check('开启考试提醒 toggle in the panel flips state, persists and announces',
  before === 'false' && after.pressed === 'true' && after.label === '考试提醒已开启' && after.pref === 'on' &&
  (after.toast === '考试提醒已开启：考前一天与考前 1 小时提醒你' || after.toast === '系统通知未获授权，将在页面内提示'),
  JSON.stringify(after));
// back off, then toggle back on to leave a clean persisted state
await ev(`document.querySelector('#remindToggle').click()`);
await wait(220);
let off = await ev(`({ pressed: document.querySelector('#remindToggle').getAttribute('aria-pressed'), label: document.querySelector('#remindToggleLabel').textContent, pref: localStorage.getItem('final-exam-schedule-remind'), toast: document.querySelector('#toastText').textContent })`);
check('Turning the reminder off again restores the off state', off.pressed === 'false' && off.label === '开启考试提醒' && off.pref === 'off' && off.toast === '已关闭考试提醒', JSON.stringify(off));

await ev(`(() => { window.__printed = 0; window.__origPrint = window.print; window.print = function () { window.__printed += 1; }; })()`);
await ev(`document.querySelector('#printBtn').click()`);
await wait(120);
let pr = await ev(`(() => { const btn = document.querySelector('#printBtn'); const g = btn.closest('.tools-group'); return { printed: window.__printed, title: g.querySelector('.tools-group-title').textContent, h: Math.round(btn.getBoundingClientRect().height) }; })()`);
await ev(`window.print = window.__origPrint;`);
check('打印 / 存为 PDF in the panel still invokes printing', pr.printed === 1 && pr.title === '打印清单' && pr.h >= 44, JSON.stringify(pr));

// ---------- 5. Print media hides the moved head action and the panel ----------
await send('Emulation.setEmulatedMedia', { media: 'print' });
await wait(560);
let pm = await ev(`({ headAction: !!document.querySelector('.page-head-action, .page-head #openBulkBtn'), footer: getComputedStyle(document.querySelector('.page-footer')).display, results: getComputedStyle(document.querySelector('.results-bar')).display, title: getComputedStyle(document.querySelector('.page-title')).display })`);
await send('Emulation.setEmulatedMedia', { media: '' });
await wait(200);
check('Printing hides the tools panel and results bar but keeps the title; the head carries no bulk button',
  !pm.headAction && pm.footer === 'none' && pm.results === 'none' && pm.title !== 'none', JSON.stringify(pm));

// ---------- 6. Responsive: head button wraps, groups stack, no overflow ----------
const widths = [320, 390, 480, 520, 640, 699, 700, 899, 900, 980, 1024, 1280, 1440];
let layoutIssues = [];
for (const w of widths) {
  await setViewport(w, 900, w < 700);
  await wait(200);
  const o = await ev(`(() => {
    const head = document.querySelector('.page-head');
    const h1 = document.querySelector('.page-title');
    const headBulk = document.querySelector('.page-head #openBulkBtn, .page-head-action');
    const groups = [...document.querySelectorAll('.tools-group')];
    const tops = groups.map(g => Math.round(g.getBoundingClientRect().top));
    const cols = new Set(tops).size;
    const panel = document.querySelector('.tools-panel').getBoundingClientRect();
    const inPanel = [...groups].every(g => { const r = g.getBoundingClientRect(); return r.right <= panel.right + 1 && r.left >= panel.left - 1; });
    const btnsIn = groups.every(g => [...g.querySelectorAll('button')].every(b => { const r = b.getBoundingClientRect(); const gr = g.getBoundingClientRect(); return r.right <= gr.right + 1 && r.left >= gr.left - 1; }));
    const over = [...document.querySelectorAll('.tools-panel *')].filter(el => { const r = el.getBoundingClientRect(); const p = panel; return r.width > 0 && (r.right > p.right + 1 || r.left < p.left - 1); }).length;
    const h1R = h1.getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - innerWidth,
      headBulk: !!headBulk,
      h1Visible: Math.round(h1R.width) > 0 && Math.round(h1R.height) > 0 && h1R.right <= innerWidth + 1,
      cols, inPanel, btnsIn, over
    };
  })()`);
  const expectCols = w >= 900 ? 1 : 3; // 3 groups in one row on wide, stacked on narrow
  const ok = o.overflow <= 0 && !o.headBulk && o.h1Visible && o.inPanel && o.btnsIn && o.over === 0 && o.cols === expectCols;
  if (!ok) layoutIssues.push([w, { ...o, expectCols }]);
  if (w === 1440 || w === 900 || w === 390) console.log('  width ' + w + ': ' + JSON.stringify(o));
}
check('320–1440px: title fits without a head button, panel groups sit 3-in-a-row from 900px and stack below, nothing overflows',
  layoutIssues.length === 0, JSON.stringify(layoutIssues));

// ---------- 7. Dark theme + screenshots ----------
await setViewport(1440, 1000, false);
await ev(`localStorage.setItem('final-exam-schedule-theme', 'dark');`);
await wait(900);
await ev(`window.scrollTo(0, document.body.scrollHeight)`);
await wait(200);
await shot('ia-desktop-dark-tools.png');
await ev(`localStorage.setItem('final-exam-schedule-theme', 'light'); location.reload()`);
await wait(900);
await ev(`window.scrollTo(0, document.body.scrollHeight)`);
await wait(200);
await shot('ia-desktop-light-tools.png');
await ev(`window.scrollTo(0, 0)`);
await wait(200);
await shot('ia-desktop-light-top.png');

check('No console / runtime errors', errors.length === 0, JSON.stringify(errors));

await ev('localStorage.clear();');
await ev('location.reload()');
await wait(700);
const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(f => console.log('FAILED -> ' + f.name + ' :: ' + f.detail));
close();
process.exit(failed.length ? 1 : 0);
