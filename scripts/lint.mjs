// Zero-dependency static checks for the single-file app (npm run lint).
// - inline scripts parse as JavaScript
// - every id is unique; aria-labelledby / aria-controls / for / list / aria-describedby point at real ids
// - no console.log / debugger / TODO / FIXME left in the page
// - no external <script src> or <link rel=stylesheet> (the file must stay self-contained)
// - SPDX header present and APP_VERSION matches package.json
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(ROOT, 'index.html');
const html = fs.readFileSync(file, 'utf8');
const errors = [];
const warns = [];
const fail = (m) => errors.push(m);

// 1) inline scripts parse
const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
if (!scripts.length) fail('no inline <script> found');
scripts.forEach((code, i) => {
  try { new Function(code); } catch (e) { fail(`inline script #${i} does not parse: ${e.message}`); }
});

// 2) no external script / stylesheet
const ext = [...html.matchAll(/<(?:script|link)\b[^>]*(?:\bsrc=|\brel=["']stylesheet["'])[^>]*>/g)].map(m => m[0]);
if (ext.length) fail('external script/stylesheet reference found: ' + ext.join(' | '));

// Markup only (strip inline script bodies so JS template strings are not mistaken for markup)
const markup = html.replace(/(<script(?![^>]*\bsrc=)[^>]*>)[\s\S]*?(<\/script>)/g, '$1$2');

// 3) ids unique
const ids = [...markup.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
if (dup.length) fail('duplicate id(s): ' + [...new Set(dup)].join(', '));
const idSet = new Set(ids);

// 4) ARIA / label references resolve
const refAttrs = [
  ['for', /<label\b[^>]*\bfor="([^"]+)"/g],
  ['aria-labelledby', /\baria-labelledby="([^"]+)"/g],
  ['aria-describedby', /\baria-describedby="([^"]+)"/g],
  ['aria-controls', /\baria-controls="([^"]+)"/g],
  ['list', /<input\b[^>]*\blist="([^"]+)"/g]
];
for (const [name, re] of refAttrs) {
  for (const m of markup.matchAll(re)) {
    for (const ref of m[1].split(/\s+/)) {
      if (ref && !idSet.has(ref)) fail(`${name}="${ref}" points at a missing id`);
    }
  }
}

// 5) no debug leftovers in the page
for (const pat of [/\bconsole\.(log|debug|info|trace)\(/, /\bdebugger\b/, /\bTODO\b/, /\bFIXME\b/]) {
  const hit = html.match(pat);
  if (hit) fail('leftover debug marker: ' + hit[0]);
}

// 5b) index.html must be the build output of src/ (npm run build)
try {
  const srcDir = path.join(ROOT, 'src');
  if (fs.existsSync(srcDir)) {
    const rd = (d, ext) => fs.readdirSync(path.join(srcDir, d)).filter(f => f.endsWith(ext)).sort().map(f => fs.readFileSync(path.join(srcDir, d, f), 'utf8').replace(/\r\n/g, '\n'));
    const built = fs.readFileSync(path.join(srcDir, 'shell', 'head.html'), 'utf8').replace(/\r\n/g, '\n')
      + rd('styles', '.css').join('')
      + fs.readFileSync(path.join(srcDir, 'shell', 'mid.html'), 'utf8').replace(/\r\n/g, '\n')
      + rd('js', '.js').join('')
      + fs.readFileSync(path.join(srcDir, 'shell', 'tail.html'), 'utf8').replace(/\r\n/g, '\n');
    if (built !== html) fail('index.html is out of date with src/ (run: npm run build)');
  }
} catch (e) { fail('src/ build check failed: ' + e.message); }

// 6) SPDX + version consistency
if (!/SPDX-License-Identifier:\s*MIT/.test(html)) fail('missing SPDX-License-Identifier header');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const ver = html.match(/const APP_VERSION = '([^']+)'/);
if (!ver) fail('APP_VERSION constant not found');
else if (ver[1] !== pkg.version) fail(`APP_VERSION (${ver[1]}) != package.json version (${pkg.version})`);

