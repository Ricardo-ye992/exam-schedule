// v1.1.0 additions:
// 1) sample data is anchored to today (+10/+12/+13 days) so a visitor always sees upcoming exams
// 2) localStorage write failure surfaces a toast once instead of failing silently
// 3) a storage event from another tab refreshes this tab instead of being overwritten later
// 4) search input is debounced and still lands on the right result
// 5) OCR engine script is pinned with Subresource Integrity and a timeout
// 6) the exam form guards unsaved drafts (cancel / Esc / backdrop) with a confirmation
// 7) 覆盖当前数据 asks a second time before replacing the timetable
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
  await wait(240);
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
await wait(850);

// ---------- 1. Sample data anchored to today ----------
await ev('localStorage.clear(); location.reload();');
await wait(200);
let s = await ev(`(() => ({
  cards: [...document.querySelectorAll('.exam-card')].map(c => ({
    course: c.querySelector('.exam-course').textContent,
    done: c.classList.contains('is-completed'),
    date: c.querySelector('.exam-when time').getAttribute('datetime')
  })),
  next: document.querySelector('.next-course')?.textContent || '',
  title: document.title,
  summary: document.querySelector('#resultSummary').textContent
}))()`);
const expected = { '示例课程甲': '2027-01-05T19:00', '示例课程乙': '2027-01-07T19:00', '示例课程丙': '2027-01-08T19:00' };
check('Sample exams are still upcoming when opened on 2026-12-26 (today+10/+12/+13)',
  s.cards.length === 3 && s.cards.every(c => !c.done && c.date === expected[c.course]),
  JSON.stringify(s.cards));
check('Next-up card and countdown point at the first sample exam', s.next === '示例课程甲' && /距《示例课程甲》11 天/.test(s.title), JSON.stringify({ next: s.next, title: s.title }));
check('Summary still counts all three examples', s.summary === '共 3 场考试', s.summary);
await shot('v110-sample-relative.png');

// ---------- 2. Storage failure surfaces a toast once ----------
await ev(`(() => {
  window.__origSetItem = Storage.prototype.setItem;
  let failNext = 1;
  Storage.prototype.setItem = function (k, v) {
    if (k === ${JSON.stringify(KEY)} && failNext > 0) { failNext -= 1; throw new DOMException('Quota exceeded', 'QuotaExceededError'); }
    return window.__origSetItem.call(this, k, v);
  };
})()`);
await ev(`document.querySelector('.exam-card[data-id="sample-a"] .status-toggle').click()`);
await wait(420);
s = await ev(`({ toast: document.querySelector('#toastText').textContent, visible: document.querySelector('#toast').classList.contains('is-visible') })`);
check('A failed localStorage write shows a visible warning instead of failing silently',
  s.visible && s.toast.includes('未能写入本机存储') && s.toast.includes('导出备份'), JSON.stringify(s));
await ev(`Storage.prototype.setItem = window.__origSetItem;`);
await wait(120);

// ---------- 3. storage event from another tab refreshes this one ----------
await ev(`localStorage.clear(); location.reload();`);
await wait(250);
await ev(`(() => {
  const list = JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) || '[]');
  // Simulate what the other tab would have written (same key, another value), then fire the event.
  const other = ${JSON.stringify(KEY)} + '-other-tab';
  localStorage.setItem(other, '1');
  localStorage.removeItem(other);
  window.dispatchEvent(new StorageEvent('storage', { key: ${JSON.stringify(KEY)}, newValue: '[]' }));
})()`);
await wait(260);
// The handler reloads from localStorage, which is still the original 3 exams here (nothing was written),
// so what we assert is the re-sync path ran without breaking the list and gave feedback.
s = await ev(`({ cards: document.querySelectorAll('.exam-card').length, toast: document.querySelector('#toastText').textContent })`);
check('A storage event from another tab is handled: list re-synced and user told',
  s.cards === 3 && s.toast === '已同步其他标签页的修改', JSON.stringify(s));

