// Runs every browser test suite in tests/ (each suite is a standalone node script).
//   node tests/run-all.mjs            -> all offline suites (OCR is opt-in)
//   node tests/run-all.mjs --ocr      -> also run the OCR suite (needs network: jsDelivr)
//   node tests/run-all.mjs --only ia  -> run suites whose filename contains "ia"
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { createHarness } from './harness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const withOcr = args.includes('--ocr') || process.env.RUN_OCR === '1';
const onlyIdx = args.indexOf('--only');
const only = onlyIdx !== -1 ? (args[onlyIdx + 1] || '') : '';

const harness = createHarness();
await harness.ensureBrowser();

let suites = fs.readdirSync(HERE).filter(f => /^cdp-test.*\.mjs$/.test(f)).sort();
if (!withOcr) suites = suites.filter(f => !f.includes('ocr'));
if (only) suites = suites.filter(f => f.includes(only));
if (!suites.length) { console.error('No suites matched.'); process.exit(1); }

const results = [];
for (const s of suites) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(HERE, s)], { encoding: 'utf8', env: process.env, timeout: 300000 });
  const out = (r.stdout || '') + (r.stderr || '');
  const m = out.match(/SUMMARY: (\d+)\/(\d+) passed/);
  const passed = m ? +m[1] : 0;
  const total = m ? +m[2] : 0;
  const ok = r.status === 0 && total > 0 && passed === total;
  results.push({ suite: s, ok, passed, total, ms: Date.now() - t0 });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${s.padEnd(30)} ${m ? `${passed}/${total}` : 'no summary'}  (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  if (!ok) console.log(out.split('\n').filter(l => /^FAIL|^FAILED|Error/.test(l)).slice(0, 6).map(l => '      ' + l).join('\n'));
}

const failed = results.filter(r => !r.ok);
const sumPassed = results.reduce((a, r) => a + r.passed, 0);
const sumTotal = results.reduce((a, r) => a + r.total, 0);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} suites, ${sumPassed}/${sumTotal} checks passed${withOcr ? ' (OCR included)' : ''}`);
if (failed.length) { console.log('FAILED: ' + failed.map(f => f.suite).join(', ')); process.exit(1); }
