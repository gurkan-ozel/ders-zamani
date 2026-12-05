// Ders bazında günlük hedef: model, yedek uyumluluğu ve kutlama tetikleyicisi.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';
import * as C from '../js/celebrate.js';

const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const NOW = at(2026, 12, 5, 15, 0);

test('günlük ders hedefi ayarlanır, kaldırılır, yedekte korunur', () => {
  const s = M.defaultState(NOW);
  M.setCourseDailyGoal(s, 'psyc100', 45);
  assert.equal(s.courses[0].dailyGoalMin, 45);
  const back = M.parseBackupText(JSON.stringify(M.exportData(s)), NOW).state;
  assert.equal(back.courses[0].dailyGoalMin, 45);
  assert.equal(back.settings.streakMin, 30); // seri hedefi değişmedi
  M.setCourseDailyGoal(s, 'psyc100', 0);
  assert.equal(s.courses[0].dailyGoalMin, undefined);
  assert.throws(() => M.setCourseDailyGoal(s, 'psyc100', 24 * 60 + 1), /Geçersiz/);
  // geçersiz değer yüklemede atılır
  const bad = M.normalize({ courses: [{ id: 'a', name: 'A', dailyGoalMin: -5 }] }, NOW).state;
  assert.equal(bad.courses[0].dailyGoalMin, undefined);
});

test('günlük hedef tutunca bir kez "daily" kutlaması kazanılır', () => {
  const s = M.defaultState(NOW);
  M.setCourseDailyGoal(s, 'psyc100', 45);
  M.addManual(s, { courseId: 'psyc100', date: '2026-12-05', startTime: '10:00', hours: 0, minutes: 30 }, NOW);
  assert.equal(C.earned(s, NOW).filter((x) => x.type === 'daily').length, 0);
  M.addManual(s, { courseId: 'psyc100', date: '2026-12-05', startTime: '11:00', hours: 0, minutes: 20 }, NOW);
  const d = C.earned(s, NOW).filter((x) => x.type === 'daily');
  assert.equal(d.length, 1);
  assert.equal(d[0].key, 'daily:psyc100:2026-12-05');
  assert.deepEqual(C.pending(d, [d[0].key]), []);
  // seri (30 dk) önce gelir
  assert.deepEqual(C.pending(C.earned(s, NOW), []).map((x) => x.type), ['streak', 'daily']);
  assert.deepEqual(C.prune([d[0].key], NOW), [d[0].key]);
});
