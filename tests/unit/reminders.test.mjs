// Reminder tiers: default 24h/1h always on, optional 3d/30m can be switched on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPure } from '../run-unit.mjs';

const P = loadPure();
const keys = (arr) => JSON.parse(JSON.stringify(arr));
const examAt = (iso, over = {}) => ({ id: 'r1', course: '高数', datetime: iso, endTime: '', location: 'A101', type: '闭卷', status: 'pending', locked: false, ...over });

test('default tiers are 24h + 1h only', () => {
  P.setRemindTiersForTest({});
  assert.deepEqual(keys(P.activeRemindTiers().map((t) => t.key)), ['24h', '1h']);
});

test('reminderLevel returns "" far from the exam', () => {
  P.setRemindTiersForTest({});
  const start = P.parseLocal('2027-01-05T19:00').getTime();
  assert.equal(P.reminderLevel(examAt('2027-01-05T19:00'), start - 5 * 86400000), '');
});

test('reminderLevel returns 24h inside the 24h window and 1h inside the last hour', () => {
  P.setRemindTiersForTest({});
  const start = P.parseLocal('2027-01-05T19:00').getTime();
  assert.equal(P.reminderLevel(examAt('2027-01-05T19:00'), start - 12 * 3600000), '24h');
  assert.equal(P.reminderLevel(examAt('2027-01-05T19:00'), start - 30 * 60000), '1h');
});

test('locked / completed exams never get a reminder level', () => {
  P.setRemindTiersForTest({});
  const start = P.parseLocal('2027-01-05T19:00').getTime();
  assert.equal(P.reminderLevel(examAt('2027-01-05T19:00', { locked: true }), start - 30 * 60000), '');
  assert.equal(P.reminderLevel(examAt('2027-01-05T19:00', { status: 'completed' }), start - 30 * 60000), '');
});

test('enabling the 3d tier fires at 3 days out and the 30m tier inside the last half hour', () => {
  P.setRemindTiersForTest({ '3d': true, '30m': true });
  const start = P.parseLocal('2027-01-05T19:00').getTime();
  assert.equal(P.reminderLevel(examAt('2027-01-05T19:00'), start - 3 * 86400000 + 1000), '3d');
  assert.equal(P.reminderLevel(examAt('2027-01-05T19:00'), start - 10 * 60000), '30m');
  // inside the last hour the 30m tier is the tightest active one
  assert.equal(P.reminderLevel(examAt('2027-01-05T19:00'), start - 45 * 60000), '1h');
});

test('buildIcs uses the active tiers for VALARMs; default = 2 alarms', () => {
  P.setRemindTiersForTest({});
  const ics = P.buildIcs([{ id: 'e1', course: '课', datetime: '2027-01-05T09:00', endTime: '', location: 'A', type: '闭卷', term: '', notes: '' }]);
  assert.equal((ics.match(/BEGIN:VALARM/g) || []).length, 2);
  assert.ok(ics.includes('TRIGGER:-PT24H'));
  assert.ok(ics.includes('TRIGGER:-PT1H'));
});

test('buildIcs adds -P3D and -PT30M alarms when those tiers are on', () => {
  P.setRemindTiersForTest({ '3d': true, '30m': true });
  const ics = P.buildIcs([{ id: 'e1', course: '课', datetime: '2027-01-05T09:00', endTime: '', location: 'A', type: '闭卷', term: '', notes: '' }]);
  assert.equal((ics.match(/BEGIN:VALARM/g) || []).length, 4);
  assert.ok(ics.includes('TRIGGER:-P3D'));
  assert.ok(ics.includes('TRIGGER:-PT30M'));
  const unfolded = ics.replace(/\r\n /g, '');
  assert.ok(unfolded.includes('DESCRIPTION:3 天后考试：课'));
  assert.ok(unfolded.includes('DESCRIPTION:30 分钟后考试：课'));
});

test('REMIND_TIERS lists the four tiers in descending lead time', () => {
  assert.deepEqual(keys(P.REMIND_TIERS.map((t) => t.key)), ['3d', '24h', '1h', '30m']);
  assert.equal(P.REMIND_TIERS.every((t) => typeof t.ms === 'number' && t.icsTrigger && t.icsDesc && t.label), true);
});

test('defaultOn tiers are exactly 24h and 1h', () => {
  assert.deepEqual(keys(P.REMIND_TIERS.filter((t) => t.defaultOn).map((t) => t.key)), ['24h', '1h']);
});

test('setRemindTiersForTest keeps 24h/1h on even if disabled', () => {
  P.setRemindTiersForTest({ '24h': false, '1h': false });
  assert.deepEqual(keys(P.activeRemindTiers().map((t) => t.key)), ['24h', '1h']);
});

test('activeRemindTiers order is stable (3d, 24h, 1h, 30m)', () => {
  P.setRemindTiersForTest({ '3d': true, '30m': true });
  assert.deepEqual(keys(P.activeRemindTiers().map((t) => t.key)), ['3d', '24h', '1h', '30m']);
});
