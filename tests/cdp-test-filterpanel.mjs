import fs from 'node:fs';
import path from 'node:path';
import { createHarness } from './harness.mjs';
import { connect, CLOCK_SHIM_SOURCE } from './cdp-client.mjs';
const harness = createHarness();
await harness.ensureBrowser();
const OUT = harness.outDir();
const FILE_URL = harness.url();

const KEY = 'final-exam-schedule-v2';

const { send, ev, errors, close } = await connect(harness);
async function setViewport(width, height, mobile = false) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await new Promise(r => setTimeout(r, 180));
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
await send('Page.addScriptToEvaluateOnNewDocument', { source: CLOCK_SHIM_SOURCE });
await send('Runtime.enable');
await send('Log.enable');
await setViewport(1440, 1000, false);
await send('Page.navigate', { url: FILE_URL });
await new Promise(r => setTimeout(r, 750));

const fixture = [
  { id: 'e1', course: '示例课程甲', datetime: '2027-01-05T19:00', endTime: '21:00', location: '示例楼 101', type: '闭卷', status: 'completed', manual: true, locked: false },
  { id: 'e2', course: '示例课程乙', datetime: '2027-01-07T19:00', endTime: '21:00', location: '示例楼 202', type: '闭卷', status: 'pending', manual: false, locked: false },
  { id: 'e3', course: '示例课程丙', datetime: '2027-01-08T19:00', endTime: '21:00', location: '示例楼 303', type: '开卷', status: 'pending', manual: false, locked: false },
  { id: 'e4', course: '供应链管理实务', datetime: '2027-01-09T09:00', endTime: '11:00', location: '示例楼 207', type: '汇报', status: 'completed', manual: true, locked: false }
];
const snapExpr = `(() => ({
  courses: [...document.querySelectorAll('.exam-course')].map(e => e.textContent),
  summary: document.querySelector('#resultSummary').textContent,
  type: document.querySelector('#typeFilter button[aria-pressed="true"]').dataset.value,
  status: document.querySelector('#statusFilter button[aria-pressed="true"]').dataset.value,
  panelOpen: !document.querySelector('#filterPanel').hidden,
  expanded: document.querySelector('#filterTrigger').getAttribute('aria-expanded'),
  badgeHidden: document.querySelector('#filterBadge').hidden,
  activeText: document.querySelector('#filterActive').textContent,
  chips: [...document.querySelectorAll('#activeChips [data-chip]')].map(e => e.dataset.chip),
  focus: document.activeElement?.id || '',
  focusStatus: document.activeElement?.dataset?.value || '',
  overflow: document.documentElement.scrollWidth - innerWidth
}))()`;
async function setSearch(value) {
  await ev(`(() => { const el = document.querySelector('#searchInput'); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await new Promise(r => setTimeout(r, 70));
}
async function click(sel) {
  await ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
  await new Promise(r => setTimeout(r, 100));
}

// 1. Default state: panel closed, no badge, no chips
await ev(`localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(JSON.stringify(fixture))})`);
await ev('location.reload()');
await new Promise(r => setTimeout(r, 700));
let s = await ev(snapExpr);
check('Default panel closed, badge hidden, chips empty, all 4 shown',
  !s.panelOpen && s.expanded === 'false' && s.badgeHidden && s.chips.length === 0 && s.courses.length === 4 && s.summary === '共 4 场考试', JSON.stringify(s));
await shot('filterpanel-desktop-default.png');

// 2. Desktop popover position
await click('#filterTrigger');
let geo = await ev(`(() => {
  const t = document.querySelector('#filterTrigger').getBoundingClientRect();
  const p = document.querySelector('#filterPanel').getBoundingClientRect();
  const b = document.querySelector('#filterBackdrop');
  return { below: p.top >= t.bottom, rightAligned: Math.abs(p.right - t.right) <= 2, w: Math.round(p.width), backdropDisplay: getComputedStyle(b).display, position: getComputedStyle(document.querySelector('#filterPanel')).position };
})()`);
check('Desktop popover anchored below trigger, right aligned, no backdrop',
  geo.below && geo.rightAligned && geo.backdropDisplay === 'none' && geo.position === 'absolute', JSON.stringify(geo));
s = await ev(snapExpr);
check('Opening focuses active status segment', s.focusStatus === '全部' && s.panelOpen, JSON.stringify(s));
await shot('filterpanel-desktop-open.png');

// 3. Selecting status applies immediately, keeps panel open (multi-condition panel), shows badge
await click('#statusFilter button[data-value="未完成"]');
s = await ev(snapExpr);
check('Status 未完成 filters immediately and keeps panel open',
  s.panelOpen && s.expanded === 'true' && s.status === '未完成' &&
  JSON.stringify(s.courses) === JSON.stringify(['示例课程乙', '示例课程丙']) && s.summary === '找到 2 场考试 · 共 4 场', JSON.stringify(s));
check('Badge, highlight and panel active text reflect status',
  !s.badgeHidden && s.activeText === '已选：未完成' && s.chips.join() === 'status', JSON.stringify(s));
await click('#filterDone');
s = await ev(snapExpr);
check('完成 button closes panel and returns focus to trigger',
  !s.panelOpen && s.expanded === 'false' && s.focus === 'filterTrigger' && s.status === '未完成', JSON.stringify(s));

// 4. Intersection with type and search
await click('#filterTrigger');
await click('#typeFilter button[data-value="闭卷"]');
await setSearch('乙');
s = await ev(snapExpr);
check('Search + type + status intersect accurately',
  JSON.stringify(s.courses) === JSON.stringify(['示例课程乙']) && s.chips.join() === 'query,type,status', JSON.stringify(s));

// 5. Active chips remove individual conditions
await click('#activeChips [data-chip="query"]');
s = await ev(snapExpr);
check('Clicking query chip removes only query', s.chips.join() === 'type,status' && s.courses.length === 1, JSON.stringify(s));
await click('#activeChips [data-chip="type"]');
s = await ev(snapExpr);
check('Clicking type chip removes only type', s.chips.join() === 'status' && s.courses.length === 2, JSON.stringify(s));
await click('#activeChips [data-chip="status"]');
s = await ev(snapExpr);
check('Clicking status chip removes status and badge', s.status === '全部' && s.badgeHidden && s.courses.length === 4 && s.chips.length === 0, JSON.stringify(s));

// 6. Panel clear button resets all conditions and keeps panel open
await setSearch('丙');
await click('#filterTrigger');
await click('#typeFilter button[data-value="开卷"]');
await click('#statusFilter button[data-value="已完成"]');
await click('#filterDone');
s = await ev(snapExpr);
check('All three conditions active before panel clear', s.chips.join() === 'query,type,status' && s.courses.length === 0, JSON.stringify(s));
await click('#filterTrigger');
await click('#filterClear');
s = await ev(snapExpr);
check('Panel clear resets all filters and keeps panel open',
  s.panelOpen && s.chips.length === 0 && s.courses.length === 4 && s.summary === '共 4 场考试' && s.status === '全部' && s.type === '全部', JSON.stringify(s));

// 7. Keyboard: arrows keep panel open, Enter on 完成 closes and restores focus
await ev(`document.querySelector('#statusFilter button[data-value="全部"]').focus()`);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
await new Promise(r => setTimeout(r, 120));
s = await ev(snapExpr);
check('ArrowRight applies 未完成 but keeps popover open', s.panelOpen && s.status === '未完成' && s.courses.length === 2, JSON.stringify(s));
await ev(`document.querySelector('#filterDone').focus()`);
await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
await send('Input.dispatchKeyEvent', { type: 'char', key: 'Enter', text: '\r', code: 'Enter', windowsVirtualKeyCode: 13 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
await new Promise(r => setTimeout(r, 160));
s = await ev(snapExpr);
check('Enter on 完成 closes popover and restores focus', !s.panelOpen && s.focus === 'filterTrigger', JSON.stringify(s));

// 8. Escape and outside click close
await click('#filterTrigger');
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await new Promise(r => setTimeout(r, 120));
s = await ev(snapExpr);
check('Escape closes popover and restores focus', !s.panelOpen && s.focus === 'filterTrigger', JSON.stringify(s));
await click('#filterTrigger');
await click('#pageSummary');
s = await ev(snapExpr);
check('Outside click closes popover', !s.panelOpen && s.expanded === 'false', JSON.stringify(s));

// 9. Mobile bottom sheet + backdrop + targets
await setViewport(390, 844, true);
await click('#filterTrigger');
await new Promise(r => setTimeout(r, 420));
let mob = await ev(`(() => {
  const p = document.querySelector('#filterPanel');
  const r = p.getBoundingClientRect();
  const b = document.querySelector('#filterBackdrop');
  const cs = getComputedStyle(p);
  const small = [...p.querySelectorAll('button')].map(e => ({ label: e.textContent.trim() || e.getAttribute('aria-label'), h: Math.round(e.getBoundingClientRect().height) })).filter(x => x.h < 44);
  return { position: cs.position, bottom: Math.round(innerHeight - r.bottom), width: Math.round(r.width), vw: innerWidth, backdropHidden: b.hidden, small, overflow: document.documentElement.scrollWidth - innerWidth };
})()`);
check('Mobile 390 bottom sheet covers width, backdrop visible, targets >=44',
  mob.position === 'fixed' && mob.bottom === 0 && mob.width === mob.vw && !mob.backdropHidden && mob.small.length === 0 && mob.overflow <= 0, JSON.stringify(mob));
await shot('filterpanel-mobile-sheet.png');
await click('#filterBackdrop');
s = await ev(snapExpr);
check('Mobile backdrop closes sheet', !s.panelOpen && s.expanded === 'false', JSON.stringify(s));

// 10. Control row height and multi-width overflow (panel open + closed)
const layout = await ev(`(() => {
  const c = document.querySelector('.controls').getBoundingClientRect();
  const tr = document.querySelector('#filterTrigger').getBoundingClientRect();
  const sb = document.querySelector('.search-box').getBoundingClientRect();
  return { h: Math.round(c.height), sameRow: Math.abs(tr.top - sb.top) < 4 };
})()`);
check('Mobile 390 filter bar compact (<=108px, search + trigger on row 1)', layout.h <= 108 && layout.sameRow, JSON.stringify(layout));

let issues = [];
for (const w of [320, 360, 390, 480, 520, 640, 699, 700, 768, 980, 1024, 1280, 1440]) {
  await setViewport(w, 900, w < 700);
  const o1 = await ev(`document.documentElement.scrollWidth - innerWidth`);
  await click('#filterTrigger');
  const o2 = await ev(`document.documentElement.scrollWidth - innerWidth`);
  await click('#filterClose');
  if (o1 > 0 || o2 > 0) issues.push([w, o1, o2]);
}
check('No horizontal overflow at 13 widths (panel open and closed)', issues.length === 0, JSON.stringify(issues));

// 10b. U2: the search placeholder must fit the input at every width (it cannot ellipsize).
let phIssues = [];
for (const w of [320, 360, 380, 390, 519, 520, 700, 1440]) {
  await setViewport(w, 900, w < 700);
  await new Promise(r => setTimeout(r, 120));
  const ph = await ev(`(() => {
    const inp = document.querySelector('#searchInput'); const cs = getComputedStyle(inp);
    const c = document.createElement('canvas').getContext('2d'); c.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    return { text: inp.placeholder, need: Math.ceil(c.measureText(inp.placeholder).width), avail: inp.clientWidth, fs: parseFloat(cs.fontSize) };
  })()`);
  if (!ph.text || ph.need > ph.avail || ph.fs < 16) phIssues.push([w, ph]);
}
check('搜索占位在所有宽度不被截断（文本宽 ≤ 输入可用宽，字号不缩小到 16px 以下）', phIssues.length === 0, JSON.stringify(phIssues));

// 11. Dark theme panel surface
await setViewport(1440, 1000, false);
await ev(`localStorage.setItem('final-exam-schedule-theme', 'light'); location.reload();`);
await new Promise(r => setTimeout(r, 700));
await click('#themeToggle');
await click('#filterTrigger');
let dark = await ev(`(() => ({ theme: document.documentElement.dataset.theme, bg: getComputedStyle(document.querySelector('#filterPanel')).backgroundColor, color: getComputedStyle(document.querySelector('#filterPanel')).color }))()`);
check('Dark theme panel uses dark cell surface', dark.theme === 'dark' && dark.bg === 'rgb(28, 28, 30)', JSON.stringify(dark));
await shot('filterpanel-desktop-dark.png');

await click('#filterClose');
check('No console / runtime errors', errors.length === 0, JSON.stringify(errors));
// U6: stats separators and the narrow results-bar
{
  await setViewport(1440, 900, false);
  await ev(`localStorage.setItem('final-exam-schedule-theme', 'light'); location.reload();`);
  await new Promise(r => setTimeout(r, 700));
  const sep = await ev(`(() => { const el = document.querySelector('#statsLine span + span'); return el ? getComputedStyle(el, '::before').color : null; })()`);
  check('统计行「·」分隔符使用次级文字色（不再用 --separator 画线色）', sep === 'rgba(60, 60, 67, 0.8)', String(sep));
  let bars = [];
  for (const w of [360, 390, 480]) {
    await setViewport(w, 900, w < 700);
    await new Promise(r => setTimeout(r, 200));
    const h = await ev(`Math.round(document.querySelector('.results-bar').getBoundingClientRect().height)`);
    bars.push([w, h]);
  }
  check('360–480 下统计栏保持单行（高度 ≤ 22px）', bars.every(b => b[1] <= 22), JSON.stringify(bars));
  const h320 = await (async () => { await setViewport(320, 900, true); await new Promise(r => setTimeout(r, 200)); return ev(`Math.round(document.querySelector('.results-bar').getBoundingClientRect().height)`); })();
  check('320 下统计栏最多两行（高度 ≤ 42px，原为 65px 三行）', h320 <= 42, String(h320));
}

const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(f => console.log('FAILED -> ' + f.name + ' :: ' + f.detail));
close();
process.exit(failed.length ? 1 : 0);
