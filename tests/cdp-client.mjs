// Shared Chrome DevTools Protocol client for the browser suites.
//
// Before this file every `cdp-test-*.mjs` carried its own ~35 lines of
// WebSocket plumbing (connect, pending map, console error collection, send,
// evaluate, close). `connect(harness)` returns the same surface plus helpers
// the suites used to copy around:
//
//   const cdp = await connect(harness);
//   await cdp.send('Page.enable');
//   await cdp.rawEv('1 + 1');
//   cdp.ev          // reload-safe evaluator (see makeReloadSafeEv in harness.mjs)
//   cdp.errors      // console errors / uncaught exceptions seen on the page
//   cdp.waitEvent('Page.loadEventFired')
//   cdp.close()
//
// The clock shim lives here too (installFrozenClock): the suites freeze "now"
// at 2026-12-26 10:00 so date fixtures mean the same thing in any year.
import { makeReloadSafeEv } from './harness.mjs';

export const FROZEN_NOW = { y: 2026, mo: 11, d: 26, h: 10, mi: 0 };

// `Date` replacement injected before any page script runs. `__setOffsetMs(ms)`
// shifts the frozen base for tests that need to move "now" forward.
export const CLOCK_SHIM_SOURCE = `(function () {
  /* Freeze "now" for the whole suite. Every date in the fixtures is written relative to
     this instant, so the suite behaves the same in 2026 and in 2030. */
  var fixed = new Date(${FROZEN_NOW.y}, ${FROZEN_NOW.mo}, ${FROZEN_NOW.d}, ${FROZEN_NOW.h}, ${FROZEN_NOW.mi}, 0).getTime();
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
})();`;

/**
 * @param {ReturnType<import('./harness.mjs').createHarness>} harness
 */
export async function connect(harness) {
  const list = await (await fetch(harness.endpoint() + '/json/list')).json();
  const page = list.find((t) => t.type === 'page');
  if (!page) throw new Error('No page target in the DevTools endpoint');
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
    // Tesseract's wasm build prints a few harmless "Warning: Parameter not found: …" lines
    // from old traineddata; they can leak into other suites sharing this browser page, so they
    // are never counted as page errors.
    const ignore = (t) => /^Warning: Parameter not found: /.test(String(t));
    const pushErr = (t) => { if (!ignore(t)) errors.push(t); };
    if (msg.method === 'Runtime.exceptionThrown') pushErr(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') pushErr(msg.params.entry.text);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') pushErr(msg.params.args.map((a) => a.value ?? a.description).join(' '));
    if (listeners.has(msg.method)) {
      const arr = listeners.get(msg.method);
      listeners.delete(msg.method);
      arr.forEach((fn) => fn(msg.params));
    }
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

  return {
    ws,
    send,
    waitEvent,
    rawEv,
    ev,
    errors,
    close() { try { ws.close(); } catch (err) { /* already closed */ } }
  };
}
