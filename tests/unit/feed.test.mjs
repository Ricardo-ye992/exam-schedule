// L3: calendar subscription feed rules (default OFF, deterministic output, RFC 5545 basics).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tplPath = path.join(ROOT, 'feed', 'exams.json');
const icsPath = path.join(ROOT, 'feed', 'timetable.ics');

test('the shipped template is OFF by default (no exam data published)', () => {
  const tpl = JSON.parse(fs.readFileSync(tplPath, 'utf8'));
  assert.equal(tpl.enabled, false);
  assert.equal(Array.isArray(tpl.exams), true);
});

test('the shipped timetable.ics contains no VEVENT while disabled', () => {
  const ics = fs.readFileSync(icsPath, 'utf8');
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 0);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
});

test('the feed file is in sync with the generator (--check passes)', () => {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'make-feed.mjs'), '--check'], { stdio: 'pipe' });
});

test('the generated calendar declares the Shanghai timezone', () => {
  const ics = fs.readFileSync(icsPath, 'utf8');
  assert.ok(ics.includes('TZID:Asia/Shanghai'));
  assert.ok(ics.includes('BEGIN:VTIMEZONE'));
  assert.ok(ics.includes('PRODID:-//Exam Schedule//CN'));
});

test('the generator is deterministic (two runs produce identical bytes)', () => {
  const before = fs.readFileSync(icsPath, 'utf8');
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'make-feed.mjs')], { stdio: 'pipe' });
  const after = fs.readFileSync(icsPath, 'utf8');
  assert.equal(after, before);
});

test('every line is CRLF-terminated and folded at <= 75 octets', () => {
  const ics = fs.readFileSync(icsPath, 'utf8');
  const lines = ics.split('\r\n').filter(Boolean);
  for (const l of lines) assert.ok(Buffer.byteLength(l, 'utf8') <= 75, 'line too long: ' + l.slice(0, 30));
});

test('the template keeps the public-data warning field', () => {
  const tpl = JSON.parse(fs.readFileSync(tplPath, 'utf8'));
  assert.ok(typeof tpl._说明 === 'string' && tpl._说明.includes('公开'));
});
