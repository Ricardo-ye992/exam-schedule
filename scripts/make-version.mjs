// Writes version.json (served next to index.html on Pages) from package.json, CHANGELOG.md and
// docs/announcements.json.
//
// The page fetches it on http(s) to tell a user that a newer build exists, and shows the
// user-facing release announcement of each version inside the 「更新日志」 dialog.
//
// `entries` is the user-facing release history in the reference style (「版本历史记录」):
//   「新增：功能 - 描述」「改进：界面 - 描述」「修正：功能 - 描述」
// grouped 新增 → 改进 → 修正. It comes from docs/announcements.json — NEVER from the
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
const ENTRY_RE = /^(新增|改进|修正)[：:]\s*(功能|界面)\s*[-–—]\s*\S/;
const ORDER = { 新增: 0, 改进: 1, 修正: 2 };
const SCOPE_ORDER = { 功能: 0, 界面: 1 };
// Full grouping key: category first (新增 → 改进 → 修正), then scope (功能 → 界面).
const entryRank = (e) => { const m = e.match(/^(新增|改进|修正)[：:]\s*(功能|界面)/); return m ? ORDER[m[1]] * 2 + SCOPE_ORDER[m[2]] : 99; };
const problems = [];
const releases = [];
// Every released version, newest first and down to the very first one — the 版本历史记录 dialog
// must be able to show the whole history (no "latest N" cut-off).
for (const { version, date } of dates) {
  const raw = announcements[version];
  const list = Array.isArray(raw) ? raw.map((x) => String(x || '').trim()).filter(Boolean)
    : (typeof raw === 'string' ? raw.split('\n').map((x) => x.trim()).filter(Boolean) : []);
  if (!list.length) problems.push(`docs/announcements.json has no entries for ${version}`);
  let prevRank = -1;
  for (const entry of list) {
    if (!ENTRY_RE.test(entry)) problems.push(`entry for ${version} must start with 「新增／改进／修正：功能／界面 - 描述」: ${entry.slice(0, 40)}`);
    else {
      const r = entryRank(entry);
      if (r < prevRank) problems.push(`entries for ${version} must be grouped 新增→改进→修正, and 功能→界面 inside a group: ${entry.slice(0, 30)}`);
      prevRank = r;
    }
    if (entry.length > 90) problems.push(`entry for ${version} is too long (${entry.length} chars): ${entry.slice(0, 30)}…`);
    for (const re of FORBIDDEN) {
      const hit = entry.match(re);
      if (hit) problems.push(`entry for ${version} mentions internal detail "${hit[0]}" — write it for users`);
    }
  }
  releases.push({ version, date, entries: list });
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
console.log('wrote version.json — ' + payload.version + ', ' + payload.releases.length + ' releases (entries from docs/announcements.json)');
