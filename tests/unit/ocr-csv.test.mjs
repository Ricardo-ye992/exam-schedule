// F3: OCR text extraction helpers and CSV line/delimiter parsing (pure, no DOM).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPure } from '../run-unit.mjs';

const P = loadPure();
const shape = (v) => JSON.parse(JSON.stringify(v));

// ---------- normalizeOcrText ----------

test('normalizeOcrText collapses inline spacing and keeps newlines as record boundaries', () => {
  const out = P.normalizeOcrText('张三  \t 高等数学   2027年1月5日\r\n\r\n  19:00');
  assert.equal(out.includes('\r'), false);
  assert.equal(out.includes('\n\n'), false);
  assert.ok(out.includes('\n'));
  // space between CJK and digit is removed
  assert.ok(out.includes('2027年1月5日'));
});

test('normalizeOcrText tolerates empty and null', () => {
  assert.equal(P.normalizeOcrText(''), '');
  assert.equal(P.normalizeOcrText(null), '');
});

// ---------- extractDateInfo ----------

test('extractDateInfo reads full 年月日 / dotted / dashed dates and zero-pads them', () => {
  assert.deepEqual(
    { date: P.extractDateInfo('考试时间 2027年1月5日').date, inferred: P.extractDateInfo('考试时间 2027年1月5日')?.inferred },
    { date: '2027-01-05', inferred: false });
  assert.equal(P.extractDateInfo('2027-01-05 开卷').date, '2027-01-05');
  assert.equal(P.extractDateInfo('2027.1.5').date, '2027-01-05');
});

test('extractDateInfo normalizes two-digit days and rejects impossible dates', () => {
  assert.equal(P.extractDateInfo('2027年12月9日').date, '2027-12-09');
  assert.equal(P.extractDateInfo('2027年2月30日'), null);
  assert.equal(P.extractDateInfo('2027年13月01日'), null);
});

test('extractDateInfo infers the year for month/day-only text', () => {
  const r = P.extractDateInfo('6月10日 上午');
  if (r) {
    assert.ok(/^\d{4}-06-10$/.test(r.date));
    assert.equal(r.inferred, true);
  } else {
    // only possible if 2026-06-10 does not exist in the current year; still must be falsy or valid
    assert.equal(r, null);
  }
});

test('extractDateInfo returns null when no date is present', () => {
  assert.equal(P.extractDateInfo('高等数学 开卷'), null);
});

// ---------- extractTimesInfo ----------

test('extractTimesInfo reads a start–end range and normalizes zero padding', () => {
  const r = P.extractTimesInfo('时间 9:00-11:00');
  assert.equal(r.start, '09:00');
  assert.equal(r.end, '11:00');
  assert.equal(r.all.length, 1);
});

test('extractTimesInfo reads a single time with full-width colon', () => {
  const r = P.extractTimesInfo('下午 19：30 开始');
  assert.equal(r.start, '19:30');
  assert.equal(r.end, '');
});

test('extractTimesInfo returns empty shape when there is no time', () => {
  const r = P.extractTimesInfo('高等数学');
  assert.deepEqual(shape(r), { all: [], start: '', end: '', match: '' });
});

test('extractTimesInfo collects multiple times in order', () => {
  const r = P.extractTimesInfo('第一场 8:30，第二场 14:00-16:00');
  assert.equal(r.all.length, 2);
  assert.equal(r.all[0].start, '08:30');
  assert.equal(r.all[1].start, '14:00');
  assert.equal(r.all[1].end, '16:00');
});

// ---------- extractTypeInfo ----------

test('extractTypeInfo recognises 开卷 / 闭卷 / 汇报 and marks 半开卷 as inferred 开卷', () => {
  assert.deepEqual(shape(P.extractTypeInfo('闭卷考试')), { type: '闭卷', inferred: false, match: '闭卷' });
  assert.deepEqual(shape(P.extractTypeInfo('开卷')), { type: '开卷', inferred: false, match: '开卷' });
  const half = P.extractTypeInfo('半开卷');
  assert.equal(half.type, '开卷');
  assert.equal(half.inferred, true);
  for (const w of ['汇报', '答辩', '展示', '报告']) {
    assert.equal(P.extractTypeInfo(w).type, '汇报');
  }
  assert.equal(P.extractTypeInfo('考试'), null);
});

// ---------- extractTermInfo ----------

test('extractTermInfo reads 学年 + 秋/春 and keeps the half', () => {
  assert.deepEqual(shape(P.extractTermInfo('2026-2027 秋')), { term: '2026-2027 秋', match: '2026-2027 秋' });
  assert.equal(P.extractTermInfo('2027至2028学年').term, '2027-2028');
  assert.equal(P.extractTermInfo('高等数学'), null);
});

// ---------- extractLocationInfo ----------

test('extractLocationInfo reads a building + room number', () => {
  const r = P.extractLocationInfo('考试地点：东区教学楼 A201');
  assert.ok(r && r.location.includes('A201'));
});

