// G2 (batch 6) — render benchmark: measures the input→layout cost of a search keystroke with
// 100 seeded exams. Decision recorded in CHANGELOG 1.8.0: the median is ~1.5 ms (target was
// < 50 ms), so the planned signature-cache for renderList/renderCalendar was NOT added —
// caching would add complexity with no measurable win at this scale.
//
//   node scripts/bench-render.mjs
//
// Needs the same headless Chromium the browser suites use (tests/harness.mjs).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createHarness } from '../tests/harness.mjs';
import { connect, CLOCK_SHIM_SOURCE } from '../tests/cdp-client.mjs';

const harness = createHarness();
await harness.ensureBrowser();
const ROOT = harness.root;
const { send, ev, close } = await connect(harness);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  const f = path.join(ROOT, p === '/' ? 'index.html' : p.replace(/^\//, ''));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port + '/';
await send('Page.enable'); await send('Runtime.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: CLOCK_SHIM_SOURCE });
await send('Page.navigate', { url: base });
await wait(1400);
await ev(`(() => {
  const out = [];
  const now = Date.now();
  const pad = (n) => String(n).padStart(2, '0');
  for (let i = 0; i < 100; i++) {
    const d = new Date(now + (i + 3) * 86400000);
    out.push({ id: 'bench-' + i, course: '基准课程' + i, datetime: d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T0' + (i % 9) + ':00', endTime: '11:00', location: '教学楼 ' + (100 + i), type: ['闭卷', '开卷', '汇报'][i % 3], status: 'pending', locked: false, term: '2026-2027 秋', notes: '' });
  }
  localStorage.setItem('final-exam-schedule-v2', JSON.stringify(out));
  location.reload();
})()`);
await wait(1200);
const r = await ev(`(() => {
  const inp = document.querySelector('#searchInput');
  const times = [];
  for (const q of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't']) {
    inp.value = q; inp.dispatchEvent(new Event('input', { bubbles: true }));
    const t0 = performance.now();
    document.body.offsetHeight; // force style + layout so the number includes painting work
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  return { samples: times.length, medianMs: +times[Math.floor(times.length / 2)].toFixed(2), p90Ms: +times[Math.floor(times.length * 0.9)].toFixed(2), maxMs: +times[times.length - 1].toFixed(2), cards: document.querySelectorAll('.exam-card').length };
})()`);
console.log('bench-render (100 exams, input→layout):', JSON.stringify(r));
close(); server.close();
process.exit(0);
