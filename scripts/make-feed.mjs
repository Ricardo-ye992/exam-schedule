// Builds the optional calendar-subscription feed (L3).
//
//   feed/exams.json  →  feed/timetable.ics   (served at https://<user>.github.io/<repo>/feed/timetable.ics)
//
// The app itself is single-file, local-first, with no backend: a subscription URL can only be
// served if the owner publishes a static .ics. This script turns a small template of exams into
// an RFC 5545 calendar; a scheduled GitHub Actions workflow (feed.yml) regenerates it on changes
// and every day, so a subscriber's calendar app keeps pulling the same URL.
//
//   node scripts/make-feed.mjs          write feed/timetable.ics
//   node scripts/make-feed.mjs --check  fail when feed/timetable.ics is missing or stale
//
// The template is OFF by default (enabled:false → the feed is NOT published). Turning it on
// makes the URL readable by anyone who has the link.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FEED_DIR = path.join(ROOT, 'feed');
const SRC = path.join(FEED_DIR, 'exams.json');
const OUT = path.join(FEED_DIR, 'timetable.ics');
const ICS_TZ = 'Asia/Shanghai';

const check = process.argv.includes('--check');
const raw = fs.existsSync(SRC) ? JSON.parse(fs.readFileSync(SRC, 'utf8')) : { enabled: false, exams: [] };

function pad2(n) { return String(n).padStart(2, '0'); }
function parseLocal(iso) {
  const [d, t] = iso.split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi] = t.split(':').map(Number);
  return new Date(y, mo - 1, da, h, mi, 0, 0);
}
function icsEscape(v) {
  return String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}
function icsFold(line) {
  if (Buffer.byteLength(line, 'utf8') <= 75) return line;
  const parts = []; let cur = ''; let len = 0;
  for (const ch of line) {
    const l = Buffer.byteLength(ch, 'utf8');
    if (len + l > 75) { parts.push(cur); cur = ' ' + ch; len = 1 + l; } else { cur += ch; len += l; }
  }
  if (cur) parts.push(cur);
  return parts.join('\r\n');
}
function icsLocal(d) {
  return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + pad2(d.getMinutes()) + '00';
}
function icsUtcStamp(d) {
  return d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate()) + 'T' + pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + pad2(d.getUTCSeconds()) + 'Z';
}

function buildIcs(exams, stamp) {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Exam Schedule//CN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:Exam Schedule 考试安排', 'X-WR-TIMEZONE:' + ICS_TZ,
    'BEGIN:VTIMEZONE', 'TZID:' + ICS_TZ, 'BEGIN:STANDARD', 'DTSTART:19700101T000000',
    'TZOFFSETFROM:+0800', 'TZOFFSETTO:+0800', 'TZNAME:CST', 'END:STANDARD', 'END:VTIMEZONE'
  ];
  exams.forEach((e, i) => {
    const start = parseLocal(e.datetime);
    lines.push('BEGIN:VEVENT');
    lines.push('UID:' + (e.id || 'feed-' + i) + '@exam-schedule-feed.local');
    lines.push('DTSTAMP:' + stamp);
    lines.push('DTSTART;TZID=' + ICS_TZ + ':' + icsLocal(start));
    if (e.endTime) lines.push('DTEND;TZID=' + ICS_TZ + ':' + icsLocal(parseLocal(e.datetime.slice(0, 10) + 'T' + e.endTime)));
    lines.push('SUMMARY:' + icsEscape('【' + (e.type || '闭卷') + '】' + e.course));
    lines.push('LOCATION:' + icsEscape(e.location || ''));
    const desc = ['考试类型：' + (e.type || '闭卷'), '考试地点：' + (e.location || ''), '考试时间：' + e.datetime.replace('T', ' ')];
    if (e.notes) desc.push('备注：' + e.notes);
    lines.push('DESCRIPTION:' + icsEscape(desc.join('\n')));
    lines.push('BEGIN:VALARM'); lines.push('ACTION:DISPLAY'); lines.push('TRIGGER:-PT24H');
    lines.push('DESCRIPTION:' + icsEscape('明天考试：' + e.course)); lines.push('END:VALARM');
    lines.push('END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.map(icsFold).join('\r\n') + '\r\n';
}

const enabled = raw.enabled === true;
const exams = Array.isArray(raw.exams) ? raw.exams : [];
let text;
if (!enabled) {
  // Disabled by default: publish an empty calendar (if the file is still deployed) rather than
  // leaking anything. Feed is OFF unless the owner explicitly turns it on.
  text = buildIcs([], icsUtcStamp(new Date(2026, 0, 1, 0, 0, 0)));
} else {
  // Deterministic DTSTAMP: the newest exam timestamp, NOT "now", so repeated builds are stable
  // (a changing DTSTAMP would make the feed look different on every run).
  const stamp = exams.length ? icsUtcStamp(parseLocal(exams[exams.length - 1].datetime)) : icsUtcStamp(new Date(2026, 0, 1, 0, 0, 0));
  text = buildIcs(exams, stamp);
}

if (check) {
  if (!fs.existsSync(OUT)) { console.error('feed/timetable.ics is missing (run: npm run feed)'); process.exit(1); }
  if (fs.readFileSync(OUT, 'utf8') !== text) { console.error('feed/timetable.ics is stale (run: npm run feed)'); process.exit(1); }
  console.log('feed ok — ' + exams.length + ' exams, enabled=' + enabled);
  process.exit(0);
}
fs.mkdirSync(FEED_DIR, { recursive: true });
fs.writeFileSync(OUT, text);
console.log('wrote feed/timetable.ics — ' + exams.length + ' exams, enabled=' + enabled);
