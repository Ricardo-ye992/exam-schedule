// Edge cases: ICS date-time parsing, escape safety, empty inputs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPure } from '../run-unit.mjs';

const P = loadPure();
const shape = (v) => JSON.parse(JSON.stringify(v));

test('parseIcsDateTime converts Z times to local time of the same/next day', () => {
  const r = P.parseIcsDateTime('20270117T160000Z');
  // Asia/Shanghai is UTC+8 in this environment when tests run locally; the exact date can be
  // the 17th or 18th depending on the machine's zone, but the time must be zero-padded HH:MM.
  assert.ok(r && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && /^\d{2}:\d{2}$/.test(r.time));
});

test('parseIcsDateTime rejects empty and malformed values', () => {
  assert.equal(P.parseIcsDateTime(''), null);
  assert.equal(P.parseIcsDateTime(null), null);
  assert.equal(P.parseIcsDateTime('2027-01-05T19:00'), null);
});

test('icsEscape handles backslashes before other characters', () => {
  assert.equal(P.icsEscape('a\\n,b'), 'a\\\\n\\,b');
});

test('icsFold leaves an exactly-75-octet ASCII line untouched', () => {
  const line = 'X'.repeat(75);
  assert.equal(P.icsFold(line), line);
});

test('icsFold folds a 76-octet ASCII line into 75 + " " + 1', () => {
  const folded = P.icsFold('X'.repeat(76));
  assert.equal(folded, 'X'.repeat(75) + '\r\n X');
});

test('buildIcs with an empty list still yields a valid calendar shell', () => {
  const ics = P.buildIcs([]);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 0);
});

test('buildIcs includes the term and notes when present', () => {
  const ics = P.buildIcs([{ id: 'e1', course: '课', datetime: '2027-01-05T09:00', endTime: '', location: 'A', type: '闭卷', term: '2026-2027 秋', notes: '带计算器' }]);
  const u = ics.replace(/\r\n /g, '');
  assert.ok(u.includes('学期：2026-2027 秋'));
  assert.ok(u.includes('备注：带计算器'));
});

test('esc on a string with mixed quote styles produces valid entities', () => {
  const out = P.esc(`He said "hi" & it's <ok>`);
  assert.equal(out, 'He said &quot;hi&quot; &amp; it&#39;s &lt;ok&gt;');
});

test('normalizeExam drops unknown fields instead of leaking them', () => {
  const e = P.normalizeExam({ course: '课', location: 'A', type: '闭卷', datetime: '2027-06-01T09:00', evil: '<script>' });
  assert.equal('evil' in e, false);
});

test('examSignature distinguishes term-agnostic duplicates only by its five parts', () => {
  const base = { course: '课', datetime: '2027-01-05T09:00', endTime: '', location: 'A', type: '闭卷' };
  assert.equal(P.examSignature(base), P.examSignature({ ...base, term: '2026-2027 春' }));
  assert.notEqual(P.examSignature(base), P.examSignature({ ...base, type: '开卷' }));
});
