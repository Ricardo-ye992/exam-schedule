import fs from 'node:fs';
import path from 'node:path';
import { createHarness, makeReloadSafeEv } from './harness.mjs';
const harness = createHarness();
await harness.ensureBrowser();
const OUT = harness.outDir();
const FILE_URL = harness.url();

const THEME_KEY = 'final-exam-schedule-theme';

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
function waitEvent(method, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout ' + method)), timeout);
    const arr = listeners.get(method) || [];
    arr.push((p) => { clearTimeout(timer); resolve(p); });
    listeners.set(method, arr);
  });
}
const listeners = new Map();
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
  await new Promise(r => setTimeout(r, 180));
}
async function shot(name) {
  const res = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(res.data, 'base64'));
}
async function reload() {
  await send('Page.reload', { ignoreCache: true });
  await new Promise(r => setTimeout(r, 750));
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
await send('Page.navigate', { url: FILE_URL });
await new Promise(r => setTimeout(r, 750));
await ev('localStorage.clear(); location.reload();');
await new Promise(r => setTimeout(r, 750));

const stateExpr = `(() => {
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const btn = document.querySelector('#themeToggle');
  const r = btn.getBoundingClientRect();
  const shownIcon = [...btn.querySelectorAll('.theme-icon')].filter(el => getComputedStyle(el).display !== 'none').map(el => el.classList.contains('theme-icon--system') ? 'system' : el.classList.contains('theme-icon--light') ? 'light' : 'dark');
  return {
    pref: root.dataset.themePref,
    theme: root.dataset.theme,
    bg: cs.getPropertyValue('--bg-grouped').trim(),
    accentHover: cs.getPropertyValue('--accent-hover').trim(),
    colorScheme: cs.colorScheme,
    meta: document.querySelector('#themeColorMeta').getAttribute('content'),
    label: btn.querySelector('.theme-label').textContent,
    aria: btn.getAttribute('aria-label'),
    title: btn.title,
    icon: shownIcon,
    btnW: Math.round(r.width), btnH: Math.round(r.height),
    labelVisible: getComputedStyle(btn.querySelector('.theme-label')).display !== 'none',
    stored: localStorage.getItem(${JSON.stringify(THEME_KEY)}),
    overflow: document.documentElement.scrollWidth - innerWidth
  };
})()`;

let s = await ev(stateExpr);
check('Default follows system (light)', s.pref === 'system' && s.theme === 'light' && s.label === '系统' && s.icon[0] === 'system' && s.bg === '#f2f2f7' && s.meta === '#f2f2f7', JSON.stringify(s));
check('Theme button has accessible name and size', s.aria === '外观：跟随系统，点击切换为浅色' && s.title === s.aria && s.btnW >= 44 && s.btnH >= 44, JSON.stringify({ aria: s.aria, w: s.btnW, h: s.btnH }));
await shot('theme-desktop-light.png');

// System live update
await setScheme('dark');
s = await ev(stateExpr);
check('System follow updates live to dark', s.pref === 'system' && s.theme === 'dark' && s.bg === '#000000' && s.meta === '#000000' && s.accentHover === '#5654d8', JSON.stringify({ pref: s.pref, theme: s.theme, bg: s.bg, meta: s.meta }));

// Cycle: system -> light
await ev(`document.querySelector('#themeToggle').click()`);
s = await ev(stateExpr);
check('Click 1: system -> light (even when OS dark)', s.pref === 'light' && s.theme === 'light' && s.label === '浅色' && s.icon[0] === 'light' && s.bg === '#f2f2f7' && s.stored === 'light' && s.aria === '外观：浅色，点击切换为深色', JSON.stringify({ pref: s.pref, theme: s.theme, label: s.label, icon: s.icon, stored: s.stored }));

// Click 2: light -> dark
await ev(`document.querySelector('#themeToggle').click()`);
s = await ev(stateExpr);
check('Click 2: light -> dark', s.pref === 'dark' && s.theme === 'dark' && s.label === '深色' && s.icon[0] === 'dark' && s.bg === '#000000' && s.stored === 'dark' && s.aria === '外观：深色，点击切换为跟随系统', JSON.stringify({ pref: s.pref, theme: s.theme, label: s.label, icon: s.icon, stored: s.stored }));
await shot('theme-desktop-dark.png');

// Explicit dark while OS light
await setScheme('light');
s = await ev(stateExpr);
check('Explicit dark overrides OS light', s.pref === 'dark' && s.theme === 'dark' && s.bg === '#000000', JSON.stringify({ pref: s.pref, theme: s.theme, bg: s.bg }));

// Click 3: dark -> system
await ev(`document.querySelector('#themeToggle').click()`);
s = await ev(stateExpr);
check('Click 3: dark -> system (resolves to OS light)', s.pref === 'system' && s.theme === 'light' && s.label === '系统' && s.stored === 'system', JSON.stringify({ pref: s.pref, theme: s.theme, label: s.label, stored: s.stored }));

// Persistence across reload
await ev(`localStorage.setItem(${JSON.stringify(THEME_KEY)}, 'dark')`);
await setScheme('light');
await reload();
s = await ev(stateExpr);
check('Stored preference persisted across reload', s.pref === 'dark' && s.theme === 'dark' && s.label === '深色' && s.icon[0] === 'dark' && s.meta === '#000000', JSON.stringify({ pref: s.pref, theme: s.theme, label: s.label, icon: s.icon, meta: s.meta }));

// Reset to system for responsive checks
await ev(`localStorage.removeItem(${JSON.stringify(THEME_KEY)})`);
await reload();

const widths = [320, 360, 390, 480, 519, 520, 699, 700, 980, 1440];
let layoutIssues = [];
for (const w of widths) {
  await setViewport(w, 900, w < 700);
  const o = await ev(`(() => {
    const btn = document.querySelector('#themeToggle');
    const r = btn.getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - innerWidth,
      btnW: Math.round(r.width), btnH: Math.round(r.height),
      rightGap: Math.round(document.querySelector('.page').getBoundingClientRect().right - r.right),
      labelVisible: getComputedStyle(btn.querySelector('.theme-label')).display !== 'none',
      addW: Math.round(document.querySelector('#openAddBtn').getBoundingClientRect().width)
    };
  })()`);
  if (o.overflow > 0 || o.btnW < 44 || o.btnH < 44 || o.rightGap < 16 || o.rightGap > 24) layoutIssues.push([w, o]);
  if (w === 320 || w === 390 || w === 520) console.log('  WIDTH ' + w + ': ' + JSON.stringify(o));
}
check('Theme button fits at 10 widths with >=44px target', layoutIssues.length === 0, JSON.stringify(layoutIssues));
await setViewport(320, 700, true);
await shot('theme-mobile-320.png');
await setViewport(390, 844, true);
await shot('theme-mobile-390.png');

await ev(`localStorage.removeItem(${JSON.stringify(THEME_KEY)})`);
check('No console / runtime errors', errors.length === 0, JSON.stringify(errors));
const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(f => console.log('FAILED -> ' + f.name + ' :: ' + f.detail));
ws.close();
process.exit(failed.length ? 1 : 0);