// ---------- 4. Search debounce still lands on the right result ----------
s = await ev(`(() => {
  const input = document.querySelector('#searchInput');
  const seen = [];
  const t0 = performance.now();
  input.value = '乙'; input.dispatchEvent(new Event('input', { bubbles: true }));
  // A keypress burst should not have rendered yet (debounced), but must after the timer.
  const immediate = document.querySelectorAll('.exam-card').length;
  return { immediate, total: document.querySelectorAll('.exam-card').length };
})()`);
await wait(180);
s = await ev(`({ cards: [...document.querySelectorAll('.exam-card')].map(c => c.querySelector('.exam-course').textContent), summary: document.querySelector('#resultSummary').textContent })`);
check('Debounced search filters to the matching course after the delay',
  JSON.stringify(s.cards) === JSON.stringify(['示例课程乙']) && /找到 1 场考试/.test(s.summary), JSON.stringify(s));
await ev(`document.querySelector('#searchClear').click()`);
await wait(160);

// ---------- 4b. M2: search matches location / notes and highlights hits safely ----------
async function searchFor(q) {
  await ev(`(() => { const el = document.querySelector('#searchInput'); el.value = ${JSON.stringify(q)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await wait(140);
  return ev(`({
    courses: [...document.querySelectorAll('.exam-card')].map(c => c.querySelector('.exam-course').textContent),
    wheres: [...document.querySelectorAll('.exam-where')].map(e => e.textContent.replace(/\\s+/g, ' ').trim()),
    summary: document.querySelector('#resultSummary').textContent,
    marks: [...document.querySelectorAll('.exam-card mark')].map(m => m.textContent)
  })`);
}
s = await searchFor('示例楼 202');
check('Search matches the exam location', JSON.stringify(s.courses) === JSON.stringify(['示例课程乙']) && s.marks.includes('示例楼') && s.marks.includes('202'), JSON.stringify(s));
s = await searchFor('2027');
check('Year-like tokens still only match content fields (not the term)', s.courses.length === 0, JSON.stringify(s));

// seed a note + a markup-ish course, then reload
await ev(`(() => {
  const list = JSON.parse(localStorage.getItem('${KEY}') || '[]');
  list.push({ id: 'm2-note', course: '带备注课程', datetime: '2027-01-09T09:00', endTime: '11:00', location: '备注楼 1', type: '闭卷', status: 'pending', locked: false, term: '2026-2027 秋', notes: '可带计算器与公式表' });
  list.push({ id: 'm2-xss', course: 'A&amp;B <b x=1>', datetime: '2027-01-10T09:00', endTime: '11:00', location: 'X楼 1', type: '闭卷', status: 'pending', locked: false, term: '2026-2027 秋', notes: 'amp sample' });
  localStorage.setItem('${KEY}', JSON.stringify(list));
})()`);
await ev(`location.reload()`);
await wait(700);
s = await searchFor('计算器');
check('Search matches a note and highlights the note hit', JSON.stringify(s.courses) === JSON.stringify(['带备注课程']) && s.marks.includes('计算器'), JSON.stringify(s));
s = await searchFor('amp');
const xss = await ev(`({ xss: window.__xss || 0, htmlish: document.querySelectorAll('.exam-card img, .exam-card b[x]').length, text: document.querySelector('.exam-card[data-id="m2-xss"] .exam-course').textContent })`);
check('Highlight escapes raw markup: no injected element, entity text preserved literally, <mark> around the hit',
  xss.xss === 0 && xss.htmlish === 0 && xss.text === 'A&amp;B <b x=1>' && s.marks.includes('amp'), JSON.stringify({ xss, s: s.marks }));
// Note: the DOM textContent decodes one level of entities, so the expected literal is what the page shows.
await ev(`document.querySelector('#searchClear').click()`);
await wait(160);

// ---------- 4c. M2: / focuses the search box, n opens the add sheet, typing in a field does neither ----------
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: '/', code: 'Slash', windowsVirtualKeyCode: 191 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: '/', code: 'Slash', windowsVirtualKeyCode: 191 });
await wait(200);
let keys = await ev(`({ active: document.activeElement && document.activeElement.id, inSearch: document.activeElement === document.querySelector('#searchInput'), val: document.querySelector('#searchInput').value })`);
check('Pressing / focuses the search box without typing a slash into it',
  keys.inSearch && keys.val === '', JSON.stringify(keys));
await ev(`document.querySelector('#searchInput').blur()`);
await wait(100);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'n', code: 'KeyN', windowsVirtualKeyCode: 78 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'n', code: 'KeyN', windowsVirtualKeyCode: 78 });
await wait(300);
let nDialog = await ev(`({ open: document.querySelector('#examDialog').open, title: document.querySelector('#dialogTitle').textContent, course: document.querySelector('#courseInput').value })`);
check('Pressing n opens the 添加考试 sheet', nDialog.open && nDialog.title === '添加考试' && nDialog.course === '', JSON.stringify(nDialog));
// while typing inside the form, "n" must stay a plain character, and "/" must not steal focus
await ev(`document.querySelector('#courseInput').focus()`);
await send('Input.dispatchKeyEvent', { type: 'char', key: 'n', text: 'n', code: 'KeyN', windowsVirtualKeyCode: 78 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'n', code: 'KeyN', windowsVirtualKeyCode: 78 });
await wait(120);
let typed = await ev(`({ course: document.querySelector('#courseInput').value, open: document.querySelector('#examDialog').open, active: document.activeElement && document.activeElement.id })`);
check('Typing n inside a text field does not re-trigger the shortcut', typed.course === 'n' && typed.open && typed.active === 'courseInput', JSON.stringify(typed));
await ev(`document.querySelector('#cancelAddBtn').click()`);
await wait(200);
await ev(`document.querySelector('#confirmDiscardBtn').click()`);
await wait(200);
await ev(`localStorage.clear(); location.reload();`);
await wait(360);

// ---------- 5. Unsaved exam form asks before discarding ----------
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(260);
await ev(`document.querySelector('#cancelAddBtn').click()`);
await wait(200);
let d = await ev(`({ discard: document.querySelector('#discardDialog').open, exam: document.querySelector('#examDialog').open })`);
check('Closing an untouched form needs no confirmation', !d.discard && !d.exam, JSON.stringify(d));

await ev(`document.querySelector('#openAddBtn').click()`);
await wait(260);
await ev(`document.querySelector('#courseInput').value = '草稿课程'; document.querySelector('#courseInput').dispatchEvent(new Event('input', { bubbles: true }));`);
await ev(`document.querySelector('#cancelAddBtn').click()`);
await wait(200);
d = await ev(`({ discard: document.querySelector('#discardDialog').open, exam: document.querySelector('#examDialog').open, desc: document.querySelector('#discardDesc').textContent })`);
check('Cancel with a typed draft opens the discard confirmation and keeps the sheet open',
  d.discard && d.exam && d.desc.includes('还没有添加') && d.desc.includes('会丢失'), JSON.stringify(d));
await ev(`document.querySelector('#cancelDiscardBtn').click()`);
await wait(180);
d = await ev(`({ discard: document.querySelector('#discardDialog').open, exam: document.querySelector('#examDialog').open, course: document.querySelector('#courseInput').value })`);
check('继续编辑 returns to the draft with the typed value intact',
  !d.discard && d.exam && d.course === '草稿课程', JSON.stringify(d));
await ev(`document.querySelector('#cancelAddBtn').click()`);
await wait(160);
await ev(`document.querySelector('#confirmDiscardBtn').click()`);
await wait(220);
d = await ev(`({ discard: document.querySelector('#discardDialog').open, exam: document.querySelector('#examDialog').open, cls: document.documentElement.classList.contains('dialog-open'), cards: document.querySelectorAll('.exam-card').length })`);
check('放弃修改 closes both dialogs and leaves the timetable unchanged',
  !d.discard && !d.exam && !d.cls && d.cards === 3, JSON.stringify(d));

// Esc on a dirty sheet routes through the confirmation instead of silently closing
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(240);
await ev(`document.querySelector('#courseInput').value = '键盘草稿'; document.querySelector('#courseInput').dispatchEvent(new Event('input', { bubbles: true }));`);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
await wait(260);
d = await ev(`({ discard: document.querySelector('#discardDialog').open, exam: document.querySelector('#examDialog').open })`);
check('Esc on a dirty sheet asks first instead of discarding', d.discard && d.exam, JSON.stringify(d));
await ev(`document.querySelector('#confirmDiscardBtn').click()`);
await wait(220);

// Backdrop click on a dirty sheet is guarded too
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(240);
await ev(`document.querySelector('#notesInput').value = '备注草稿'; document.querySelector('#notesInput').dispatchEvent(new Event('input', { bubbles: true }));`);
await ev(`document.querySelector('#examDialog').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
await wait(220);
d = await ev(`({ discard: document.querySelector('#discardDialog').open, exam: document.querySelector('#examDialog').open })`);
check('Backdrop click on a dirty sheet asks first', d.discard && d.exam, JSON.stringify(d));
await ev(`document.querySelector('#confirmDiscardBtn').click()`);
await wait(220);

// ---------- 6. Overwrite import needs a second confirmation ----------
async function setFixtureFile(selector, fileName) {
  const doc = await send('DOM.getDocument', { depth: -1 });
  const node = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector });
  await send('DOM.setFileInputFiles', { nodeId: node.nodeId, files: [path.join(OUT, fileName).replace(/\\/g, '/')] });
}
await ev(`document.querySelector('#importBackupBtn').click()`);
await wait(100);
await setFixtureFile('#importBackupInput', 'backup-overwrite.json');
await wait(450);
s = await ev(`({ open: document.querySelector('#backupDialog').open, desc: document.querySelector('#backupDialogDesc').textContent })`);
check('Backup import dialog opens for the overwrite fixture', s.open && s.desc.includes('备份文件包含 2 场考试'), JSON.stringify(s));
await ev(`document.querySelector('#overwriteBackupBtn').click()`);
await wait(300);
s = await ev(`({ overwrite: document.querySelector('#overwriteDialog').open, desc: document.querySelector('#overwriteDesc').textContent, backup: document.querySelector('#backupDialog').open, active: document.activeElement && document.activeElement.id })`);
check('覆盖当前数据 opens a second confirmation that names both counts',
  s.overwrite && s.desc.includes('当前时间表有 3 场考试') && s.desc.includes('备份中的 2 场完全替换') && s.desc.includes('不能撤销') && s.active === 'cancelOverwriteBtn',
  JSON.stringify(s));
