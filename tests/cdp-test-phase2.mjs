import fs from 'node:fs';
import path from 'node:path';
import { createHarness, makeReloadSafeEv, testDateKey } from './harness.mjs';
const harness = createHarness();
await harness.ensureBrowser();
const OUT = harness.outDir();
const FILE_URL = harness.url();

const KEY = 'final-exam-schedule-v2';
const TODAY = testDateKey();
const REMIND_KEY = 'final-exam-schedule-remind';
const REMINDED_KEY = 'final-exam-schedule-reminded';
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

const initScript = `(function () {
  var RealDate = Date;
  /* Frozen base instant (2026-12-26 10:00) + offset set by __setOffsetMs, so the
     suite means the same thing whatever the wall clock says. */
  var fixed = new RealDate(2026, 11, 26, 10, 0, 0).getTime();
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
  window.__notifications = [];
  window.__notify = { permission: 'granted', requests: 0, grantOnAsk: true };
  function FakeNotification(title, opts) {
    this.title = title;
    this.options = opts || {};
    window.__notifications.push({ title: title, body: this.options.body || '', tag: this.options.tag || '' });
  }
  Object.defineProperty(FakeNotification, 'permission', { get: function () { return window.__notify.permission; } });
  FakeNotification.requestPermission = function (cb) {
    window.__notify.requests += 1;
    var res = window.__notify.grantOnAsk ? 'granted' : 'denied';
    window.__notify.permission = res;
    if (cb) cb(res);
    return Promise.resolve(res);
  };
  Object.defineProperty(window, 'Notification', { value: FakeNotification, configurable: true, writable: true });
})();`;

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: initScript });
await setViewport(1440, 1000, false);
await send('Page.navigate', { url: FILE_URL });
await wait(400);

async function reloadWithFixture(fixture) {
  if (fixture === undefined) await ev('localStorage.clear()');
  else await ev(`localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(JSON.stringify(fixture))})`);
  await ev('location.reload()');
  await wait(750);
}
// Must match the frozen base inside initScript (2026-12-26 10:00 local), not the wall clock.
const FIXED_NOW = new Date(2026, 11, 26, 10, 0, 0).getTime();
function offsetTo(targetDate) {
  return Math.round(targetDate.getTime() - FIXED_NOW);
}
async function setNow(targetDate) {
  await ev(`window.__setOffsetMs(${offsetTo(targetDate)}); document.dispatchEvent(new Event('visibilitychange'));`);
  await wait(180);
}
async function exportCalendarCapture() {
  return await ev(`(async () => {
    const origCreate = URL.createObjectURL;
    let captured = null;
    URL.createObjectURL = function (blob) { captured = blob; return origCreate.call(URL, blob); };
    const origClick = HTMLAnchorElement.prototype.click;
    let filename = '';
    HTMLAnchorElement.prototype.click = function () { filename = this.download; };
    let clicks = 0;
    document.querySelector('#exportCalendarBtn').click();
    URL.createObjectURL = origCreate;
    HTMLAnchorElement.prototype.click = origClick;
    const text = captured ? await captured.text() : '';
    return { filename, text, downloaded: !!captured, toast: document.querySelector('#toastText').textContent };
  })()`);
}
function unfold(ics) { return ics.replace(/\r\n /g, ''); }
function linesOf(ics) { return ics.split('\r\n'); }
function veventBlocks(ics) {
  const clean = unfold(ics);
  const blocks = [];
  const re = /BEGIN:VEVENT\r\n([\s\S]*?)\r\nEND:VEVENT/g;
  let m;
  while ((m = re.exec(clean)) !== null) blocks.push(m[1]);
  return blocks;
}

