// Loads the app's pure helpers into Node with a tiny DOM stub and exposes them as one object.
//
//   node tests/run-unit.mjs        -> runs node --test tests/unit/*.test.mjs with the helpers in scope
//
// The src/js files are one IIFE that touches the DOM at load time (querySelector, listeners).
// Rather than adding a bundler we evaluate the concatenated script once against a stub
// document/window; only window.__examSchedulePure (installed by src/js/22-test-hooks.js) is used
// by the tests afterwards.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SRC_JS = path.join(ROOT, 'src', 'js');

export function loadPure() {
  const files = fs.readdirSync(SRC_JS).filter((f) => f.endsWith('.js')).sort();
  const code = files.map((f) => fs.readFileSync(path.join(SRC_JS, f), 'utf8')).join('');

  // ---- minimal DOM / browser stubs ----
  const noop = () => {};
  const fakeEl = new Proxy({
    style: new Proxy({ setProperty: noop, removeProperty: noop, getPropertyValue: () => '' }, { get(t, k) { return k in t ? t[k] : ''; }, set() { return true; } }),
    dataset: new Proxy({}, { get: () => '', set() { return true; } }),
    classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    textContent: '', innerHTML: '', value: '', hidden: false, disabled: false, open: false,
    addEventListener: noop, removeEventListener: noop, dispatchEvent: noop, setAttribute: noop, removeAttribute: noop,
    getAttribute: () => null, hasAttribute: () => false, appendChild: noop, remove: noop, focus: noop, blur: noop,
    querySelector: () => fakeEl, querySelectorAll: () => [], closest: () => null, contains: () => false,
    getBoundingClientRect: () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }),
    children: [], childNodes: [], parentNode: null, firstChild: null, insertBefore: noop, cloneNode: () => fakeEl,
    scrollIntoView: noop, showModal: noop, close: noop, click: noop, reset: noop, requestSubmit: noop,
    getContext: () => null, getBoundingClientRect: () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 })
  }, { get(t, k) { return k in t ? t[k] : (typeof k === 'string' && k.startsWith('on') ? null : fakeEl); } });

  const fakeDocument = new Proxy({
    documentElement: fakeEl, body: fakeEl, head: fakeEl,
    querySelector: () => fakeEl, querySelectorAll: () => [], createElement: () => fakeEl,
    addEventListener: noop, removeEventListener: noop, title: '', hidden: false, readyState: 'complete'
  }, { get(t, k) { return k in t ? t[k] : (typeof k === 'string' && k.startsWith('on') ? null : fakeEl); } });

  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    clear: () => { store.clear(); },
    key: (i) => Array.from(store.keys())[i] ?? null,
    get length() { return store.size; }
  };

  const matchMedia = () => ({ matches: false, addEventListener: noop, removeEventListener: noop, addListener: noop, removeListener: noop });
  const sandbox = {
    document: fakeDocument,
    localStorage,
    matchMedia,
    navigator: { serviceWorker: null, userAgent: 'node' },
    location: { protocol: 'file:', href: 'file:///index.html', reload: noop },
    setTimeout: () => 0, clearTimeout: noop, setInterval: () => 0, clearInterval: noop,
    requestAnimationFrame: () => 0, cancelAnimationFrame: noop,
    addEventListener: noop, removeEventListener: noop,
    Notification: undefined,
    crypto: globalThis.crypto,
    URL, Blob, TextDecoder, TextEncoder, Event: class { constructor(t, o){ this.type = t; this.init = o || {}; } preventDefault(){} stopPropagation(){} }, Storage: function () {},
    console
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;

  vm.createContext(sandbox);
  vm.runInContext('(function(){ "use strict"; ' + code + '\n})();', sandbox, { filename: 'exam-schedule-src.js' });
  if (!sandbox.__examSchedulePure) throw new Error('pure helpers were not installed on the stub window');
  return sandbox.__examSchedulePure;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log('run-unit is a library; use: npm run test:unit (node --test tests/unit/)');
}