// sw.js carries BUILD_VERSION inside its own bytes (it also names the cache). A release must
// bump it, otherwise an installed PWA never sees a new worker and stays on the old build.
const swText = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const swVer = swText.match(/const BUILD_VERSION = '([^']+)'/);
if (!swVer) fail('sw.js has no BUILD_VERSION constant');
else if (swVer[1] !== pkg.version) fail(`sw.js BUILD_VERSION (${swVer[1]}) != package.json version (${pkg.version})`);
if (/register\('sw\.js\?v=/.test(html)) fail('index.html must not register sw.js with a ?v= query (pins update checks to the old URL)');
// version.json (the in-page 更新日志 / "newer build published" feed) must match package.json.
if (!fs.existsSync(path.join(ROOT, 'version.json'))) fail('version.json is missing (run: npm run version)');
else {
  try {
    const vj = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));
    if (vj.app !== 'exam-schedule') fail('version.json app field is not exam-schedule');
    if (vj.version !== pkg.version) fail(`version.json version (${vj.version}) != package.json (${pkg.version}) — run: npm run version`);
    if (!Array.isArray(vj.releases) || !vj.releases.length) fail('version.json has no releases');
    // V8: every release carries user-facing entries in the 版本历史记录 style
    // 「新增／改进／修正：功能／界面 - 描述」, ordered 新增 → 改进 → 修正, with no internal
    // item codes / jargon / file names and no raw CHANGELOG notes.
    const BAD = [/\b[ULMV]\d+\b/, /\b(?:CHANGELOG|README|version\.json|localStorage|axe|OCR|PWA|src\/|scripts\/|tests\/)/i, /[\w-]+\.(?:js|mjs|json|css|html|md)\b/];
    const ENTRY = /^(新增|改进|修正)[：:]\s*(功能|界面)\s*[-–—]\s*\S/;
    const ORDER = { 新增: 0, 改进: 1, 修正: 2 };
    const SCOPE_ORDER = { 功能: 0, 界面: 1 };
    const rank = (e) => { const m = e.match(/^(新增|改进|修正)[：:]\s*(功能|界面)/); return m ? ORDER[m[1]] * 2 + SCOPE_ORDER[m[2]] : 99; };
    for (const r of (vj.releases || [])) {
      if (!Array.isArray(r.entries) || !r.entries.length) { fail(`version.json release ${r.version} has no entries`); continue; }
      let prev = -1;
      for (const e of r.entries) {
        if (!ENTRY.test(e)) fail(`version.json entry ${r.version} is not 「新增／改进／修正：功能／界面 - 描述」: ${String(e).slice(0, 30)}`);
        else { const o = rank(e); if (o < prev) fail(`version.json entries ${r.version} are not grouped 新增→改进→修正 (功能→界面 within a group)`); prev = o; }
        for (const re of BAD) { const hit = e.match(re); if (hit) fail(`version.json entry ${r.version} contains internal detail "${hit[0]}"`); }
      }
      if (r.notes) fail(`version.json release ${r.version} still carries raw CHANGELOG notes`);
      if (r.announcement) fail(`version.json release ${r.version} still uses the old free-text announcement field`);
    }
    // and it must match docs/announcements.json (source of truth for the wording)
    if (fs.existsSync(path.join(ROOT, 'docs', 'announcements.json'))) {
      const ann = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'announcements.json'), 'utf8'));
      if (!ann[pkg.version]) fail('docs/announcements.json has no announcement for ' + pkg.version);
    }
  } catch (e) { fail('version.json is not valid JSON: ' + e.message); }
}
// L3: feed/timetable.ics must match what scripts/make-feed.mjs generates from feed/exams.json.
if (fs.existsSync(path.join(ROOT, 'feed', 'exams.json'))) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'make-feed.mjs'), '--check'], { encoding: 'utf8' });
  if (r.status !== 0) fail('feed/timetable.ics is stale (run: npm run feed)');
}
const chg = fs.existsSync(path.join(ROOT, 'CHANGELOG.md')) ? fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8') : '';
if (chg && !chg.includes('## [' + pkg.version + ']')) fail(`CHANGELOG.md has no section for ${pkg.version}`);
if (!fs.existsSync(path.join(ROOT, 'LICENSE'))) fail('LICENSE missing');

// 7) committed release/ artifacts must match the current index.html (when present)
const relDir = path.join(ROOT, 'release');
const relHtml = path.join(relDir, `exam-schedule-v${pkg.version}.html`);
const relSums = path.join(relDir, 'SHA256SUMS.txt');
if (fs.existsSync(relDir) && fs.readdirSync(relDir).length) {
  if (!fs.existsSync(relHtml)) fail(`release/exam-schedule-v${pkg.version}.html is missing (run: npm run release)`);
  else if (!fs.readFileSync(relHtml).equals(Buffer.from(html, 'utf8'))) fail('release/ html differs from index.html (run: npm run release)');
  if (!fs.existsSync(relSums)) fail('release/SHA256SUMS.txt is missing (run: npm run release)');
  else {
    const crypto = await import('node:crypto');
    const sums = fs.readFileSync(relSums, 'utf8').trim().split(/\r?\n/);
    const hashes = {};
    for (const line of sums) {
      const m = line.match(/^([0-9a-f]{64})\s+\*?(.+)$/);
      if (m) hashes[m[2].trim()] = m[1];
    }
    for (const name of fs.readdirSync(relDir)) {
      if (name === 'SHA256SUMS.txt') continue;
      const buf = fs.readFileSync(path.join(relDir, name));
      const digest = crypto.createHash('sha256').update(buf).digest('hex');
      if (hashes[name] !== digest) fail(`release/${name} does not match SHA256SUMS.txt (run: npm run release)`);
    }
  }
}

// 8) soft checks
if (html.includes('cdn.jsdelivr.net') && !fs.existsSync(path.join(ROOT, 'THIRD-PARTY-NOTICES.md'))) fail('THIRD-PARTY-NOTICES.md missing for the OCR CDN assets');
if (/[\u4e00-\u9fff]/.test(html) && !/<html[^>]+lang="zh-CN"/.test(html)) fail('lang attribute should be zh-CN');
const size = Buffer.byteLength(html, 'utf8');
if (size > 260 * 1024) warns.push(`index.html is ${(size / 1024).toFixed(0)} KB (budget 260 KB)`);

for (const w of warns) console.log('WARN  ' + w);
if (errors.length) {
  errors.forEach(e => console.log('FAIL  ' + e));
  console.log(`\nSUMMARY: lint failed (${errors.length} error${errors.length > 1 ? 's' : ''})`);
  process.exit(1);
}
console.log(`PASS  lint ok — ${ids.length} ids unique, ${scripts.length} script block(s) parse, ${(size / 1024).toFixed(0)} KB`);