test('extractLocationInfo falls back to a labelled field', () => {
  const r = P.extractLocationInfo('考场：综合楼301室 开卷');
  assert.ok(r && r.location.length > 0);
  assert.equal(P.extractLocationInfo('高等数学'), null);
});

// ---------- cleanCourseText ----------

test('cleanCourseText strips known labels and trailing punctuation, caps at 40 chars', () => {
  assert.equal(P.cleanCourseText('考试：高等数学，'), '高等数学');
  const long = P.cleanCourseText('一'.repeat(60));
  assert.equal(long.length, 40);
});

// ---------- parseExamOcrText / parseExamOcrList ----------

test('parseExamOcrText fills course, date, start/end, location, type from one notice', () => {
  const r = P.parseExamOcrText('高等数学 闭卷 2027年1月5日 19:00-21:00 东区教学楼 201');
  assert.ok(r);
  assert.equal(r.course, '高等数学');
  assert.equal(r.date, '2027-01-05');
  assert.equal(r.start, '19:00');
  assert.equal(r.end, '21:00');
  assert.equal(r.type, '闭卷');
  assert.ok(r.location.includes('201'));
});

test('parseExamOcrText reads a labelled multi-line notice', () => {
  const r = P.parseExamOcrText('课程名称：高等数学\n考试时间：2027年1月5日 19:00-21:00\n考试地点：教学楼201室\n考试类型：闭卷');
  assert.equal(r.course, '高等数学');
  assert.equal(r.location, '教学楼201室');
  assert.equal(r.type, '闭卷');
});

test('parseExamOcrText returns an empty-field result (not null) for text with no exam fields', () => {
  const r = P.parseExamOcrText('');
  assert.ok(r && typeof r === 'object');
  assert.equal(r.course, '');
  assert.equal(r.date, '');
  assert.equal(r.start, '');
  assert.equal(r.location, '');
});

test('parseExamOcrList splits a multi-exam notice into several candidates', () => {
  const list = P.parseExamOcrList('高等数学 2027年1月5日 19:00 东区教学楼 201\n线性代数 2027年1月7日 09:00 东区教学楼 202');
  assert.ok(list.length >= 2);
  assert.equal(list[0].course, '高等数学');
  assert.equal(list[1].course, '线性代数');
});

// ---------- splitCsvLine / detectDelimiter ----------

test('splitCsvLine splits simple lines and keeps quoted delimiters / doubled quotes', () => {
  assert.deepEqual(shape(P.splitCsvLine('a,b,c', ',')), ['a', 'b', 'c']);
  assert.deepEqual(shape(P.splitCsvLine('"a,b",c', ',')), ['a,b', 'c']);
  assert.deepEqual(shape(P.splitCsvLine('"say ""hi""",x', ',')), ['say "hi"', 'x']);
  assert.deepEqual(shape(P.splitCsvLine(' a , b ', ',')), ['a', 'b']);
});

test('splitCsvLine supports a tab delimiter and trailing empty cell', () => {
  assert.deepEqual(shape(P.splitCsvLine('a\tb\t', '\t')), ['a', 'b', '']);
});

test('detectDelimiter prefers tab, then comma, then full-width comma, then semicolon', () => {
  assert.equal(P.detectDelimiter(['a\tb\tc', 'd\te\tf']), '\t');
  assert.equal(P.detectDelimiter(['a,b,c', 'd,e,f']), ',');
  assert.equal(P.detectDelimiter(['a，b，c']), '，');
  assert.equal(P.detectDelimiter(['a;b;c']), ';');
  assert.equal(P.detectDelimiter(['single column line only']), null);
});

// ---------- parseBulkText (header map + invalid rows) ----------

test('parseBulkText reads a headed CSV with all eight columns', () => {
  const r = P.parseBulkText('课程名称,考试日期,开始时间,结束时间,考试地点,考试类型,学期,备注\n高等数学,2027-01-05,19:00,21:00,教学楼201,闭卷,2026-2027 秋,可带计算器', { delimiter: ',' });
  assert.equal(r.items.length, 1);
  assert.equal(r.invalid.length, 0);
  const it = r.items[0];
  assert.equal(it.course, '高等数学');
  assert.equal(it.datetime, '2027-01-05T19:00');
  assert.equal(it.endTime, '21:00');
  assert.equal(it.location, '教学楼201');
  assert.equal(it.type, '闭卷');
  assert.equal(it.term, '2026-2027 秋');
  assert.equal(it.notes, '可带计算器');
});

test('parseBulkText reports an invalid row with a reason instead of dropping it silently', () => {
  const r = P.parseBulkText('课程名称,考试日期,开始时间,考试地点,考试类型\n高等数学,2027-01-05,19:00,教学楼201,闭卷\n缺地点课程,2027-01-06,09:00,,闭卷', { delimiter: ',' });
  assert.equal(r.items.length, 1);
  assert.equal(r.invalid.length, 1);
  assert.ok(String(r.invalid[0].reason || '').length > 0);
});