// ---------- 1. Footer reminder card ----------
await reloadWithFixture();
let ui = await ev(`(() => {
  const card = document.querySelector('.tools-group[aria-labelledby="remindHeading"]');
  const r = card ? card.getBoundingClientRect() : null;
  const toggle = document.querySelector('#remindToggle');
  const exp = document.querySelector('#exportCalendarBtn');
  return {
    cardTitle: card ? card.querySelector('.tools-group-title').textContent : '',
    visible: !!r && r.width > 0 && r.height > 0,
    toggleLabel: document.querySelector('#remindToggleLabel').textContent,
    togglePressed: toggle.getAttribute('aria-pressed'),
    toggleH: Math.round(toggle.getBoundingClientRect().height),
    exportH: Math.round(exp.getBoundingClientRect().height),
    overflow: document.documentElement.scrollWidth - innerWidth,
    hasFakeNotification: window.Notification.permission === 'granted' && Array.isArray(window.__notifications)
  };
})()`);
check('Tools panel shows the calendar & reminder group with controls',
  ui.cardTitle === '日历与提醒' && ui.visible && ui.toggleLabel === '开启考试提醒' && ui.togglePressed === 'false' &&
  ui.toggleH >= 44 && ui.exportH >= 44 && ui.overflow <= 0 && ui.hasFakeNotification, JSON.stringify(ui));

// ---------- 2. ICS export basic ----------
let exp = await exportCalendarCapture();
let ics = exp.text;
let lines = linesOf(ics);
let maxLineBytes = Math.max(...lines.map(l => Buffer.byteLength(l, 'utf8')));
const blocks = veventBlocks(ics);
let unfolded = unfold(ics);
check('ICS export filename, CRLF, folding and overall structure',
  exp.filename === 'Exam-Schedule-日历-' + TODAY + '.ics' && exp.downloaded &&
  ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n') &&
  maxLineBytes <= 75 && unfolded.includes('BEGIN:VTIMEZONE') && unfolded.includes('TZID:Asia/Shanghai') &&
  unfolded.includes('X-WR-CALNAME:Exam Schedule') &&
  exp.toast === '已导出日历文件（3 场考试，含提前提醒）', JSON.stringify({ filename: exp.filename, maxLineBytes, toast: exp.toast }));
check('ICS contains one event per pending exam with timezone, summary, location and 2 alarms',
  blocks.length === 3 &&
  (unfolded.match(/BEGIN:VALARM/g) || []).length === 6 &&
  (unfolded.match(/TRIGGER:-PT24H/g) || []).length === 3 &&
  (unfolded.match(/TRIGGER:-PT1H/g) || []).length === 3 &&
  blocks[0].includes('UID:sample-a@exam-schedule.local') &&
  blocks[0].includes('DTSTART;TZID=Asia/Shanghai:20270105T190000') &&
  blocks[0].includes('DTEND;TZID=Asia/Shanghai:20270105T210000') &&
  blocks[0].includes('SUMMARY:【闭卷】示例课程甲') &&
  blocks[0].includes('LOCATION:示例楼 101') &&
  blocks[0].includes('DESCRIPTION:明天考试：示例课程甲'),
  JSON.stringify({ count: blocks.length, first: blocks[0] }));
await shot('phase2-footer.png');

// ---------- 3. ICS folding with long course + special characters + filtering ----------
const specialCourse = '超长课程名称用于验证折行、分号;逗号,和反斜杠\\测试';
const fixtureIcs = [
  { id: 'a', course: specialCourse, datetime: '2028-01-02T09:00', endTime: '11:00', location: '综合楼 A101', type: '闭卷', status: 'pending', locked: false },
  { id: 'b', course: '手动已完成课程', datetime: '2028-01-03T09:00', endTime: '11:00', location: 'B101', type: '开卷', status: 'completed', locked: false, manual: true },
  { id: 'c', course: '锁定过期课程', datetime: '2026-01-01T09:00', endTime: '11:00', location: 'C101', type: '闭卷', status: 'completed', locked: true },
  { id: 'd', course: '过期未锁课程', datetime: '2026-01-02T09:00', endTime: '11:00', location: 'D101', type: '闭卷' },
  { id: 'e', course: '无结束时间课程', datetime: '2028-01-04T14:00', location: 'E101', type: '汇报', status: 'pending', locked: false }
];
await reloadWithFixture(fixtureIcs);
exp = await exportCalendarCapture();
ics = exp.text;
lines = linesOf(ics);
maxLineBytes = Math.max(...lines.map(l => Buffer.byteLength(l, 'utf8')));
unfolded = unfold(ics);
const blocks2 = veventBlocks(ics);
check('ICS filters completed/locked/expired exams and keeps pending ones',
  blocks2.length === 2 && unfolded.includes('UID:a@exam-schedule.local') && unfolded.includes('UID:e@exam-schedule.local') &&
  !unfolded.includes('UID:b@') && !unfolded.includes('UID:c@') && !unfolded.includes('UID:d@') &&
  exp.toast === '已导出日历文件（2 场考试，含提前提醒）', JSON.stringify({ count: blocks2.length, toast: exp.toast }));
