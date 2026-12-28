// Bulk import parsing: CSV / TSV / header synonyms / plain text / invalid rows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPure } from '../run-unit.mjs';

const P = loadPure();

test('parseBulkText returns empty for blank input', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(P.parseBulkText(''))), { items: [], invalid: [] });
  assert.deepEqual(JSON.parse(JSON.stringify(P.parseBulkText('   \n  '))), { items: [], invalid: [] });
});

test('parseBulkText reads a CSV with Chinese headers', () => {
  const csv = [
    '课程名称,考试日期,开始时间,结束时间,考试地点,考试类型,学期,备注',
    '示例课程甲,2027-01-05,19:00,21:00,示例楼 101,闭卷,2026-2027 秋,可带计算器'
  ].join('\n');
  const r = P.parseBulkText(csv);
  assert.equal(r.invalid.length, 0);
  assert.equal(r.items.length, 1);
  const e = r.items[0];
  assert.equal(e.course, '示例课程甲');
  assert.equal(e.datetime, '2027-01-05T19:00');
  assert.equal(e.endTime, '21:00');
  assert.equal(e.location, '示例楼 101');
  assert.equal(e.type, '闭卷');
  assert.equal(e.term, '2026-2027 秋');
  assert.equal(e.notes, '可带计算器');
});

test('parseBulkText accepts header synonyms and any column order', () => {
  const csv = [
    '科目,地点,日期,类型,备注,开始时间,结束时间',
    '线性代数,示例楼 204,2027-01-07,开卷,可带笔记,19:00,21:00'
  ].join('\n');
  const r = P.parseBulkText(csv);
  assert.equal(r.items.length, 1);
  const e = r.items[0];
  assert.equal(e.course, '线性代数');
  assert.equal(e.location, '示例楼 204');
  assert.equal(e.datetime, '2027-01-07T19:00');
  assert.equal(e.type, '开卷');
  assert.equal(e.notes, '可带笔记');
});

test('parseBulkText handles TSV (tab separated)', () => {
  const tsv = '管理信息系统\t2027-01-11 09:00-11:00\t示例楼 209\t开卷\t2026-2027 秋';
  const r = P.parseBulkText(tsv);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].course, '管理信息系统');
  assert.equal(r.items[0].datetime, '2027-01-11T09:00');
  assert.equal(r.items[0].endTime, '11:00');
});

test('parseBulkText handles Chinese comma and semicolon delimiters', () => {
  const a = P.parseBulkText('统计学，2027-01-08，14:00，16:00，示例楼 205，闭卷');
  assert.equal(a.items.length, 1);
  assert.equal(a.items[0].course, '统计学');
  const b = P.parseBulkText('市场营销;2027-01-09;09:00;11:00;示例楼 206;汇报');
  assert.equal(b.items.length, 1);
  assert.equal(b.items[0].type, '汇报');
});

test('parseBulkText accepts quoted fields containing commas', () => {
  const csv = '课程名称,考试日期,开始时间,结束时间,考试地点,考试类型\n"经济法, 进阶",2027-01-10,09:00,11:00,示例楼 207,闭卷';
  const r = P.parseBulkText(csv);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].course, '经济法, 进阶');
});

test('parseBulkText falls back to positional columns without a header', () => {
  const r = P.parseBulkText('毕业设计答辩,2027-06-20,09:00,11:00,报告厅,汇报,2026-2027 春');
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].course, '毕业设计答辩');
  assert.equal(r.items[0].datetime, '2027-06-20T09:00');
  assert.equal(r.items[0].location, '报告厅');
  assert.equal(r.items[0].type, '汇报');
});

test('parseBulkText parses plain text lines and reports invalid rows', () => {
  const text = [
    '课程名称：示例课程乙 考试时间：2027年1月7日 19:00-21:00 考试地点：示例楼 202 考试类型：闭卷',
    '缺少信息的行'
  ].join('\n');
  const r = P.parseBulkText(text);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].course, '示例课程乙');
  assert.equal(r.items[0].datetime, '2027-01-07T19:00');
  assert.equal(r.invalid.length, 1);
  assert.match(r.invalid[0].label, /第 2 行/);
});

test('parseBulkText routes ICS text (BEGIN:VCALENDAR) to the ICS parser', () => {
  const ics = [
    'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'DTSTART:20270105T190000', 'DTEND:20270105T210000',
    'SUMMARY:【闭卷】来自 ICS 的课程', 'LOCATION:A101', 'END:VEVENT', 'END:VCALENDAR'
  ].join('\r\n');
  const r = P.parseBulkText(ics);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].course, '来自 ICS 的课程');
  assert.equal(r.items[0].type, '闭卷');
});

test('parseBulkText rejects invalid calendar dates (2027-02-30)', () => {
  const r = P.parseBulkText('课程名称,考试日期,开始时间,考试地点\n坏日期课程,2027-02-30,09:00,A101');
  assert.equal(r.items.length, 0);
  assert.equal(r.invalid.length, 1);
});

test('parseBulkText rejects end-time earlier than start-time', () => {
  const r = P.parseBulkText('课程名称,考试日期,开始时间,结束时间,考试地点\n倒挂时间,2027-01-05,19:00,18:00,A101');
  assert.equal(r.items.length, 0);
  assert.equal(r.invalid.length, 1);
  assert.match(r.invalid[0].reason, /结束时间/);
});

test('parseBulkText handles CRLF and trailing blank lines', () => {
  const csv = '课程名称,考试日期,开始时间,考试地点\r\nCRLF课程,2027-01-05,09:00,A101\r\n\r\n';
  const r = P.parseBulkText(csv);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].course, 'CRLF课程');
});

test('parseBulkText treats a half-width colon and full-width digits sanely', () => {
  const r = P.parseBulkText('课程名称：概率论 考试日期：2027-01-06 考试地点：B202 考试时间：09:00-11:00');
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].course, '概率论');
  assert.equal(r.items[0].location, 'B202');
  assert.equal(r.items[0].datetime, '2027-01-06T09:00');
  assert.equal(r.items[0].endTime, '11:00');
});
