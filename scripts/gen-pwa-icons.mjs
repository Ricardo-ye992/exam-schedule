// Renders the PWA icons (192 / 512 / maskable 512 / apple-touch-icon 180) from the
// same indigo calendar glyph as the inline SVG favicon. Pure canvas, no dependencies.
// Usage: node scripts/gen-pwa-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHarness } from '../tests/harness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'docs', 'icons');
fs.mkdirSync(OUT, { recursive: true });

const harness = createHarness();
await harness.ensureBrowser();
const list = await (await fetch(harness.endpoint() + '/json/list')).json();
const page = list.find(t => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let seq = 0; const pending = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise(r => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
await send('Page.enable');
await send('Runtime.enable');

// Draw at 1024 and downscale by setting the canvas size directly per icon.
// maskable: full-bleed background, glyph kept inside the 80% safe zone.
const SIZES = [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['icon-maskable-512.png', 512, true],
  ['apple-touch-icon.png', 180, true]
];

for (const [name, size, fullBleed] of SIZES) {
  const expr = `(() => {
    const S = ${size};
    const c = document.createElement('canvas');
    c.width = S; c.height = S;
    const x = c.getContext('2d');
    // Background: full-bleed square for maskable/apple, rounded square for regular icons.
    x.fillStyle = '#5856d6';
    if (${fullBleed}) { x.fillRect(0, 0, S, S); }
    else {
      const r = S * 0.22;
      const p = r * 0.45;
      const w = S - p * 2;
      x.beginPath();
      x.moveTo(p + r, p); x.lineTo(p + w - r, p); x.quadraticCurveTo(p + w, p, p + w, p + r);
      x.lineTo(p + w, p + w - r); x.quadraticCurveTo(p + w, p + w, p + w - r, p + w);
      x.lineTo(p + r, p + w); x.quadraticCurveTo(p, p + w, p, p + w - r);
      x.lineTo(p, p + r); x.quadraticCurveTo(p, p, p + r, p); x.closePath(); x.fill();
    }
    // Glyph box (calendar) inside the safe zone.
    const g = S * 0.24, gw = S - g * 2;
    x.strokeStyle = '#ffffff'; x.fillStyle = 'none';
    x.lineWidth = Math.max(2, S * 0.055); x.lineCap = 'round'; x.lineJoin = 'round';
    const top = g + gw * 0.18;
    const rr = gw * 0.16;
    x.beginPath();
    x.moveTo(g + rr, top); x.lineTo(g + gw - rr, top);
    x.quadraticCurveTo(g + gw, top, g + gw, top + rr);
    x.lineTo(g + gw, g + gw - rr); x.quadraticCurveTo(g + gw, g + gw, g + gw - rr, g + gw);
    x.lineTo(g + rr, g + gw); x.quadraticCurveTo(g, g + gw, g, g + gw - rr);
    x.lineTo(g, top + rr); x.quadraticCurveTo(g, top, g + rr, top); x.closePath(); x.stroke();
    // header line
    const hy = top + gw * 0.30;
    x.beginPath(); x.moveTo(g, hy); x.lineTo(g + gw, hy); x.stroke();
    // pegs
    const peg = gw * 0.16;
    x.beginPath(); x.moveTo(g + peg, top - gw * 0.12); x.lineTo(g + peg, top + gw * 0.02); x.stroke();
    x.beginPath(); x.moveTo(g + gw - peg, top - gw * 0.12); x.lineTo(g + gw - peg, top + gw * 0.02); x.stroke();
    // check mark
    const cx0 = g + gw * 0.28, cy0 = g + gw * 0.63;
    x.beginPath();
    x.moveTo(cx0, cy0); x.lineTo(g + gw * 0.44, cy0 + gw * 0.15); x.lineTo(g + gw * 0.72, cy0 - gw * 0.14);
    x.stroke();
    return c.toDataURL('image/png');
  })()`;
  const data = await ev(expr);
  const file = path.join(OUT, name);
  fs.writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'));
  console.log('wrote', name, fs.statSync(file).size);
}
ws.close();
process.exit(0);
