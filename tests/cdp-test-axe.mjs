// Accessibility gate: inject the vendored axe-core (no network) and scan five states of the
// single-file app for serious / critical violations. Any such violation fails the suite.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHarness } from './harness.mjs';
import { connect, CLOCK_SHIM_SOURCE } from './cdp-client.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const harness = createHarness();
await harness.ensureBrowser();
const OUT = harness.outDir();
const FILE_URL = harness.url();
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const { send, ev, errors, close } = await connect(harness);

await send('Page.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: CLOCK_SHIM_SOURCE });
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
// Pin the colour scheme: suites share one browser process, and whatever theme the previous suite
// emulated must not decide which palette axe scores.
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
await send('Page.navigate', { url: FILE_URL });
await wait(900);
await ev(`localStorage.clear(); location.reload();`).catch(() => {});
await wait(900);

const results = [];
function check(name, cond, detail = '') {
  results.push({ name, pass: !!cond, detail });
  console.log((cond ? 'PASS' : 'FAIL') + '  ' + name + (detail !== '' ? '  -> ' + detail : ''));
}

const axeSource = fs.readFileSync(path.join(HERE, 'vendor', 'axe.min.js'), 'utf8');
await ev(`(function(){ ${axeSource}\n; window.axe = axe; window.axe.configure({ branding: { brand: 'Exam Schedule audit' } }); })()`);

async function runAxe(label) {
  const raw = await ev(`(async () => {
    const r = await window.axe.run(document, { resultTypes: ['violations'] });
    return r.violations.map(v => ({
      id: v.id, impact: v.impact, help: v.help,
      nodes: v.nodes.slice(0, 3).map(n => n.target.join(' ') + ' :: ' + (n.failureSummary || '').split('\\n').slice(0, 2).join(' '))
    }));
  })()`);
  const bad = raw.filter(v => v.impact === 'serious' || v.impact === 'critical');
  check(`axe: no serious/critical violations — ${label}`, bad.length === 0, bad.length ? JSON.stringify(bad) : `(${raw.length} minor/moderate rules flagged)`);
}

// 1) home with sample exams + sidebar calendar
await runAxe('首页（桌面）');

// 2) filter panel open
await ev(`document.querySelector('#filterTrigger').click()`);
await wait(300);
await runAxe('筛选面板打开');
await ev(`document.querySelector('#filterClose').click()`);
await wait(220);

// 3) add exam sheet
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(340);
await runAxe('添加考试弹窗');
await ev(`document.querySelector('#cancelAddBtn').click()`);
await wait(200);

// 4) bulk import sheet
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(280);
await ev(`document.querySelector('#openBulkBtn').click()`);
await wait(340);
await runAxe('批量导入弹窗');
await ev(`document.querySelector('#cancelBulkBtn').click()`);
await wait(200);

// 5) print media
await send('Emulation.setEmulatedMedia', { media: 'print' });
await wait(400);
await runAxe('打印样式');
await send('Emulation.setEmulatedMedia', { media: '' });
await wait(200);

// 6) dark scheme on the add sheet (placeholder contrast was 4.22:1 before v1.3.0)
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
await ev(`document.documentElement.dataset.theme = 'dark'`);
await ev(`document.querySelector('#openAddBtn').click()`);
await wait(360);
await runAxe('添加考试弹窗（深色）');
await ev(`document.querySelector('#cancelAddBtn').click()`);
await wait(200);
await ev(`delete document.documentElement.dataset.theme`);
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
await wait(200);

check('No console / runtime errors', errors.length === 0, JSON.stringify(errors.slice(0, 3)));
const failed = results.filter(x => !x.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) failed.forEach(f => console.log('FAILED -> ' + f.name + ' :: ' + f.detail));
close();
process.exit(failed.length ? 1 : 0);
