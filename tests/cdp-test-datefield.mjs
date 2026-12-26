import fs from 'node:fs';
import path from 'node:path';
import { createHarness, makeReloadSafeEv } from './harness.mjs';
const harness = createHarness();
await harness.ensureBrowser();
const OUT = harness.outDir();
const FILE_URL = harness.url();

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
await send('Emulation.setFocusEmulationEnabled', { enabled: true });
await setViewport(1440, 1000, false);
await send('Page.navigate', { url: FILE_URL });
await wait(800);

const snapExpr = `(() => {
  const field = document.querySelector('#dateField');
  const ph = field.querySelector('.date-ph');
  const val = field.querySelector('#dateVal');
  const disp = field.querySelector('.date-display');
  const input = document.querySelector('#dateInput');
  return {
    inputValue: input.value,
    phText: ph.textContent,
    phHidden: ph.hidden,
    valText: val.textContent,
    cls: field.className,
    dispDisplay: getComputedStyle(disp).display,
    dispVisibility: getComputedStyle(disp).visibility,
    phColor: getComputedStyle(ph).color,
    labelColor: getComputedStyle(document.querySelector('#courseInput')).color,
    overflow: document.documentElement.scrollWidth - innerWidth
  };
})()`;

// 1. Empty add dialog: Chinese placeholder, no mixed native text visible
await ev(`localStorage.clear(); location.reload();`);
await wait(800);
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(300);
let s = await ev(snapExpr);
check('Empty date shows unified Chinese placeholder',
  s.inputValue === '' && s.phText === '年 / 月 / 日' && !s.phHidden && s.valText === '' && s.dispDisplay === 'flex', JSON.stringify(s));
await ev(`document.querySelector('.sheet-body').scrollTop = 160`);
await wait(150);
await shot('datefield-empty-dark.png');

// 2. Programmatic value + input event -> Chinese formatted value
await ev(`(() => { const el = document.querySelector('#dateInput'); el.value = '2027-01-07'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await wait(120);
s = await ev(snapExpr);
check('Filled date renders formatted Chinese value and hides placeholder',
  s.inputValue === '2027-01-07' && s.phHidden && s.valText === '2027年1月7日', JSON.stringify(s));
await shot('datefield-filled-dark.png');

// 3. Validation still reads native value
await ev(`(() => {
  document.querySelector('#courseInput').value = '日期测试课程';
  document.querySelector('#startInput').value = '14:00';
  document.querySelector('#locationInput').value = '测试楼 101';
  document.querySelector('#examForm').requestSubmit();
})()`);
await wait(380);
let added = await ev(`(() => { const arr = JSON.parse(localStorage.getItem('final-exam-schedule-v2') || '[]'); return { stored: arr.length, added: arr.find(e => e.course === '日期测试课程')?.datetime }; })()`);
check('Submit persists date from native input value', added.stored === 4 && added.added === '2027-01-07T14:00', JSON.stringify(added));

// 4. Edit dialog prefill -> formatted Chinese value
await ev(`document.querySelectorAll('.exam-card .edit-btn')[0].click()`);
await wait(350);
s = await ev(snapExpr);
check('Edit dialog prefill shows 2027年1月5日', s.inputValue === '2027-01-05' && s.valText === '2027年1月5日' && s.phHidden, JSON.stringify(s));

// 5. Keyboard Tab focus reveals native editor for typing
await ev(`document.querySelector('#formType button[aria-pressed="true"]').focus()`);
await wait(80);
await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
await wait(250);
s = await ev(snapExpr);
check('Keyboard focus reveals native segments (editing visible)',
  s.cls.includes('is-keyboard') && s.dispVisibility === 'hidden', JSON.stringify(s));
await ev(`document.querySelector('.sheet-body').scrollTop = 160`);
await wait(100);
await shot('datefield-keyboard-dark.png');

// 6. Focus away restores Chinese display
await ev(`document.querySelector('#cancelAddBtn').focus()`);
await wait(160);
s = await ev(snapExpr);
check('Blur restores Chinese formatted value', !s.cls.includes('is-keyboard') && s.dispVisibility === 'visible' && s.valText === '2027年1月5日', JSON.stringify(s));
await ev(`document.querySelector('#cancelAddBtn').click()`);
await wait(220);

// 7. Reopening add dialog resets to Chinese placeholder
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(300);
s = await ev(snapExpr);
check('Reopened add dialog returns to Chinese placeholder', s.inputValue === '' && !s.phHidden && s.valText === '', JSON.stringify(s));
await shot('datefield-reopen-reset.png');
await ev(`document.querySelector('#cancelAddBtn').click()`);
await wait(200);

// 8. Light theme placeholder contrast & display
await ev(`localStorage.setItem('final-exam-schedule-theme', 'light'); location.reload();`);
await wait(800);
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(300);
const light = await ev(`(() => {
  const ph = document.querySelector('.date-ph');
  const cs = getComputedStyle(ph);
  const field = getComputedStyle(document.querySelector('#dateInput'));
  return { color: cs.color, bg: field.backgroundColor, display: getComputedStyle(ph.parentElement).display };
})()`);
check('Light theme shows placeholder with shared placeholder token', light.display === 'flex' && light.color === 'rgba(60, 60, 67, 0.76)', JSON.stringify(light));
await ev(`document.querySelector('.sheet-body').scrollTop = 160`);
await wait(120);
await shot('datefield-empty-light.png');

// 9. Multi-width no overflow
const widths = [320, 360, 390, 480, 520, 640, 700, 768, 980, 1440];
let issues = [];
for (const w of widths) {
  await setViewport(w, 900, w < 700);
  const o = await ev(`document.documentElement.scrollWidth - innerWidth`);
  if (o > 0) issues.push([w, o]);
}
check('No horizontal overflow at 10 widths with date field', issues.length === 0, JSON.stringify(issues));

check('No console / runtime errors', errors.length === 0, JSON.stringify(errors));
const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(x => console.log('FAILED -> ' + x.name + ' :: ' + x.detail));
ws.close();
process.exit(failed.length ? 1 : 0);