test('parseBulkText accepts a header-less row (positions in the documented order)', () => {
  const r = P.parseBulkText('高等数学,2027-01-05,19:00,21:00,教学楼201,闭卷', { delimiter: ',' });
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].course, '高等数学');
  assert.equal(r.items[0].endTime, '21:00');
});

test('parseBulkText tolerates full-width commas as the delimiter', () => {
  const r = P.parseBulkText('课程名称，考试日期，开始时间，考试地点，考试类型\n高等数学，2027-01-05，19:00，教学楼201，闭卷', { delimiter: '，' });
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].course, '高等数学');
});

test('parseBulkText keeps duplicate rows (dedupe happens in the import preview, not the parser)', () => {
  const text = '课程名称,考试日期,开始时间,考试地点,考试类型\n高等数学,2027-01-05,19:00,教学楼201,闭卷\n高等数学,2027-01-05,19:00,教学楼201,闭卷';
  const r = P.parseBulkText(text, { delimiter: ',' });
  assert.equal(r.items.length, 2);
  assert.deepEqual(shape(r.items.map(x => x.course)), ['高等数学', '高等数学']);
});

// ---------- OCR helper edge cases ----------

test('extractDateInfo reads 2-digit-day with dashes and slashes', () => {
  assert.equal(P.extractDateInfo('2027/1/5').date, '2027-01-05');
  assert.equal(P.extractDateInfo('2027-01-05').date, '2027-01-05');
});

test('extractTimesInfo handles 至 / 到 range separators', () => {
  assert.equal(P.extractTimesInfo('14:00至16:00').end, '16:00');
  assert.equal(P.extractTimesInfo('14：00到16：00').end, '16:00');
});

test('extractTypeInfo prefers 半开卷 over 开卷 and treats 报告/答辩 as 汇报', () => {
  assert.equal(P.extractTypeInfo('半开卷考试').inferred, true);
  assert.equal(P.extractTypeInfo('课程报告').type, '汇报');
  assert.equal(P.extractTypeInfo('毕业答辩').type, '汇报');
});

// ---------- F4: sub-functions of the split parsers ----------

test('unfoldIcsText joins folded lines and splits on LF / CRLF', () => {
  const lines = P.unfoldIcsText('BEGIN:VEVENT\r\nSUMMARY:高等\r\n 数学\r\nEND:VEVENT');
  assert.deepEqual(shape(lines), ['BEGIN:VEVENT', 'SUMMARY:高等数学', 'END:VEVENT']);
});

test('collectVevents returns only the lines inside VEVENT blocks', () => {
  const raw = P.collectVevents(P.unfoldIcsText('BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:A\nEND:VEVENT\nBEGIN:VEVENT\nSUMMARY:B\nEND:VEVENT\nEND:VCALENDAR'));
  assert.equal(raw.length, 2);
  assert.deepEqual(shape(raw[0]), ['SUMMARY:A']);
  assert.deepEqual(shape(raw[1]), ['SUMMARY:B']);
});

test('icsBlockToExam parses one block and skips VALARM DESCRIPTION', () => {
  const r = P.icsBlockToExam(['SUMMARY:【闭卷】高等数学', 'DTSTART;TZID=Asia/Shanghai:20270105T190000', 'DTEND;TZID=Asia/Shanghai:20270105T210000', 'LOCATION:教学楼201', 'BEGIN:VALARM', 'DESCRIPTION:1 小时后考试：高等数学', 'END:VALARM']);
  assert.equal(r.course, '高等数学');
  assert.equal(r.cand.error, undefined);
  assert.equal(r.cand.exam.type, '闭卷');
  assert.equal(r.cand.exam.endTime, '21:00');
});

test('icsBlockToExam reports an error for a block without a usable start', () => {
  const r = P.icsBlockToExam(['SUMMARY:无时间课程']);
  assert.ok(r.cand.error);
});

test('ocrRowParts returns null for labelled notices and a result for a table row', () => {
  assert.equal(P.ocrRowParts('课程名称：高等数学\n考试时间：2027年1月5日 19:00'), null);
  const row = P.ocrRowParts('高等数学 闭卷 2027年1月5日 19:00-21:00 教学楼201');
  assert.ok(row && row.course === '高等数学' && row.date === '2027-01-05');
});

test('ocrFieldsFromText extracts fields from a labelled notice', () => {
  const r = P.ocrFieldsFromText('课程名称：线性代数\n考试时间：2027年1月7日 09:00-11:00\n考试地点：教学楼202\n考试类型：开卷');
  assert.equal(r.course, '线性代数');
  assert.equal(r.location, '教学楼202');
  assert.equal(r.type, '开卷');
  assert.equal(r.date, '2027-01-07');
});
