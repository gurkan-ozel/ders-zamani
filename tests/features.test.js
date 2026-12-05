// 1.2 özellikleri: hedef, değerlendirme, düzenleme, sınav, dönemler, seri, trend, CSV, senkron.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';
import * as T from '../js/time.js';
import * as I from '../js/insights.js';
import { merge3 } from '../js/merge.js';

const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const day = (y, mo, d) => at(y, mo, d, 3); // çalışma günü 03:00'te başlar
const NOW = at(2026, 11, 10, 15, 0); // Salı
const add = (s, date, h, m = 0, startTime = '10:00', extra = {}) =>
  M.addManual(s, { courseId: 'psyc100', date, startTime, hours: h, minutes: m, ...extra }, NOW);

test('eski (1.1) veri yeni alanlar olmadan aynen yüklenir', () => {
  const old = { app: 'ders-zamani', version: 2, courses: [{ id: 'psyc100', name: 'PSYC 100', color: '#66836a' }],
    sessions: [{ id: 'x', courseId: 'psyc100', source: 'timer', segments: [{ start: NOW - 3600e3, end: NOW }] }],
    active: null, semester: { start: '2026-09-01', end: '2027-01-31' } };
  const { state, warnings } = M.normalize(old, NOW);
  assert.deepEqual(warnings, []);
  assert.equal(state.sessions.length, 1);
  assert.deepEqual(state.exams, []);
  assert.deepEqual(state.semesters, []);
  assert.equal(state.settings.streakMin, 30);
  assert.equal(M.exportData(state).version, 2);
});

test('değerlendirme isteğe bağlı; geçersiz değerler atılır; yedekte korunur', () => {
  const s = M.defaultState(NOW);
  const a = add(s, '2026-11-10', 1);
  assert.equal(a.note, undefined); assert.equal(a.mood, undefined); assert.equal(a.ratings, undefined);
  M.setReflection(s, a.id, { note: '  Ch. 4  ', mood: 5, ratings: { overall: 7, boredom: 11, productivity: 9 } });
  assert.equal(a.note, 'Ch. 4');
  assert.equal(a.mood, 5);
  assert.deepEqual(a.ratings, { overall: 7, productivity: 9 });
  const back = M.parseBackupText(JSON.stringify(M.exportData(s)), NOW).state.sessions[0];
  assert.deepEqual({ n: back.note, m: back.mood, r: back.ratings }, { n: 'Ch. 4', m: 5, r: { overall: 7, productivity: 9 } });
  M.setReflection(s, a.id, { note: '', mood: null, ratings: {} });
  assert.equal(a.note, undefined); assert.equal(a.mood, undefined); assert.equal(a.ratings, undefined);
});

test('kaydı düzenle: ders, süre, tarih; gelecek reddedilir', () => {
  const s = M.defaultState(NOW);
  const c2 = M.addCourse(s, 'MATH 103');
  M.startTimer(s, 'psyc100', NOW - 3 * 3600e3);
  M.pauseTimer(s, NOW - 2 * 3600e3); M.resumeTimer(s, NOW - 3600e3);
  const t = M.finishTimer(s, NOW);
  assert.equal(t.segments.length, 2);
  M.updateSession(s, t.id, { courseId: c2.id }, NOW);
  assert.equal(t.courseId, c2.id); assert.equal(t.segments.length, 2); // zaman değişmeden parçalar korunur
  M.updateSession(s, t.id, { timing: { date: '2026-11-09', startTime: '20:00', hours: 1, minutes: 30 } }, NOW);
  assert.deepEqual(t.segments, [{ start: at(2026, 11, 9, 20), end: at(2026, 11, 9, 21, 30) }]);
  assert.throws(() => M.updateSession(s, t.id, { timing: { date: '2026-11-11', startTime: '10:00', hours: 1, minutes: 0 } }, NOW), /Gelecek/);
  assert.throws(() => M.updateSession(s, t.id, { timing: { date: '2026-11-10', startTime: '18:00', hours: 1, minutes: 0 } }, NOW), /Gelecek/);
});

test('haftalık hedef ve ders silinince sınavları da silinir', () => {
  const s = M.defaultState(NOW);
  const c = M.addCourse(s, 'ECON 201');
  M.setCourseGoal(s, c.id, 300);
  assert.equal(c.goalMin, 300);
  M.setCourseGoal(s, c.id, 0);
  assert.equal(c.goalMin, undefined);
  M.addExam(s, { courseId: c.id, title: 'Final', date: '2026-11-19' });
  assert.deepEqual(I.upcomingExams(s.exams, NOW).map((x) => x.days), [9]);
  M.deleteCourse(s, c.id);
  assert.equal(s.exams.length, 0);
});

