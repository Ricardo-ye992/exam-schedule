import fs from 'node:fs';
import path from 'node:path';
import { createHarness, makeReloadSafeEv } from './harness.mjs';
const harness = createHarness();
await harness.ensureBrowser();
const OUT = harness.outDir();
const FILE_URL = harness.url();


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
await ev('localStorage.clear(); location.reload();');
await new Promise(r => setTimeout(r, 750));
// The exam-type segment now lives inside the filter panel, so open the panel before measuring.
await ev(`document.querySelector('#filterTrigger').click()`);
await new Promise(r => setTimeout(r, 380));

const alignExpr = (id) => `(() => {
  const el = document.querySelector('#${id}');
  const thumb = el.querySelector('.segmented-thumb').getBoundingClientRect();
  const active = el.querySelector('button[aria-pressed="true"]').getBoundingClientRect();
  const cs = getComputedStyle(el.querySelector('.segmented-thumb'));
  return {
    dx: Math.round((thumb.x - active.x) * 10) / 10,
    dw: Math.round((thumb.width - active.width) * 10) / 10,
    dy: Math.round((thumb.y - active.y) * 10) / 10,
    dh: Math.round((thumb.height - active.height) * 10) / 10,
    index: el.style.getPropertyValue('--seg-index'),
    transition: cs.transitionProperty + ' ' + cs.transitionDuration
  };
})()`;

let a = await ev(alignExpr('typeFilter'));
check('Filter thumb aligns with 全部 by default', Math.abs(a.dx) <= 1 && Math.abs(a.dw) <= 1 && Math.abs(a.dy) <= 1 && Math.abs(a.dh) <= 1, JSON.stringify(a));
check('Thumb has transform transition', a.transition.includes('transform') && a.transition.includes('0.28s'), a.transition);

// Click to 汇报 (index 3) and sample mid-flight transform to confirm animation
const before = await ev(`getComputedStyle(document.querySelector('#typeFilter .segmented-thumb')).transform`);
await ev(`document.querySelector('#typeFilter button[data-value="汇报"]').click()`);
await new Promise(r => setTimeout(r, 90));
const mid = await ev(`getComputedStyle(document.querySelector('#typeFilter .segmented-thumb')).transform`);
await new Promise(r => setTimeout(r, 320));
const after = await ev(`getComputedStyle(document.querySelector('#typeFilter .segmented-thumb')).transform`);
check('Thumb animates smoothly between states', before !== mid && mid !== after && after !== 'none', JSON.stringify({ before, mid, after }));
a = await ev(alignExpr('typeFilter'));
check('Filter thumb aligns with 汇报 after animation', Math.abs(a.dx) <= 1 && Math.abs(a.dw) <= 1 && a.index === '3', JSON.stringify(a));

// Keyboard arrow navigation moves thumb
await ev(`document.querySelector('#typeFilter button[data-value="汇报"]').focus()`);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
await new Promise(r => setTimeout(r, 380));
a = await ev(alignExpr('typeFilter'));
check('Arrow key moves thumb to 闭卷', a.index === '2' && Math.abs(a.dx) <= 1 && Math.abs(a.dw) <= 1, JSON.stringify(a));

// Reset filter and screenshot
await ev(`document.querySelector('#typeFilter button[data-value="全部"]').click()`);
await new Promise(r => setTimeout(r, 380));
await shot('segment-desktop-light.png');

// Form type segmented in edit dialog
await ev(`document.querySelector('.exam-card[data-id="sample-c"] .edit-btn').click()`);
await new Promise(r => setTimeout(r, 350));
let f = await ev(alignExpr('formType'));
check('Form thumb aligns with 开卷 on edit open', Math.abs(f.dx) <= 1 && Math.abs(f.dw) <= 1 && f.index === '1', JSON.stringify(f));
await ev(`document.querySelector('#formType button[data-value="汇报"]').click()`);
await new Promise(r => setTimeout(r, 380));
f = await ev(alignExpr('formType'));
check('Form thumb slides to 汇报', Math.abs(f.dx) <= 1 && Math.abs(f.dw) <= 1 && f.index === '2', JSON.stringify(f));
await shot('segment-sheet-light.png');
await ev(`document.querySelector('#cancelAddBtn').click()`);
await new Promise(r => setTimeout(r, 220));

// Multi-width alignment
const widths = [320, 360, 390, 520, 699, 700, 980, 1440];
let misaligned = [];
for (const w of widths) {
  await setViewport(w, 900, w < 700);
  for (const id of ['typeFilter', 'formType']) {
    const o = await ev(alignExpr(id));
    if (Math.abs(o.dx) > 1 || Math.abs(o.dw) > 1) misaligned.push([w, id, o]);
  }
}
check('Thumbs align at 8 widths for both controls', misaligned.length === 0, JSON.stringify(misaligned));
await setViewport(390, 844, true);
await shot('segment-mobile-390.png');

// Reduced motion
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await new Promise(r => setTimeout(r, 150));
const rm = await ev(`getComputedStyle(document.querySelector('#typeFilter .segmented-thumb')).transitionDuration`);
check('Reduced motion disables thumb animation', rm === '1e-05s' || rm === '0.00001s' || parseFloat(rm) < 0.001, rm);

check('No console / runtime errors', errors.length === 0, JSON.stringify(errors));
const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(f => console.log('FAILED -> ' + f.name + ' :: ' + f.detail));
ws.close();
process.exit(failed.length ? 1 : 0);