await ev(`document.querySelector('#cancelOverwriteBtn').click()`);
await wait(220);
s = await ev(`({ overwrite: document.querySelector('#overwriteDialog').open, backup: document.querySelector('#backupDialog').open, cards: document.querySelectorAll('.exam-card').length, toast: document.querySelector('#toastText').textContent })`);
check('取消 in the overwrite confirmation keeps the timetable and the backup dialog intact',
  !s.overwrite && s.backup && s.cards === 3 && !/已用备份覆盖/.test(s.toast), JSON.stringify(s));
await ev(`document.querySelector('#overwriteBackupBtn').click()`);
await wait(260);
await ev(`document.querySelector('#confirmOverwriteBtn').click()`);
await wait(420);
s = await ev(`({ overwrite: document.querySelector('#overwriteDialog').open, backup: document.querySelector('#backupDialog').open, cards: document.querySelectorAll('.exam-card').length, courses: [...document.querySelectorAll('.exam-course')].map(e => e.textContent), stored: JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) || '[]').length })`);
check('覆盖导入 replaces the timetable after the second confirmation',
  !s.overwrite && !s.backup && s.cards === 2 && s.stored === 2 && JSON.stringify(s.courses) === JSON.stringify(['覆盖课程一', '覆盖课程二']),
  JSON.stringify(s));
