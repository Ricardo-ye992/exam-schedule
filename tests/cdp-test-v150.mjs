// v1.5.0 additions:
//  V8  docs/announcements.json → version.json → 更新日志 dialog shows plain-Chinese summaries
//  L3  calendar subscription dialog (public URL, default OFF)
//  V6  storage schema marker, legacy data handled, newer-schema data → read-only
import { createHarness } from './harness.mjs';
import { connect, CLOCK_SHIM_SOURCE } from './cdp-client.mjs';

const harness = createHarness();
await harness.ensureBrowser();
const { send, ev, errors, close } = await connect(harness);
const wait = (ms) => new Promise(r => setTimeout(r, ms));

const results = [];
function check(name, cond, detail = '') {
  results.push({ name, pass: !!cond, detail });
  console.log((cond ? 'PASS' : 'FAIL') + '  ' + name + (detail !== '' ? '  -> ' + detail : ''));
}

await send('Page.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: CLOCK_SHIM_SOURCE });
await send('Runtime.enable');
await send('Log.enable');
await send('Page.navigate', { url: harness.url() });
await wait(900);
await ev(`localStorage.clear(); location.reload();`).catch(() => {});
await wait(900);

// ---------- V6: a fresh save writes the schema marker ----------
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(300);
await ev(`(() => { const set = (id, v) => { const el = document.querySelector(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }; set('#courseInput', '模式测试'); set('#locationInput', 'A101'); set('#dateInput', '2027-03-01'); set('#startInput', '09:00'); set('#endInput', '11:00'); document.querySelector('#examForm').requestSubmit(); })()`);
await wait(450);
let s = await ev(`({ schema: localStorage.getItem('final-exam-schedule-schema'), stored: JSON.parse(localStorage.getItem('final-exam-schedule-v2') || '[]').length, toast: document.querySelector('#toastText').textContent })`);
check('V6: saving writes the schema marker and the exam list', s.schema === '1' && s.stored >= 1 && /已添加/.test(s.toast), JSON.stringify(s));

// ---------- V6: legacy data without a marker still loads and gets marked on next save ----------
await ev(`(() => { localStorage.removeItem('final-exam-schedule-schema'); localStorage.setItem('final-exam-schedule-v2', JSON.stringify([{ id: 'legacy-1', course: '旧数据课程', datetime: '2027-04-01T09:00', endTime: '11:00', location: 'B202', type: '闭卷', status: 'pending', locked: false }])); location.reload(); })()`);
await wait(650);
s = await ev(`({ courses: [...document.querySelectorAll('.exam-course')].map(e => e.textContent), bannerHidden: document.querySelector('#readOnlyBanner').hidden, schema: localStorage.getItem('final-exam-schedule-schema') })`);
check('V6: legacy data (no schema marker) loads normally, no read-only banner',
  JSON.stringify(s.courses) === JSON.stringify(['旧数据课程']) && s.bannerHidden && s.schema === null, JSON.stringify(s));
await ev(`document.querySelector('.exam-card[data-id="legacy-1"] .edit-btn').click()`);
await wait(320);
await ev(`(() => { const el = document.querySelector('#notesInput'); el.value = '迁移后写入'; el.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#examForm').requestSubmit(); })()`);
await wait(450);
s = await ev(`({ schema: localStorage.getItem('final-exam-schedule-schema'), notes: JSON.parse(localStorage.getItem('final-exam-schedule-v2') || '[]')[0].notes })`);
check('V6: after the first save the legacy data carries the current schema marker', s.schema === '1' && s.notes === '迁移后写入', JSON.stringify(s));

// ---------- V6: data from a newer schema → read-only ----------
await ev(`(() => { localStorage.setItem('final-exam-schedule-schema', '99'); localStorage.setItem('final-exam-schedule-v2', JSON.stringify([{ id: 'new-1', course: '新版数据课程', datetime: '2027-05-01T09:00', endTime: '11:00', location: 'C303', type: '闭卷', status: 'pending', locked: false, futureField: true }])); location.reload(); })()`);
await wait(650);
s = await ev(`({ courses: [...document.querySelectorAll('.exam-course')].map(e => e.textContent), bannerHidden: document.querySelector('#readOnlyBanner').hidden, toast: document.querySelector('#toastText').textContent })`);
check('V6: newer-schema data shows a read-only banner and a toast, data still visible',
  JSON.stringify(s.courses) === JSON.stringify(['新版数据课程']) && !s.bannerHidden && /只读/.test(s.toast), JSON.stringify(s));
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(280);
s = await ev(`({ dialogOpen: document.querySelector('#examDialog').open, toast: document.querySelector('#toastText').textContent })`);
check('V6: in read-only mode the add sheet refuses to open and explains why', !s.dialogOpen && /只读/.test(s.toast), JSON.stringify(s));
await ev(`document.querySelector('.exam-card[data-id="new-1"] .status-toggle').click()`);
await wait(380);
s = await ev(`({ stored: JSON.parse(localStorage.getItem('final-exam-schedule-v2') || '[]')[0], schema: localStorage.getItem('final-exam-schedule-schema') })`);
check('V6: read-only mode never overwrites the newer data (status edit does not persist)',
  s.stored.status === 'pending' && s.schema === '99', JSON.stringify(s));

// ---------- F1: every write entry point is refused in read-only mode (no fake success) ----------
let roEntry = [];
{
  const click = async (sel) => { await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (e) e.click(); })()`); await wait(320); };
  const probe = async (name) => {
    const r = await ev(`({ toast: document.querySelector('#toastText').textContent, dialogs: [...document.querySelectorAll('dialog[open]')].map(d => d.id), stored: (JSON.parse(localStorage.getItem('final-exam-schedule-v2') || '[]')[0] || {}).status || null, schema: localStorage.getItem('final-exam-schedule-schema') })`);
    const ok = r.dialogs.length === 0 && /只读/.test(r.toast) && r.schema === '99' && r.stored === 'pending' &&
      !/已删除|已保存|已标记|已合并|已添加/.test(r.toast);
    roEntry.push([name, ok, r]);
  };
  await click('.exam-card[data-id="new-1"] .status-toggle'); await probe('set-status');
  await click('.exam-card[data-id="new-1"] .edit-btn'); await probe('edit');
  await click('.exam-card[data-id="new-1"] .delete-btn'); await probe('delete');
  await click('#importBackupBtn'); await probe('backup-import');
  await click('#openBulkBtn'); await probe('bulk-import');
}
check('F1: read-only mode refuses set-status / edit / delete / backup import / bulk import with the read-only toast (no fake success)',
  roEntry.every(x => x[1]), JSON.stringify(roEntry.map(x => [x[0], x[1]])));

// empty-state buttons also refused (add / bulk-import links live in the empty template)
await ev(`(() => { localStorage.setItem('final-exam-schedule-schema', '99'); localStorage.setItem('final-exam-schedule-v2', '[]'); location.reload(); })()`);
await wait(650);
await ev(`(() => { const e = document.querySelector('[data-action="add"]'); if (e) e.click(); })()`);
await wait(300);
let emptyAdd = await ev(`({ dialogs: [...document.querySelectorAll('dialog[open]')].map(d => d.id), toast: document.querySelector('#toastText').textContent, schema: localStorage.getItem('final-exam-schedule-schema') })`);
await ev(`(() => { const e = document.querySelector('[data-action="bulk-import"]'); if (e) e.click(); })()`);
await wait(300);
let emptyBulk = await ev(`({ dialogs: [...document.querySelectorAll('dialog[open]')].map(d => d.id), toast: document.querySelector('#toastText').textContent, schema: localStorage.getItem('final-exam-schedule-schema') })`);
check('F1: read-only mode also refuses the empty-state 添加第一场考试 / 批量导入 links',
  emptyAdd.dialogs.length === 0 && /只读/.test(emptyAdd.toast) && emptyAdd.schema === '99' &&
  emptyBulk.dialogs.length === 0 && /只读/.test(emptyBulk.toast) && emptyBulk.schema === '99',
  JSON.stringify({ emptyAdd, emptyBulk }));

// ---------- U12: read-only mode never auto-shows 本次更新 and never writes seen ----------
await ev(`localStorage.setItem('final-exam-schedule-schema', '99'); localStorage.setItem('final-exam-schedule-seen-version', '1.0.0'); localStorage.setItem('final-exam-schedule-v2', JSON.stringify([{ id: 'new-2', course: '只读课程', datetime: '2027-05-01T09:00', endTime: '11:00', location: 'C303', type: '闭卷', status: 'pending', locked: false }])); location.reload();`);
await wait(900);
let roU12 = await ev(`({ open: document.querySelector('#changelogDialog').open, seen: localStorage.getItem('final-exam-schedule-seen-version'), bannerHidden: document.querySelector('#readOnlyBanner').hidden })`);
check('U12: in read-only mode 本次更新 is not auto-shown and the seen key is untouched',
  !roU12.open && roU12.seen === '1.0.0' && !roU12.bannerHidden, JSON.stringify(roU12));

// ---------- V8: 版本历史记录 dialog shows entries even on file:// (falls back gracefully) ----------
await ev(`localStorage.clear(); location.reload();`);
await wait(600);
await ev(`document.querySelector('#versionBtn').click()`);
await wait(400);
s = await ev(`({ open: document.querySelector('#changelogDialog').open, body: document.querySelector('#changelogBody').textContent, empty: !!document.querySelector('.changelog-empty') })`);
check('V8: on file:// the 版本历史记录 dialog still opens and explains there is nothing to show (no fetch available)',
  s.open && (s.empty || s.body.length > 0), JSON.stringify({ open: s.open, empty: s.empty }));
await ev(`document.querySelector('#closeChangelogBtn').click()`);
await wait(200);

// ---------- L3: 日历订阅 dialog exists in the footer ----------
await ev(`document.querySelector('#feedBtn').click()`);
await wait(300);
s = await ev(`({ open: document.querySelector('#feedDialog').open, warn: document.querySelector('#feedWarning').textContent, url: document.querySelector('#feedUrl').textContent })`);
check('L3: 日历订阅 dialog explains the public URL and that the feed is off by default',
  s.open && /公开/.test(s.warn) && /默认关闭/.test(s.warn) && /https/.test(s.warn) === false, JSON.stringify(s));
await ev(`document.querySelector('#closeFeedBtn').click()`);
await wait(200);

check('No console / runtime errors', errors.filter(e => !/^Warning: Parameter not found: /.test(String(e))).length === 0, JSON.stringify(errors.slice(0, 3)));
const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(f => console.log('FAILED -> ' + f.name + ' :: ' + f.detail));
close();
process.exit(failed.length ? 1 : 0);
