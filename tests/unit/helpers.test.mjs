// Pure-function unit tests (node --test). Loads src/js through a DOM stub once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPure } from '../run-unit.mjs';

const P = loadPure();
// Objects returned from the vm realm have a different prototype; compare plain JSON shapes.
const shape = (v) => JSON.parse(JSON.stringify(v));

test('esc escapes HTML special characters', () => {
  assert.equal(P.esc('a < b & c > d "e" \'f\''), 'a &lt; b &amp; c &gt; d &quot;e&quot; &#39;f&#39;');
  assert.equal(P.esc('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(P.esc(''), '');
});

test('parseLocal builds a local Date from YYYY-MM-DDTHH:mm', () => {
  const d = P.parseLocal('2027-01-05T19:30');
  assert.equal(d.getFullYear(), 2027);
  assert.equal(d.getMonth(), 0);
  assert.equal(d.getDate(), 5);
  assert.equal(d.getHours(), 19);
  assert.equal(d.getMinutes(), 30);
});

test('termForDate maps months to the academic term', () => {
  assert.equal(P.termForDate(new Date(2026, 7, 1)), '2026-2027 秋');   // Aug
  assert.equal(P.termForDate(new Date(2026, 11, 15)), '2026-2027 秋'); // Dec
  assert.equal(P.termForDate(new Date(2027, 0, 10)), '2026-2027 秋');  // Jan
  assert.equal(P.termForDate(new Date(2027, 2, 1)), '2026-2027 春');   // Mar
  assert.equal(P.termForDate(new Date(2027, 6, 31)), '2026-2027 春');  // Jul
});

test('parseTermValue / composeTerm / termYearLabel / termHalfLabel round-trip', () => {
  assert.deepEqual(shape(P.parseTermValue('2026-2027 秋')), { year: '2026', half: '秋' });
  assert.deepEqual(shape(P.parseTermValue('2026–2027 春')), { year: '2026', half: '春' });
  assert.equal(P.parseTermValue('不是学期'), null);
  assert.equal(P.composeTerm('2026', '春'), '2026-2027 春');
  assert.equal(P.composeTerm('', '春'), '');
  assert.equal(P.termYearLabel('2026'), '2026-2027');
  assert.equal(P.termHalfLabel('秋'), '秋季');
  assert.equal(P.termHalfLabel('春'), '春季');
  assert.equal(P.termHalfLabel('寒假'), '寒假');
  assert.equal(P.termHalfLabel(''), '学期');
});

test('isValidExam rejects malformed records', () => {
  const ok = { course: '高数', location: 'A101', type: '闭卷', datetime: '2027-01-05T19:00' };
  assert.equal(P.isValidExam(ok), true);
  assert.equal(P.isValidExam({ ...ok, course: '  ' }), false);
  assert.equal(P.isValidExam({ ...ok, location: '' }), false);
  assert.equal(P.isValidExam({ ...ok, type: '未知' }), false);
  assert.equal(P.isValidExam({ ...ok, datetime: '2027-01-05 19:00' }), false);
  assert.equal(P.isValidExam({ ...ok, datetime: '2027-02-30T19:00' }), false);
  assert.equal(P.isValidExam({ ...ok, endTime: '9:00' }), false);
  assert.equal(P.isValidExam({ ...ok, endTime: '21:00' }), true);
  assert.equal(P.isValidExam(null), false);
});

test('normalizeExam fills defaults and truncates long fields', () => {
  const n = P.normalizeExam({ course: '  课程  ', location: ' 地点 ', type: '开卷', datetime: '2027-03-02T09:00', notes: '  ' + 'x'.repeat(120) });
  assert.equal(n.course, '课程');
  assert.equal(n.location, '地点');
  assert.equal(n.type, '开卷');
  assert.equal(n.status, 'pending');
  assert.equal(n.locked, false);
  assert.equal(n.manual, false);
  assert.equal(n.term, '2026-2027 春');
  assert.equal(n.notes.length, 100);
  assert.ok(n.id && typeof n.id === 'string');
  assert.equal(P.normalizeExam({ course: '', location: 'A', type: '闭卷', datetime: '2027-01-05T09:00' }), null);
});

test('examEnd uses endTime when present and falls back to start', () => {
  const withEnd = P.examEnd({ datetime: '2027-01-05T19:00', endTime: '21:00' });
  assert.equal(withEnd.getHours(), 21);
  const noEnd = P.examEnd({ datetime: '2027-01-05T19:00', endTime: '' });
  assert.equal(noEnd.getHours(), 19);
  assert.equal(noEnd.getMinutes(), 0);
});

test('examSignature is stable and differs per field', () => {
  const a = { course: ' 课程A ', datetime: '2027-01-05T19:00', endTime: '21:00', location: ' 101 ', type: '闭卷' };
  const b = { ...a, course: '课程A', location: '101' };
  assert.equal(P.examSignature(a), P.examSignature(b));
  assert.notEqual(P.examSignature(a), P.examSignature({ ...a, endTime: '20:00' }));
  assert.equal(P.examSignature(a), '课程A|2027-01-05T19:00|21:00|101|闭卷');
});

test('formatFullTime / formatDate / shortName', () => {
  assert.equal(P.formatFullTime({ datetime: '2027-01-05T19:00', endTime: '21:00' }), '2027年1月5日 19:00–21:00');
  assert.equal(P.formatFullTime({ datetime: '2027-01-05T19:00', endTime: '' }), '2027年1月5日 19:00');
  assert.match(P.formatDate('2027-01-05'), /2027.*1.*5/);
  assert.equal(P.shortName('高等数学（上）'), '高等数学（上）');
  assert.ok(P.shortName('x'.repeat(50)).length <= 50);
});

test('tokenize lowercases and splits on whitespace', () => {
  assert.deepEqual(shape(P.tokenize('  数学  Exam ')), ['数学', 'exam']);
  assert.deepEqual(shape(P.tokenize('')), []);
});

test('examMatches covers course, type, location and notes', () => {
  const e = { course: '线性代数', type: '闭卷', location: '示例楼 204', notes: '可带计算器', term: '2026-2027 秋' };
  assert.equal(P.examMatches(e, ['线性']), true);
  assert.equal(P.examMatches(e, ['闭卷']), true);
  assert.equal(P.examMatches(e, ['204']), true);
  assert.equal(P.examMatches(e, ['计算器']), true);
  assert.equal(P.examMatches(e, ['物理']), false);
  assert.equal(P.examMatches(e, ['线性', '计算器']), true);
  assert.equal(P.examMatches(e, ['线性', '物理']), false);
  assert.equal(P.examMatches(e, []), true);
});

test('parseIcsDateTime handles Z, floating and TZID forms', () => {
  const utc = P.parseIcsDateTime('20270105T110000Z');
  assert.ok(utc && /^\d{4}-\d{2}-\d{2}$/.test(utc.date) && /^\d{2}:\d{2}$/.test(utc.time));
  assert.deepEqual(shape(P.parseIcsDateTime('20270105T190000')), { date: '2027-01-05', time: '19:00' });
  assert.equal(P.parseIcsDateTime('bad'), null);
});

test('icsEscape escapes backslash, ; , and newlines', () => {
  assert.equal(P.icsEscape('a;b,c'), 'a\\;b\\,c');
  assert.equal(P.icsEscape('line1\nline2'), 'line1\\nline2');
  assert.equal(P.icsEscape('a\\b'), 'a\\\\b');
  assert.equal(P.icsEscape(null), '');
});

test('icsFold folds at 75 octets and keeps multi-byte chars intact', () => {
  const short = 'SUMMARY:abc';
  assert.equal(P.icsFold(short), short);
  const long = 'DESCRIPTION:' + '中'.repeat(60);
  const folded = P.icsFold(long);
  assert.ok(folded.includes('\r\n '));
  const lines = folded.split('\r\n');
  assert.ok(lines.every((l) => new TextEncoder().encode(l).length <= 75 + 1));
  assert.equal(folded.replace(/\r\n /g, ''), long);
});

test('makeExamCandidate validates required fields and infers term', () => {
  const ok = P.makeExamCandidate({ course: '高数', date: '2027-01-05', start: '19:00', location: 'A101' });
  assert.ok(ok.exam);
  assert.equal(ok.exam.term, '2026-2027 秋');
  assert.equal(ok.exam.type, '闭卷');
  assert.ok(P.makeExamCandidate({ course: '', date: '2027-01-05', start: '19:00', location: 'A101' }).error);
  assert.ok(P.makeExamCandidate({ course: '高数', date: '', start: '19:00', location: 'A101' }).error);
});

test('defaultExams produces three upcoming pending exams relative to a base date', () => {
  const base = new Date(2026, 11, 26, 10, 0, 0);
  const list = P.defaultExams(base);
  assert.equal(list.length, 3);
  assert.deepEqual(shape(list.map((e) => e.datetime)), ['2027-01-05T19:00', '2027-01-07T19:00', '2027-01-08T19:00']);
  assert.equal(list.every((e) => e.status === 'pending'), true);
});