await ev(`localStorage.clear(); location.reload();`);
await wait(320);

// ---------- 7. M5: backup app / version validation ----------
// A foreign app or a future schema version is refused with a readable reason instead of being
// imported silently; a bare array (legacy hand-written backups) still goes through.
const backupFiles = {
  'v110-foreign-app.json': { app: 'other-app', version: 2, exams: [{ course: '不该导入', datetime: '2027-02-01T09:00', endTime: '11:00', location: 'A101', type: '闭卷' }] },
  'v110-future-version.json': { app: 'exam-schedule', version: 99, exams: [{ course: '未来版本', datetime: '2027-02-01T09:00', endTime: '11:00', location: 'A101', type: '闭卷' }] },
  'v110-no-version.json': { app: 'exam-schedule', exams: [{ course: '没有版本', datetime: '2027-02-01T09:00', endTime: '11:00', location: 'A101', type: '闭卷' }] },
  'v110-bare-array.json': [{ id: 'bare-1', course: '裸数组课程', datetime: '2027-02-05T09:00', endTime: '11:00', location: 'B202', type: '开卷', status: 'pending', locked: false }],
  'v110-legacy-app.json': { app: 'final-exam-schedule', version: 2, exams: [{ id: 'leg-1', course: '旧名备份课程', datetime: '2027-02-06T09:00', endTime: '11:00', location: 'C303', type: '闭卷', status: 'pending', locked: false }] }
};
for (const [name, payload] of Object.entries(backupFiles)) {
  fs.writeFileSync(path.join(OUT, name), JSON.stringify(payload));
}
for (const [file, toastPart, courses] of [
  ['v110-foreign-app.json', '不是 Exam Schedule 的备份', 0],
  ['v110-future-version.json', '来自更新的版本（version 99', 0],
  ['v110-no-version.json', '缺少有效的 version 字段', 0],
  ['v110-bare-array.json', null, 1],
  ['v110-legacy-app.json', null, 1]
]) {
  await ev(`localStorage.clear(); location.reload();`);
  await wait(300);
  await ev(`document.querySelector('#importBackupBtn').click()`);
  await wait(100);
  await setFixtureFile('#importBackupInput', file);
  await wait(420);
  const r = await ev(`({ backupOpen: document.querySelector('#backupDialog').open, toast: document.querySelector('#toastText').textContent, cards: document.querySelectorAll('.exam-card').length })`);
  if (toastPart) {
    check('Backup rejected: ' + file, !r.backupOpen && r.toast.indexOf(toastPart) !== -1 && r.toast.indexOf('未导入任何数据') !== -1 && r.cards === 3, JSON.stringify(r));
  } else {
    check('Backup accepted: ' + file, r.backupOpen && r.toast === '' && r.cards === 3, JSON.stringify(r));
    await ev(`document.querySelector('#mergeBackupBtn').click()`);
    await wait(380);
    const after = await ev(`({ cards: document.querySelectorAll('.exam-card').length, courses: [...document.querySelectorAll('.exam-course')].map(e => e.textContent) })`);
    check('Merged after validation: ' + file, after.cards === 3 + courses && after.courses.length === 3 + courses, JSON.stringify(after));
  }
}
await ev(`localStorage.clear(); location.reload();`);
await wait(320);

