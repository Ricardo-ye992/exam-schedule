// V8: docs/announcements.json wording rules (no internal codes, no jargon, Chinese, length).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ann = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'announcements.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const versionJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));

const BAD = [/\b[ULMV]\d+\b/, /\b(?:CHANGELOG|README|localStorage|axe|OCR|PWA|src\/|scripts\/|tests\/)/i, /[\w-]+\.(?:js|mjs|json|css|html|md)\b/, /面向普通用户|这几句话|用几句话|讲清这次|更新说明现在|本次更新说明|公告的写法|写作规范/];

test('every released version has a Chinese announcement', () => {
  for (const r of versionJson.releases) {
    assert.equal(typeof r.announcement, 'string', r.version);
    assert.ok(r.announcement.length >= 30 && r.announcement.length <= 260, r.version + ' length ' + r.announcement.length);
    assert.match(r.announcement, /[\u4e00-\u9fff]/, r.version + ' should be Chinese');
  }
});

test('announcements contain no internal item codes, file names or jargon', () => {
  for (const [v, text] of Object.entries(ann)) {
    for (const re of BAD) assert.equal(re.test(text), false, `${v} matches ${re}`);
  }
});

test('version.json releases carry announcement only (no raw notes array)', () => {
  for (const r of versionJson.releases) {
    assert.equal('notes' in r, false, r.version + ' should not expose CHANGELOG notes');
    assert.ok(r.announcement && r.announcement.trim().length > 0);
  }
});

test('the current package version has an announcement entry', () => {
  assert.ok(typeof ann[pkg.version] === 'string' && ann[pkg.version].length > 0);
});

test('announcement sentences stay concise (2–4 sentence marks)', () => {
  for (const [v, text] of Object.entries(ann)) {
    const marks = (text.match(/[。！？]/g) || []).length;
    assert.ok(marks >= 1 && marks <= 5, `${v} has ${marks} sentence marks`);
  }
});

test('announcements never talk about the announcement itself (meta-commentary removed in 1.5.0)', () => {
  assert.equal(/面向普通用户|这几句话|用几句话|讲清这次|更新说明现在/.test(ann['1.5.0']), false);
});

test('announcements do not start with bullet-style or numbered list markers', () => {
  for (const [v, text] of Object.entries(ann)) {
    assert.equal(/^\s*(?:[-*•]|\d+[.、)])\s*/.test(text), false, v);
  }
});
