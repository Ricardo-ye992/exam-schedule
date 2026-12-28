// Formatting helpers, term tools and exam shape edge cases.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPure } from '../run-unit.mjs';

const P = loadPure();
const shape = (v) => JSON.parse(JSON.stringify(v));

test('formatFullTime renders end time with an en dash', () => {
  assert.equal(P.formatFullTime({ datetime: '2027-01-09T14:30', endTime: '16:30' }), '2027年1月9日 14:30–16:30');
  assert.equal(P.formatFullTime({ datetime: '2027-12-31T23:59', endTime: '' }), '2027年12月31日 23:59');
});

test('formatDate uses a Chinese year-month-day form', () => {
  const out = P.formatDate('2027-01-05');
  assert.ok(out.includes('2027'));
  assert.ok(out.includes('1'));
  assert.ok(out.includes('5'));
});

test('shortName leaves short names intact and truncates very long ones', () => {
  assert.equal(P.shortName('线性代数'), '线性代数');
  assert.equal(P.shortName(''), '');
  const long = '这是一个非常非常长的课程名称用来测试截断行为是否会发生并且不超过上限长度';
  assert.ok(P.shortName(long).length < long.length);
});

test('examSpan normalises duration when endTime missing or earlier than start', () => {
  const a = P.examSpan({ datetime: '2027-01-05T19:00', endTime: '21:00' });
  assert.equal(a.end - a.start, 2 * 3600 * 1000);
  const b = P.examSpan({ datetime: '2027-01-05T19:00', endTime: '' });
  assert.equal(b.end - b.start, 60000); // min 1 minute so a zero-length exam stays selectable
});

test('examEnd returns same instant as start when endTime is empty', () => {
  const start = P.parseLocal('2027-01-05T19:00');
  const end = P.examEnd({ datetime: '2027-01-05T19:00', endTime: '' });
  assert.equal(end.getTime(), start.getTime());
});

test('normalizeExam maps a missing term from its date', () => {
  const e = P.normalizeExam({ course: '课', location: 'A', type: '闭卷', datetime: '2027-06-01T09:00' });
  assert.equal(e.term, '2026-2027 春');
});

test('normalizeExam keeps an explicit term and trims it', () => {
  const e = P.normalizeExam({ course: '课', location: 'A', type: '闭卷', datetime: '2027-06-01T09:00', term: '  2027-2028 秋  ' });
  assert.equal(e.term, '2027-2028 秋');
});

test('normalizeExam coerces status to pending/completed only', () => {
  assert.equal(P.normalizeExam({ course: '课', location: 'A', type: '闭卷', datetime: '2027-06-01T09:00', status: 'completed' }).status, 'completed');
  assert.equal(P.normalizeExam({ course: '课', location: 'A', type: '闭卷', datetime: '2027-06-01T09:00', status: 'weird' }).status, 'pending');
});

test('the three canonical exam types are kept by normalizeExam', () => {
  for (const t of ['开卷', '闭卷', '汇报']) {
    const e = P.normalizeExam({ course: '课', location: 'A', type: t, datetime: '2027-06-01T09:00' });
    assert.equal(e && e.type, t);
  }
});

test('半开卷 is folded into 开卷 by the type extractor (it is not a stored type)', () => {
  assert.equal(P.isValidExam({ course: '课', location: 'A', type: '半开卷', datetime: '2027-06-01T09:00' }), false);
  const cand = P.makeExamCandidate({ course: '课', date: '2027-06-01', start: '09:00', location: 'A', type: '半开卷' });
  assert.equal(cand.exam.type, '开卷');
});

test('parseLocal handles single-digit month/day via string format', () => {
  const d = P.parseLocal('2027-01-05T09:05');
  assert.equal(d.getMonth(), 0);
  assert.equal(d.getDate(), 5);
  assert.equal(d.getMinutes(), 5);
});

test('esc leaves CJK and normal text untouched', () => {
  assert.equal(P.esc('考试安排 2027'), '考试安排 2027');
});

test('tokenize deduplicates nothing but keeps order', () => {
  assert.deepEqual(shape(P.tokenize('A b A')), ['a', 'b', 'a']);
});

test('examMatches is case-insensitive and ignores surrounding spaces in tokens', () => {
  const e = { course: 'Data Structures', type: '闭卷', location: 'Lab 1', notes: 'Open Book' };
  assert.equal(P.examMatches(e, ['data']), true);
  assert.equal(P.examMatches(e, ['lab']), true);
  assert.equal(P.examMatches(e, ['open', 'book']), true);
  assert.equal(P.examMatches(e, ['missing']), false);
});
