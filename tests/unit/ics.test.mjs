// ICS export / import round-trip and escaping rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPure } from '../run-unit.mjs';

const P = loadPure();
const shape = (v) => JSON.parse(JSON.stringify(v));
const exam = (over = {}) => ({
  id: 'e1', course: '高等数学', datetime: '2027-01-05T19:00', endTime: '21:00',
  location: '示例楼 101', type: '闭卷', status: 'pending', locked: false, manual: false,
  term: '2026-2027 秋', notes: '', ...over
});

test('buildIcs wraps the calendar with CRLF and VTIMEZONE', () => {
  const ics = P.buildIcs([exam()]);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(ics.includes('BEGIN:VTIMEZONE\r\nTZID:Asia/Shanghai'));
  assert.ok(ics.includes('END:VTIMEZONE\r\n'));
});

test('buildIcs emits one VEVENT per exam with UID, DTSTART, SUMMARY, LOCATION', () => {
  const ics = P.buildIcs([exam(), exam({ id: 'e2', course: '线性代数', location: '示例楼 204' })]);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.ok(ics.includes('UID:e1@exam-schedule.local'));
  assert.ok(ics.includes('DTSTART;TZID=Asia/Shanghai:20270105T190000'));
  assert.ok(ics.includes('DTEND;TZID=Asia/Shanghai:20270105T210000'));
  assert.ok(ics.includes('SUMMARY:【闭卷】高等数学'));
  assert.ok(ics.includes('LOCATION:示例楼 101'));
});

test('buildIcs omits DTEND when endTime is empty', () => {
  const ics = P.buildIcs([exam({ endTime: '' })]);
  assert.ok(ics.includes('DTSTART;TZID=Asia/Shanghai:20270105T190000'));
  assert.equal(ics.includes('DTEND'), false);
});

test('buildIcs adds two VALARMs: 24h and 1h', () => {
  const ics = P.buildIcs([exam()]);
  assert.equal((ics.match(/BEGIN:VALARM/g) || []).length, 2);
  assert.ok(ics.includes('TRIGGER:-PT24H'));
  assert.ok(ics.includes('TRIGGER:-PT1H'));
  assert.ok(ics.includes('DESCRIPTION:明天考试\\：'.replace('\\：', '：')) || ics.includes('DESCRIPTION:明天考试：高等数学'));
});

test('buildIcs escapes commas, semicolons and newlines in text fields', () => {
  const ics = P.buildIcs([exam({ course: '数学,进阶;复习', notes: '第一行\n第二行' })]);
  assert.ok(ics.includes('SUMMARY:【闭卷】数学\\,进阶\\;复习'));
  // long lines are folded; unfold before looking for the escaped newline inside DESCRIPTION
  const unfolded = ics.replace(/\r\n /g, '');
  assert.ok(unfolded.includes('备注：第一行\\n第二行'));
});

test('buildIcs folds long lines at 75 octets with leading space', () => {
  const long = '非常非常长'.repeat(8) + '的课程名称';
  const ics = P.buildIcs([exam({ course: long })]);
  const lines = ics.split('\r\n');
  for (const l of lines) {
    // measure in UTF-8 octets; folded continuation lines carry one leading space
    assert.ok(new TextEncoder().encode(l).length <= 76, 'line too long: ' + l.slice(0, 20));
  }
  assert.ok(ics.includes('\r\n '));
});

test('buildIcs round-trips through parseIcsText', () => {
  const ics = P.buildIcs([exam({ notes: '可带计算器' })]);
  const parsed = P.parseIcsText(ics);
  assert.equal(parsed.items.length, 1);
  const it = parsed.items[0];
  assert.equal(it.course, '高等数学');
  assert.equal(it.datetime, '2027-01-05T19:00');
  assert.equal(it.endTime, '21:00');
  assert.equal(it.location, '示例楼 101');
  assert.equal(it.type, '闭卷');
  assert.equal(it.term, '2026-2027 秋');
  assert.equal(it.notes, '可带计算器');
});

test('parseIcsText reads UTC times (Z) and folds', () => {
  const ics = [
    'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:x', 'DTSTART:20270105T110000Z', 'DTEND:20270105T130000Z',
    'SUMMARY:跨时区课程', 'LOCATION:综合楼 A101', 'END:VEVENT', 'END:VCALENDAR'
  ].join('\r\n');
  const r = P.parseIcsText(ics);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].course, '跨时区课程');
  assert.match(r.items[0].datetime, /^2027-01-0[45]T\d{2}:00$/);
});

test('parseIcsText strips 【类型】 prefix and falls back to description type', () => {
  const ics = [
    'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'DTSTART:20270106T090000', 'DTEND:20270106T110000',
    'SUMMARY:【开卷】会计学原理', 'LOCATION:A101', 'END:VEVENT', 'END:VCALENDAR'
  ].join('\r\n');
  const r = P.parseIcsText(ics);
  assert.equal(r.items[0].course, '会计学原理');
  assert.equal(r.items[0].type, '开卷');

  const ics2 = [
    'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'DTSTART:20270106T090000', 'SUMMARY:财务管理',
    'LOCATION:A101', 'DESCRIPTION:考试类型：汇报\\n考试地点：A101', 'END:VEVENT', 'END:VCALENDAR'
  ].join('\r\n');
  const r2 = P.parseIcsText(ics2);
  assert.equal(r2.items[0].type, '汇报');
  assert.equal(r2.items[0].course, '财务管理');
});

test('parseIcsText ignores VALARM descriptions', () => {
  const ics = [
    'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'DTSTART:20270106T090000', 'SUMMARY:正常课程', 'LOCATION:A101',
    'BEGIN:VALARM', 'TRIGGER:-PT1H', 'DESCRIPTION:1 小时后考试：正常课程', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'
  ].join('\r\n');
  const r = P.parseIcsText(ics);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].course, '正常课程');
  assert.equal(r.items[0].notes, '');
});

test('parseIcsText marks events without a date as invalid', () => {
  const ics = [
    'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'SUMMARY:没有日期', 'LOCATION:A101', 'END:VEVENT', 'END:VCALENDAR'
  ].join('\r\n');
  const r = P.parseIcsText(ics);
  assert.equal(r.items.length, 0);
  assert.equal(r.invalid.length, 1);
});
