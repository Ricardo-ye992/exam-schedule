// Writes version.json (served next to index.html on Pages) from package.json, CHANGELOG.md and
// docs/announcements.json.
//
// The page fetches it on http(s) to tell a user that a newer build exists, and shows the
// user-facing release announcement of each version inside the 「更新日志」 dialog.
//
// `announcement` is a short, plain-Chinese summary written for students (2–4 sentences): what
// changed and why it matters. It comes from docs/announcements.json — NEVER from the
// developer-facing CHANGELOG bullets (no internal codes like U1/L1/V1/M1, no jargon).
//
//   node scripts/make-version.mjs          write version.json
//   node scripts/make-version.mjs --check  fail when version.json is missing or stale
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
const announcementsFile = path.join(ROOT, 'docs', 'announcements.json');
const announcements = fs.existsSync(announcementsFile) ? JSON.parse(fs.readFileSync(announcementsFile, 'utf8')) : {};
const check = process.argv.includes('--check');

// Parse "## [x.y.z] - YYYY-MM-DD" sections into { version, date } (dates only: the dialog shows
// the announcement, not the CHANGELOG bullets).
function parseChangelogDates(text) {
  const out = [];
  const re = /^## \[(\d+\.\d+\.\d+)\]\s+-\s+(\d{4}-\d{2}-\d{2})\s*$/gm;
  let m;
  while ((m = re.exec(text)) !== null) out.push({ version: m[1], date: m[2] });
  return out;
}

const dates = parseChangelogDates(changelog);
const latest = dates[0];
if (!latest || latest.version !== pkg.version) {
  console.error(`version.json: CHANGELOG top version (${latest && latest.version}) != package.json (${pkg.version})`);
  process.exit(1);
}

// The announcement must be plain Chinese for students: no internal item codes (U1/L1/M1/V1…),
// no file paths / code identifiers / tool names — those belong in CHANGELOG, not in the dialog.
const FORBIDDEN = [
  /\b[ULMV]\d+\b/,                       // internal plan ids (U1, L1, M1, V1 …)
  /\b(?:CHANGELOG|README|version\.json|localStorage|SW|axe|OCR|PWA|src\/|scripts\/|tests\/)/i,
  /[\w-]+\.(?:js|mjs|json|css|html|md)\b/, // file names
  // Meta-commentary about how the announcement itself is written (not a change the user got).
  // NOTE: "更新说明" alone is allowed (1.4.0 legitimately says the version button opens 更新说明);
  // only phrases that talk ABOUT the writing are blocked.
  /面向普通用户|这几句话|用几句话|讲清这次|更新说明现在|更新说明改|本次更新说明|公告的写法|写作规范|不再逐条/
];
const problems = [];
const releases = [];
for (const { version, date } of dates.slice(0, 5)) {
  const raw = typeof announcements[version] === 'string' ? announcements[version].trim() : '';
  if (!raw) problems.push(`docs/announcements.json has no announcement for ${version}`);
  const text = raw.replace(/\s+/g, ' ');
  if (text) {
    if (text.length < 30) problems.push(`announcement for ${version} is too short (${text.length} chars)`);
    if (text.length > 260) problems.push(`announcement for ${version} is too long (${text.length} chars)`);
    for (const re of FORBIDDEN) {
      const hit = text.match(re);
      if (hit) problems.push(`announcement for ${version} mentions internal detail "${hit[0]}" — write it for users`);
    }
  }
  releases.push({ version, date, announcement: text });
}
function cmp(a, b) {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0); }
  return 0;
}
for (const v of Object.keys(announcements)) {
  // A draft entry for the next version is fine (it becomes live once CHANGELOG has that section).
  if (!dates.some((d) => d.version === v) && cmp(v, latest.version) <= 0) problems.push(`docs/announcements.json has an announcement for unknown version ${v}`);
}
if (problems.length) {
  console.error('version.json refused:\n - ' + [...new Set(problems)].join('\n - '));
  process.exit(1);
}

const payload = {
  app: 'exam-schedule',
  version: pkg.version,
  releasedAt: latest.date,
  releases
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
console.log('wrote version.json — ' + payload.version + ', ' + payload.releases.length + ' releases (announcements from docs/announcements.json)');
