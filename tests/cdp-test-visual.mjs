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
const listeners = new Map();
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
  if (listeners.has(msg.method)) { const arr = listeners.get(msg.method); listeners.delete(msg.method); arr.forEach(fn => fn(msg.params)); }
};
function send(method, params = {}) {
  const id = ++seq;
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
}
function waitEvent(method, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout ' + method)), timeout);
    const arr = listeners.get(method) || [];
    arr.push((p) => { clearTimeout(timer); resolve(p); });
    listeners.set(method, arr);
  });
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
async function setScheme(scheme) {
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  await new Promise(r => setTimeout(r, 150));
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
await setScheme('light');
const loaded = waitEvent('Page.loadEventFired');
await send('Page.navigate', { url: FILE_URL });
await loaded;
await ev('localStorage.clear(); location.reload();');
await new Promise(r => setTimeout(r, 600));

// 1. Hierarchy & spacing tokens
const design = await ev(`(() => {
  const cs = s => getComputedStyle(document.querySelector(s));
  return {
    titleSize: parseFloat(cs('.page-title').fontSize),
    daySize: parseFloat(cs('.day-num').fontSize),
    titleLeading: parseFloat(cs('.page-title').lineHeight),
    cardPad: cs('.exam-card').padding,
    cardRadius: cs('.exam-card').borderRadius,
    sideRadius: cs('.side-card').borderRadius,
    accentHover: getComputedStyle(document.documentElement).getPropertyValue('--accent-hover').trim(),
    redHover: getComputedStyle(document.documentElement).getPropertyValue('--red-hover').trim(),
    separator: getComputedStyle(document.documentElement).getPropertyValue('--separator').trim()
  };
})()`);
check('Title larger than day number', design.titleSize >= design.daySize, JSON.stringify({ title: design.titleSize, day: design.daySize }));
check('Title uses Large Title leading', Math.abs(design.titleLeading / design.titleSize - 41 / 34) < 0.02, String(design.titleLeading));
check('Card & sidebar radii unified', design.cardRadius === design.sideRadius, design.cardRadius + ' / ' + design.sideRadius);
check('Light hover & separator tokens', design.accentHover === '#4a48c4' && design.redHover === '#bd0012' && design.separator === 'rgba(60, 60, 67, 0.29)', JSON.stringify(design));

// 2. Hover fill behavior (contrast-safe, no opacity dimming)
const btnRect = await ev(`(() => { const r = document.querySelector('#openAddBtn').getBoundingClientRect(); return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) }; })()`);
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: btnRect.x, y: btnRect.y });
await new Promise(r => setTimeout(r, 220));
const hover = await ev(`(() => { const cs = getComputedStyle(document.querySelector('#openAddBtn')); return { bg: cs.backgroundColor, opacity: cs.opacity }; })()`);
check('Primary button hover swaps fill without dimming', hover.bg === 'rgb(74, 72, 196)' && hover.opacity === '1', JSON.stringify(hover));
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });

// 3. Multi-width overflow & breakpoint coherence
const widths = [320, 360, 390, 480, 640, 699, 700, 768, 979, 980, 1024, 1280, 1440];
let overflows = [];
for (const w of widths) {
  await setViewport(w, 900, w < 700);
  const o = await ev('({ overflow: document.documentElement.scrollWidth - innerWidth, segWidth: Math.round(document.querySelector("#typeFilter").getBoundingClientRect().width), controlsKids: document.querySelector(".controls").children.length, triggerVisible: document.querySelector("#filterTrigger").getBoundingClientRect().width > 0, dateShown: getComputedStyle(document.querySelector(".topbar-date")).display !== "none", railDir: getComputedStyle(document.querySelector(".day-rail")).flexDirection, sidebar: getComputedStyle(document.querySelector(".sidebar")).display !== "none", mainOffset: Math.round(document.querySelector(".main-col").getBoundingClientRect().x - document.querySelector(".layout").getBoundingClientRect().x), mainW: Math.round(document.querySelector(".main-col").getBoundingClientRect().width), layoutW: Math.round(document.querySelector(".layout").getBoundingClientRect().width) })');
  if (o.overflow > 0) overflows.push([w, o.overflow]);
  if (w < 980 && o.mainOffset !== 0) overflows.push([w, 'mainOffset=' + o.mainOffset]);
  if (w < 980 && o.layoutW - o.mainW > 1) overflows.push([w, 'mainUnderfill=' + (o.layoutW - o.mainW)]);
  if (w === 699 || w === 700) console.log('  BREAKPOINT ' + w + ': ' + JSON.stringify(o));
  if (w === 699) check('699px compact layout (type filter only inside panel, compact controls row)', o.segWidth === 0 && o.controlsKids === 2 && o.triggerVisible && o.dateShown === false && o.railDir === 'row' && o.sidebar === false, JSON.stringify(o));
  if (w === 700) check('700px regular layout (date shown, type filter not in toolbar)', o.segWidth === 0 && o.controlsKids === 2 && o.dateShown === true && o.railDir === 'column' && o.sidebar === false, JSON.stringify(o));
  if (w === 980) check('980px sidebar appears', o.sidebar === true, JSON.stringify(o));
}
check('No horizontal overflow at 13 widths', overflows.length === 0, JSON.stringify(overflows));

// 4. Dark mode tokens & screenshot
await setViewport(1440, 1000, false);
await setScheme('dark');
const dark = await ev(`(() => {
  const cs = getComputedStyle(document.documentElement);
  return { hover: cs.getPropertyValue('--accent-hover').trim(), redHover: cs.getPropertyValue('--red-hover').trim(), dialogShadow: cs.getPropertyValue('--dialog-shadow').trim() };
})()`);
check('Dark hover tokens contrast-safe', dark.hover === '#5654d8' && dark.redHover === '#b82822', JSON.stringify(dark));
await shot('opt-desktop-dark.png');
await setScheme('light');
await shot('opt-desktop-light.png');

// 5. Dialog focus ring & screenshots
await ev(`document.querySelector('#openAddBtn').click()`);
await new Promise(r => setTimeout(r, 380));
const focus = await ev(`(() => {
  const el = document.querySelector('#courseInput');
  const cs = getComputedStyle(el);
  return { active: document.activeElement === el, outline: cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor, border: cs.borderColor };
})()`);
check('Form opens with focus ring', focus.active && focus.outline.includes('solid') && focus.outline.includes('2px'), JSON.stringify(focus));
await shot('opt-sheet-light.png');
await ev(`document.querySelector('#cancelAddBtn').click()`);
await new Promise(r => setTimeout(r, 260));

await ev(`document.querySelector('.delete-btn').click()`);
await new Promise(r => setTimeout(r, 300));
await shot('opt-confirm-light.png');
await ev(`document.querySelector('#cancelDeleteBtn').click()`);
await new Promise(r => setTimeout(r, 220));

// 6. Tablet-width screenshot
await setViewport(768, 1000, false);
await shot('opt-tablet-768.png');

// 7. Mobile screenshot
await setViewport(390, 844, true);
await ev('window.scrollTo(0,0)');
await new Promise(r => setTimeout(r, 260));
await shot('opt-mobile-390.png');

check('No console / runtime errors', errors.length === 0, JSON.stringify(errors));
const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(f => console.log('FAILED -> ' + f.name + ' :: ' + f.detail));
ws.close();
process.exit(failed.length ? 1 : 0);