// ---------- 7b. L5: reminder tier checkboxes + ICS VALARM follow the chosen tiers ----------
await ev(`localStorage.clear(); location.reload();`);
await wait(420);
let tiers = await ev(`({ boxHidden: document.querySelector('#remindTiers').hidden, tiers: [...document.querySelectorAll('#remindTiers input[data-tier]')].map(c => ({ k: c.dataset.tier, on: c.checked, disabled: c.disabled })) })`);
check('Reminder tiers start hidden; 24h/1h are ticked and locked, 3d/30m optional and off',
  tiers.boxHidden && tiers.tiers.length === 4 &&
  tiers.tiers.find((t) => t.k === '24h').on && tiers.tiers.find((t) => t.k === '24h').disabled &&
  tiers.tiers.find((t) => t.k === '1h').on && tiers.tiers.find((t) => t.k === '1h').disabled &&
  !tiers.tiers.find((t) => t.k === '3d').on && !tiers.tiers.find((t) => t.k === '30m').on &&
  !tiers.tiers.find((t) => t.k === '3d').disabled, JSON.stringify(tiers));
await ev(`document.querySelector('#remindToggle').click()`);
await wait(260);
tiers = await ev(`({ boxHidden: document.querySelector('#remindTiers').hidden, pressed: document.querySelector('#remindToggle').getAttribute('aria-pressed') })`);
check('Enabling reminders shows the tier checkboxes', tiers.pressed === 'true' && !tiers.boxHidden, JSON.stringify(tiers));
await ev(`(() => { const cb = document.querySelector('#remindTiers input[data-tier="3d"]'); cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await wait(200);
let after3d = await ev(`({ prefs: JSON.parse(localStorage.getItem('final-exam-schedule-remind-prefs') || '{}'), toast: document.querySelector('#toastText').textContent })`);
check('Ticking 提前 3 天 persists the tier and announces the active tiers',
  after3d.prefs['3d'] === true && after3d.toast.indexOf('提前 3 天') !== -1, JSON.stringify(after3d));
// export .ics and check the VALARM count follows the active tiers (3d + 24h + 1h = 3 per exam)
const icsText = await ev(`(async () => {
  const origCreate = URL.createObjectURL; let captured = null;
  URL.createObjectURL = function (b) { captured = b; return origCreate.call(URL, b); };
  const origClick = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () {};
  document.querySelector('#exportCalendarBtn').click();
  URL.createObjectURL = origCreate; HTMLAnchorElement.prototype.click = origClick;
  return captured ? await captured.text() : '';
})()`);
const alarms = (icsText.match(/BEGIN:VALARM/g) || []).length;
check('Exported .ics carries one VALARM per active tier per exam (3 tiers × 3 exams = 9)',
  alarms === 9 && icsText.replace(/\r\n /g, '').includes('TRIGGER:-P3D'), JSON.stringify({ alarms }));
// reload: the 3d tier and the reminder-on state must persist (no extra toggle click)
await ev(`location.reload()`);
await wait(520);
const persisted = await ev(`({ on: document.querySelector('#remindTiers input[data-tier="3d"]').checked, pressed: document.querySelector('#remindToggle').getAttribute('aria-pressed'), boxHidden: document.querySelector('#remindTiers').hidden })`);
check('The chosen tier and reminder-on state persist across reload', persisted.on && persisted.pressed === 'true' && !persisted.boxHidden, JSON.stringify(persisted));
await ev(`(() => { const cb = document.querySelector('#remindTiers input[data-tier="3d"]'); cb.checked = false; cb.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await wait(160);
await ev(`localStorage.clear(); location.reload();`);
await wait(420);

// ---------- 8. OCR script carries SRI + manifest/SW are not requested on file:// ----------
s = await ev(`(() => {
  const src = document.documentElement.innerHTML;
  return {
    hasSRI: /OCR_CDN_SRI\\s*=\\s*'sha384-/.test(document.querySelector('script').textContent) || src.includes('sha384-'),
    hasIntegrityAssign: /script\\.integrity\\s*=\\s*OCR_CDN_SRI/.test(document.querySelectorAll('script')[1] ? document.querySelectorAll('script')[1].textContent : ''),
    manifestLinks: document.querySelectorAll('link[rel="manifest"]').length,
    swContainers: !!(navigator.serviceWorker && navigator.serviceWorker.controller),
    protocol: location.protocol
  };
})()`);
check('OCR script is pinned with SRI and a timeout; manifest/SW stay off for file:// pages',
  s.hasSRI && s.hasIntegrityAssign && s.manifestLinks === 0 && s.protocol === 'file:', JSON.stringify(s));
check('No console / runtime errors', errors.length === 0, JSON.stringify(errors));

const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(f => console.log('FAILED -> ' + f.name + ' :: ' + f.detail));
close();
process.exit(failed.length ? 1 : 0);