test('dönem arşivleme: aynı tarihler iki kez eklenmez, ad otomatik', () => {
  const s = M.defaultState(NOW);
  const prev = { ...s.semester };
  M.setSemester(s, '2027-02-01', '2027-06-30');
  const a = M.archiveSemester(s, prev);
  assert.equal(a.name, '2026 Güz');
  assert.equal(M.archiveSemester(s, prev), null);
  assert.throws(() => M.addPastSemester(s, { start: prev.start, end: prev.end }), /zaten/);
  assert.equal(M.semesterName('2027-02-01'), '2027 Bahar');
});

test('seri: haftada 1 dinlenme günü bozmaz, ikincisi bozar; bugün eksikse bozulmaz', () => {
  const s = M.defaultState(NOW);
  // 2–8 Kasım haftası: pzt, sal, (çar boş), per, cum, cmt, paz; 9 Kasım pzt; 10 Kasım (bugün) yok
  for (const d of ['2026-11-02', '2026-11-03', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08', '2026-11-09']) add(s, d, 1);
  let st = I.streak(s.sessions, NOW, 30);
  assert.equal(st.current, 7); assert.equal(st.todayDone, false);
  add(s, '2026-11-10', 0, 20, '09:00'); // 20 dk < 30
  assert.equal(I.streak(s.sessions, NOW, 30).current, 7);
  add(s, '2026-11-10', 0, 15, '11:00');
  st = I.streak(s.sessions, NOW, 30);
  assert.equal(st.current, 8); assert.equal(st.todayDone, true);
  // aynı haftada ikinci boşluk seriyi sıfırlar
  const s2 = M.defaultState(NOW);
  for (const d of ['2026-11-02', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08']) add(s2, d, 1); // 3 ve 4 boş
  assert.equal(I.streak(s2.sessions, at(2026, 11, 8, 20), 30).current, 4);
});

test('günlük toplamlar 03:00 gün sınırında bölünür; trend 12 hafta döner', () => {
  const s = M.defaultState(NOW);
  add(s, '2026-11-08', 2, 0, '23:00'); // 23:00–01:00: tamamı pazar
  add(s, '2026-11-08', 2, 0, '02:00'); // pazar gecesi 02:00–04:00: 1 sa pazar, 1 sa pazartesi
  const days = I.dailyTotals(s.sessions, at(2026, 11, 1), at(2026, 11, 11));
  assert.equal(days.get(day(2026, 11, 8)), 3 * 3600e3);
  assert.equal(days.get(day(2026, 11, 9)), 3600e3);
  const tr = I.weeklyTrend(s.sessions, NOW, 12);
  assert.equal(tr.length, 12);
  assert.equal(tr[11].start, T.startOfWeek(NOW));
  assert.equal(tr[11].total, 3600e3); // pazartesi kısmı
  assert.equal(tr[10].total, 3 * 3600e3); // pazar kısmı
});

test('değerlendirme ortalamaları ve CSV (formül koruması, noktalı virgül)', () => {
  const s = M.defaultState(NOW);
  add(s, '2026-11-10', 1, 0, '10:00', { reflection: { mood: 4, ratings: { overall: 6, productivity: 8 }, note: '=1+1; "test"' } });
  add(s, '2026-11-10', 1, 0, '12:00', { reflection: { ratings: { overall: 8 } } });
  const st = I.reflectionStats(s.sessions, T.rangeFor('today', NOW));
  assert.equal(st.rated, 2); assert.equal(st.avg.overall, 7); assert.equal(st.avg.boredom, null);
  assert.deepEqual(st.moods, [0, 0, 0, 1, 0]);
  const csv = I.toCSV(s);
  assert.ok(csv.startsWith('﻿Tarih;'));
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[1], `2026-11-10;10:00;11:00;PSYC 100;60;manuel;6;;8;4;🙂;"'=1+1; ""test"""`);
});

test('senkron: iki cihazda eklenen sınavlar ve notlar birleşir', () => {
  const base = M.defaultState(NOW);
  const a0 = add(base, '2026-11-09', 1);
  const local = M.normalize(M.exportData(base), NOW).state;
  const remote = M.normalize(M.exportData(base), NOW).state;
  M.addExam(local, { courseId: 'psyc100', title: 'Midterm', date: '2026-11-20' });
  M.setReflection(remote, a0.id, { note: 'iPhone notu', mood: 3 });
  M.addExam(remote, { courseId: 'psyc100', title: 'Quiz', date: '2026-11-12' });
  M.setStreakMin(local, 45);
  const m = merge3(base, local, remote, NOW);
  assert.deepEqual(m.exams.map((x) => x.title), ['Quiz', 'Midterm']);
  assert.equal(m.sessions[0].note, 'iPhone notu');
  assert.equal(m.settings.streakMin, 45);
});
