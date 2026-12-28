// Writes version.json (served next to index.html on Pages) from package.json + CHANGELOG.md.
// The page fetches it on http(s) to tell a user that a newer build exists, and shows the
// release notes of the running build inside the 「更新日志」 dialog.
//
//   node scripts/make-version.mjs          write version.json
//   node scripts/make-version.mjs --check  fail when version.json is missing or stale
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
const check = process.argv.includes('--check');

// Parse "## [x.y.z] - YYYY-MM-DD" sections into { version, date, notes[] }
function parseChangelog(text) {
  const out = [];
  const re = /^## \[(\d+\.\d+\.\d+)\]\s+-\s+(\d{4}-\d{2}-\d{2})\s*$/gm;
  let m;
  const heads = [];
  while ((m = re.exec(text)) !== null) heads.push({ version: m[1], date: m[2], start: m.index, bodyStart: re.lastIndex });
  heads.forEach((h, i) => {
    const end = i + 1 < heads.length ? heads[i + 1].start : text.length;
    const body = text.slice(h.bodyStart, end);
    // Bullets wrap across lines in CHANGELOG.md: merge continuation lines into their bullet,
    // drop ### sub-headings and blank lines.
    const notes = [];
    let cur = null;
    for (const raw of body.split('\n')) {
      const line = raw.trim();
      if (/^[-*]\s+/.test(line)) {
        if (cur) notes.push(cur);
        cur = line.replace(/^[-*]\s+/, '');
      } else if (/^###\s+/.test(line) || line === '') {
        if (cur && line === '') { notes.push(cur); cur = null; }
      } else if (cur) {
        cur += ' ' + line;
      }
    }
    if (cur) notes.push(cur);
    const clean = notes.map((n) => n.replace(/\*\*/g, '').replace(/`/g, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    out.push({ version: h.version, date: h.date, notes: clean });
  });
  return out;
}

const releases = parseChangelog(changelog);
const latest = releases[0];
if (!latest || latest.version !== pkg.version) {
  console.error(`version.json: CHANGELOG top version (${latest && latest.version}) != package.json (${pkg.version})`);
  process.exit(1);
}
// Keep the payload small: the page only needs the latest few releases for the 更新日志 dialog.
const payload = {
  app: 'exam-schedule',
  version: pkg.version,
  releasedAt: latest.date,
  releases: releases.slice(0, 5)
};
const text = JSON.stringify(payload, null, 2) + '\n';
const outFile = path.join(ROOT, 'version.json');

if (check) {
  if (!fs.existsSync(outFile)) { console.error('version.json is missing (run: npm run version)'); process.exit(1); }
  if (fs.readFileSync(outFile, 'utf8') !== text) { console.error('version.json is stale (run: npm run version)'); process.exit(1); }
  console.log('version.json ok — ' + payload.version + ', ' + payload.releases.length + ' releases');
  process.exit(0);
}
fs.writeFileSync(outFile, text);
console.log('wrote version.json — ' + payload.version + ', ' + payload.releases.length + ' releases, ' + payload.releases[0].notes.length + ' notes');