check('ICS escapes special characters and folds multibyte lines under 75 bytes',
  maxLineBytes <= 75 &&
  blocks2[0].includes('SUMMARY:【闭卷】' + specialCourse.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,')) &&
  blocks2[0].includes('DESCRIPTION:考试类型：闭卷\\n考试地点：综合楼 A101\\n考试时间：') &&
  blocks2[0].includes('DTEND;TZID=Asia/Shanghai:20280102T110000') &&
  !blocks2[1].includes('DTEND'), JSON.stringify({ maxLineBytes, firstBlock: blocks2[0], second: blocks2[1] }));

// No pending exam -> toast only, no download
await reloadWithFixture([
  { id: 'c1', course: '只有已完成', datetime: '2028-01-03T09:00', endTime: '11:00', location: 'B101', type: '开卷', status: 'completed', locked: false, manual: true }
]);
exp = await exportCalendarCapture();
check('ICS export with no pending exams shows message and downloads nothing',
  !exp.downloaded && exp.toast === '没有未完成的考试可导出到日历', JSON.stringify({ downloaded: exp.downloaded, toast: exp.toast }));

// ---------- 4. Title countdown ----------
await reloadWithFixture();
let titleTests = [];
for (const [label, target, expected] of [
  ['2 days before', new Date(2027, 0, 3, 19, 0, 0), '距《示例课程甲》2 天 · Exam Schedule'],
  ['3 hours before', new Date(2027, 0, 5, 16, 0, 0), '距《示例课程甲》3 小时 · Exam Schedule'],
  ['30 minutes before', new Date(2027, 0, 5, 18, 30, 0), '距《示例课程甲》30 分钟 · Exam Schedule'],
  ['ongoing', new Date(2027, 0, 5, 20, 0, 0), '考试进行中 · Exam Schedule'],
  ['all finished', new Date(2027, 1, 1, 10, 0, 0), 'Exam Schedule']
]) {
  await setNow(target);
  const actual = await ev('document.title');
  titleTests.push({ label, expected, actual });
  check(`Title countdown — ${label}`, actual === expected, actual);
}
await ev('window.__setOffsetMs(0); document.dispatchEvent(new Event("visibilitychange"));');
await wait(120);

// ---------- 5. Reminders: enable, persist, thresholds, dedupe, fallback ----------
await reloadWithFixture();
await ev(`window.__notify.permission = 'default'; window.__notify.requests = 0; window.__notify.grantOnAsk = true;`);
let state = await ev(`({ pressed: document.querySelector('#remindToggle').getAttribute('aria-pressed'), label: document.querySelector('#remindToggleLabel').textContent })`);
check('Reminder toggle starts off', state.pressed === 'false' && state.label === '开启考试提醒', JSON.stringify(state));
await ev(`document.querySelector('#remindToggle').click()`);
await wait(220);
let on = await ev(`({
  pressed: document.querySelector('#remindToggle').getAttribute('aria-pressed'),
  label: document.querySelector('#remindToggleLabel').textContent,
  pref: localStorage.getItem(${JSON.stringify(REMIND_KEY)}),
  requests: window.__notify.requests,
  permission: window.Notification.permission,
  toast: document.querySelector('#toastText').textContent,
  notifications: window.__notifications.length
})`);
check('Enabling reminders requests permission, persists pref and announces',
  on.pressed === 'true' && on.label === '考试提醒已开启' && on.pref === 'on' && on.requests === 1 &&
  on.permission === 'granted' && on.toast === '考试提醒已开启：考前一天与考前 1 小时提醒你' && on.notifications === 0, JSON.stringify(on));

// Persist across reload
await ev('location.reload()');
await wait(750);
let persisted = await ev(`({
  pressed: document.querySelector('#remindToggle').getAttribute('aria-pressed'),
  label: document.querySelector('#remindToggleLabel').textContent,
  pref: localStorage.getItem(${JSON.stringify(REMIND_KEY)}),
  notifications: window.__notifications.length
})`);
check('Reminder preference persists across reload without duplicate toast',
  persisted.pressed === 'true' && persisted.label === '考试提醒已开启' && persisted.pref === 'on' && persisted.notifications === 0, JSON.stringify(persisted));

// 24h threshold
await setNow(new Date(2027, 0, 4, 19, 0, 0));
let rem = await ev(`({
  notifications: window.__notifications.slice(),
  toast: document.querySelector('#toastText').textContent,
  reminded: JSON.parse(localStorage.getItem(${JSON.stringify(REMINDED_KEY)}) || '{}')
})`);
check('24h before exam fires system notification and toast',
  rem.notifications.length === 1 &&
  rem.notifications[0].title === '明天考试：示例课程甲' &&
  rem.notifications[0].body === '2027年1月5日 19:00–21:00 · 示例楼 101' &&
  rem.notifications[0].tag === 'exam-sample-a' &&
  rem.toast === '明天考试：《示例课程甲》' &&
  !!rem.reminded['sample-a|2027-01-05T19:00|24h'], JSON.stringify(rem));

// Re-dispatch does not duplicate
await ev(`document.dispatchEvent(new Event('visibilitychange'))`);
await wait(150);
let noDup = await ev(`window.__notifications.length`);
check('Repeated visibility sync does not duplicate 24h reminder', noDup === 1, noDup);

// Reload at the same moment: persisted dedupe
await ev('location.reload()');
await wait(700);
await setNow(new Date(2027, 0, 4, 19, 0, 0));
let afterReload = await ev(`({ count: window.__notifications.length, toast: document.querySelector('#toastText').textContent })`);
check('24h reminder is not repeated after reload', afterReload.count === 0, JSON.stringify(afterReload));

// 1h threshold
await setNow(new Date(2027, 0, 5, 18, 30, 0));
rem = await ev(`({
  notifications: window.__notifications.slice(),
  toast: document.querySelector('#toastText').textContent,
  reminded: JSON.parse(localStorage.getItem(${JSON.stringify(REMINDED_KEY)}) || '{}')
})`);
check('Within 1h fires minute-precise reminder once',
  rem.notifications.length === 1 && rem.notifications[0].title === '30 分钟后考试：示例课程甲' &&
  rem.toast === '30 分钟后考试：《示例课程甲》' &&
  !!rem.reminded['sample-a|2027-01-05T19:00|1h'], JSON.stringify(rem));
await ev(`document.dispatchEvent(new Event('visibilitychange'))`);
await wait(150);
check('Repeated visibility sync does not duplicate 1h reminder', (await ev('window.__notifications.length')) === 1);

// Turn off: no further reminders
await ev(`document.querySelector('#remindToggle').click()`);
await wait(200);
let off = await ev(`({ pressed: document.querySelector('#remindToggle').getAttribute('aria-pressed'), label: document.querySelector('#remindToggleLabel').textContent, pref: localStorage.getItem(${JSON.stringify(REMIND_KEY)}), toast: document.querySelector('#toastText').textContent })`);
check('Turning reminders off updates UI, storage and toast',
  off.pressed === 'false' && off.label === '开启考试提醒' && off.pref === 'off' && off.toast === '已关闭考试提醒', JSON.stringify(off));
await setNow(new Date(2027, 0, 6, 19, 0, 0));
let offSilent = await ev(`({ count: window.__notifications.length, reminded: JSON.parse(localStorage.getItem(${JSON.stringify(REMINDED_KEY)}) || '{}') })`);
check('No reminders fire while disabled', offSilent.count === 1 && !offSilent.reminded['sample-b|2027-01-07T19:00|24h'], JSON.stringify(offSilent));

// Permission denied -> page toast fallback only
await ev(`window.__setOffsetMs(0);`);
await wait(120);
await ev(`window.__notify.permission = 'denied'; window.__notify.requests = 0; window.__notify.grantOnAsk = false;`);
await ev(`document.querySelector('#remindToggle').click()`);
await wait(200);
let denied = await ev(`({
  pressed: document.querySelector('#remindToggle').getAttribute('aria-pressed'),
  label: document.querySelector('#remindToggleLabel').textContent,
  toast: document.querySelector('#toastText').textContent,
  count: window.__notifications.length
})`);
check('Enabling with blocked permission still turns on page reminders with fallback note',
  denied.pressed === 'true' && denied.label === '考试提醒已开启' && denied.toast === '系统通知已被浏览器拦截，将在页面内提示' && denied.count === 1, JSON.stringify(denied));
await setNow(new Date(2027, 0, 6, 19, 0, 0));
let fallback = await ev(`({ count: window.__notifications.length, toast: document.querySelector('#toastText').textContent })`);
check('Blocked permission shows in-page toast without system notification',
  fallback.count === 1 && fallback.toast === '明天考试：《示例课程乙》', JSON.stringify(fallback));

// Default permission -> asks and grants
await ev(`localStorage.removeItem(${JSON.stringify(REMIND_KEY)}); localStorage.removeItem(${JSON.stringify(REMINDED_KEY)}); location.reload();`);
await wait(700);
await ev(`window.__notify.permission = 'default'; window.__notify.requests = 0; window.__notify.grantOnAsk = true; window.__setOffsetMs(0); document.dispatchEvent(new Event('visibilitychange'));`);
await wait(150);
await ev(`document.querySelector('#remindToggle').click()`);
await wait(220);
let asked = await ev(`({ requests: window.__notify.requests, permission: window.Notification.permission, pressed: document.querySelector('#remindToggle').getAttribute('aria-pressed'), toast: document.querySelector('#toastText').textContent })`);
check('Default permission path requests once, grants and enables',
  asked.requests === 1 && asked.permission === 'granted' && asked.pressed === 'true' && asked.toast === '考试提醒已开启：考前一天与考前 1 小时提醒你', JSON.stringify(asked));

// ---------- 6. Responsive checks ----------
await ev('window.__setOffsetMs(0); localStorage.clear(); location.reload();');
await wait(750);
for (const w of [320, 390, 640, 980, 1440]) {
  await setViewport(w, 900, w < 700);
  const m = await ev(`(() => {
    const visible = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const small = [...document.querySelectorAll('button, a, input')].filter(visible).filter(el => !el.closest('dialog:not([open])')).map(el => { const r = el.getBoundingClientRect(); return { label: (el.getAttribute('aria-label') || el.textContent || el.id || el.tagName).trim().slice(0, 16), w: Math.round(r.width), h: Math.round(r.height) }; }).filter(x => x.w < 44 || x.h < 44);
    const groups = [...document.querySelectorAll('.tools-group')].filter(c => c.getBoundingClientRect().height > 0).length;
    return { overflow: document.documentElement.scrollWidth - innerWidth, small, cards: groups };
  })()`);
  const sizeOk = w >= 700 || m.small.length === 0;
  check(`Layout fits at ${w}px with calendar card${w < 700 ? ' and >=44 targets' : ''}`, m.overflow <= 0 && m.cards === 3 && sizeOk, JSON.stringify(m));
}
await setViewport(390, 844, true);
await ev(`window.scrollTo(0, document.body.scrollHeight)`);
await wait(250);
await shot('phase2-footer-mobile.png');

check('No console / runtime errors', errors.length === 0, JSON.stringify(errors));
const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(x => console.log('FAILED -> ' + x.name + ' :: ' + x.detail));
ws.close();
process.exit(failed.length ? 1 : 0);
