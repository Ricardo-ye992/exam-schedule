// Regenerates the OCR fixture images from fictional sample text (no real exams).
// Usage: node scripts/gen-ocr-fixtures.mjs  (starts/reuses a Chromium DevTools endpoint, see tests/harness.mjs)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHarness } from '../tests/harness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'tests', 'fixtures');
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

const cases = [
  ['ocr-exam-1.png', ['课程名称：示例课程乙', '考试时间：2027年1月7日 19:00-21:00', '考试地点：示例楼 202', '考试类型：闭卷']],
  ['ocr-exam-2.png', ['课程名称：示例课程丙', '考试时间：2027年1月8日 19:00-21:00', '考试地点：示例楼 303', '考试类型：开卷']],
  ['ocr-exam-3.png', ['课程名称：示例课程甲', '考试时间：2027年1月5日 19:00-21:00', '考试地点：示例楼 101']],
  ['ocr-exam-multi.png', ['课程名称：示例课程乙', '考试时间：2027年1月7日 19:00-21:00', '考试地点：示例楼 202', '课程名称：示例课程丙', '考试时间：2027年1月8日 19:00-21:00', '考试地点：示例楼 303']]
];
for (const [name, lines] of cases) {
  const draw = lines.map((l, i) => `x.fillText(${JSON.stringify(l)}, 40, ${110 + i * 56});`).join('');
  const expr = `(() => {
    const c = document.createElement('canvas');
    c.width = 1000; c.height = ${90 + lines.length * 56};
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#111'; x.font = '600 30px "Microsoft YaHei", sans-serif';
    x.fillText('期末考试安排通知', 40, 54);
    x.font = '26px "Microsoft YaHei", sans-serif';
    ${draw}
    return c.toDataURL('image/png');
  })()`;
  const data = await ev(expr);
  const file = path.join(OUT, name);
  fs.writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'));
  console.log('wrote', name, fs.statSync(file).size);
}
ws.close();
