// 版本历史记录 entry rules (docs/announcements.json → version.json releases[].entries).
// Style: 「新增／改进／修正：功能／界面 - 描述」, grouped 新增 → 改进 → 修正, plain Chinese,
// no internal item codes / file names / jargon, no meta-commentary.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ann = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'announcements.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const versionJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));

const ENTRY = /^(新增|改进|修正)[：:]\s*(功能|界面)\s*[-–—]\s*\S/;
const ORDER = { 新增: 0, 改进: 1, 修正: 2 };
const BAD = [/\b[ULMV]\d+\b/, /\b(?:CHANGELOG|README|localStorage|axe|OCR|PWA|src\/|scripts\/|tests\/)/i, /[\w-]+\.(?:js|mjs|json|css|html|md)\b/, /面向普通用户|这几句话|用几句话|讲清这次|更新说明现在|本次更新说明|公告的写法|写作规范/];

test('every release in version.json has non-empty entries', () => {
  for (const r of versionJson.releases) {
    assert.ok(Array.isArray(r.entries) && r.entries.length > 0, r.version + ' has no entries');
    assert.equal('announcement' in r, false, r.version + ' must not use the old free-text field');
    assert.equal('notes' in r, false, r.version + ' must not expose CHANGELOG notes');
  }
});

test('every entry follows 「新增／改进／修正：功能／界面 - 描述」 and keeps plain Chinese', () => {
  for (const [v, list] of Object.entries(ann)) {
    assert.ok(Array.isArray(list) && list.length > 0, v);
    for (const e of list) {
      assert.match(e, ENTRY, `${v}: ${e}`);
      assert.match(e, /[\u4e00-\u9fff]/, `${v} should be Chinese: ${e}`);
      assert.ok(e.length <= 90, `${v} entry too long (${e.length}): ${e}`);
    }
  }
});

test('entries within a release are ordered 新增 → 改进 → 修正', () => {
  for (const [v, list] of Object.entries(ann)) {
    let prev = -1;
    for (const e of list) {
      const o = ORDER[e.slice(0, 2)];
      assert.ok(o >= prev, `${v} out of order at: ${e}`);
      prev = o;
    }
  }
});

test('entries are grouped by category THEN scope (功能 before 界面, no interleaving)', () => {
  const SCOPE = { 功能: 0, 界面: 1 };
  const rank = (e) => ORDER[e.slice(0, 2)] * 2 + SCOPE[e.slice(3, 5)];
  for (const [v, list] of Object.entries(ann)) {
    let prev = -1;
    for (const e of list) {
      const r = rank(e);
      assert.ok(r >= prev, `${v}: 「${e}」 breaks the 新增→改进→修正 / 功能→界面 grouping`);
      prev = r;
    }
  }
});

test('entries contain no internal item codes, file names or jargon', () => {
  for (const [v, list] of Object.entries(ann)) {
    for (const e of list) for (const re of BAD) assert.equal(re.test(e), false, `${v} matches ${re}: ${e}`);
  }
});

test('entries never talk about the announcement itself', () => {
  for (const [v, list] of Object.entries(ann)) {
    for (const e of list) assert.equal(/更新说明现在|面向普通用户|这几句话|用几句话/.test(e), false, `${v}: ${e}`);
  }
});

test('the current package version has an entry list', () => {
  assert.ok(Array.isArray(ann[pkg.version]) && ann[pkg.version].length > 0);
});

test('every release lists at least one change in a known group', () => {
  for (const [v, list] of Object.entries(ann)) {
    assert.ok(list.some((e) => /^(新增|改进|修正)：/.test(e)), `${v} should have at least one entry`);
  }
});

test('entries do not end with a period and use the single-space 「 - 」 separator', () => {
  for (const [v, list] of Object.entries(ann)) {
    for (const e of list) {
      assert.equal(/[。.]$/.test(e), false, `${v} entry should not end with a period: ${e}`);
      assert.match(e, /^(新增|改进|修正)：/);
      assert.match(e, / - /);
    }
  }
});
