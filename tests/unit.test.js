// Birim testleri: node --test tests/  (TZ=Europe/Istanbul önerilir)
// Eski yedek testi için: BACKUP=/yol/ders-zamani-yedek.json
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as M from '../js/model.js';
import * as T from '../js/time.js';

const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const day = (y, mo, d) => at(y, mo, d, 3); // çalışma günü 03:00'te başlar
const NOW = at(2026, 11, 10, 15, 0); // 10 Kasım 2026 Salı 15:00
const sum = (map) => [...map.values()].reduce((a, b) => a + b, 0);
const total = (state, kind, now = NOW) => sum(T.totalsByCourse(state.sessions, T.rangeFor(kind, now, state.semester)));

test('2 saatlik manuel PSYC 100 kaydı hafta/ay/dönem toplamlarına yansır', () => {
  const s = M.defaultState(NOW);
  const rec = M.addManual(s, { courseId: 'psyc100', date: '2026-11-10', hours: 2, minutes: 0 }, NOW);
  assert.equal(rec.source, 'manual');
  assert.equal(T.segmentsTotal(rec.segments), 2 * T.HOUR);
  for (const k of ['today', 'week', 'month', 'semester']) assert.equal(total(s, k), 2 * T.HOUR, k);
  assert.equal(T.totalsByCourse(s.sessions, T.rangeFor('week', NOW)).get('psyc100'), 2 * T.HOUR);
});

test('manuel kayıt: 2 saat 15 dakika, geçmiş tarih, tamamı o güne yazılır', () => {
  const s = M.defaultState(NOW);
  M.addManual(s, { courseId: 'psyc100', date: '2026-11-03', hours: 2, minutes: 15 }, NOW);
  const d3 = { start: day(2026, 11, 3), end: day(2026, 11, 4) };
  assert.equal(T.segmentsInRange(s.sessions[0].segments, d3), 135 * T.MINUTE);
  assert.equal(total(s, 'week'), 0); // geçen hafta
  assert.equal(total(s, 'month'), 135 * T.MINUTE);
  // 23 sa 59 dk bile günün içinde kalır
  M.addManual(s, { courseId: 'psyc100', date: '2026-11-01', hours: 23, minutes: 59 }, NOW);
  const d1 = { start: day(2026, 11, 1), end: day(2026, 11, 2) };
  assert.equal(T.segmentsInRange(s.sessions[0].segments, d1), (23 * 60 + 59) * T.MINUTE);
});

test('manuel kayıt kuralları: 0 dk, 24 sa, gelecek tarih reddedilir', () => {
  const s = M.defaultState(NOW);
  const base = { courseId: 'psyc100', date: '2026-11-10' };
  assert.throws(() => M.addManual(s, { ...base, hours: 0, minutes: 0 }, NOW), /0 dakika/);
  assert.throws(() => M.addManual(s, { ...base, hours: 24, minutes: 0 }, NOW), /23 saat 59/);
  assert.throws(() => M.addManual(s, { ...base, date: '2026-11-11', hours: 1, minutes: 0 }, NOW), /Gelecek/);
  assert.throws(() => M.addManual(s, { ...base, hours: 1, minutes: 60 }, NOW));
  assert.equal(s.sessions.length, 0);
});

test('manuel kayıt aktif kronometreyi bozmaz', () => {
  const s = M.defaultState(NOW);
  M.startTimer(s, 'psyc100', NOW);
  const before = JSON.stringify(s.active);
  M.addManual(s, { courseId: 'psyc100', date: '2026-11-10', hours: 1, minutes: 0 }, NOW + 5000);
  assert.equal(JSON.stringify(s.active), before);
  assert.equal(T.activeElapsed(s.active, NOW + 60_000), 60_000);
});

test('duraklatılan süre sayılmaz', () => {
  const s = M.defaultState(NOW);
  M.startTimer(s, 'psyc100', NOW);
  M.pauseTimer(s, NOW + 10 * T.MINUTE);
  assert.equal(T.activeElapsed(s.active, NOW + 50 * T.MINUTE), 10 * T.MINUTE); // duraklatılmışken artmaz
  M.resumeTimer(s, NOW + 40 * T.MINUTE);
  assert.equal(T.activeElapsed(s.active, NOW + 45 * T.MINUTE), 15 * T.MINUTE);
  const saved = M.finishTimer(s, NOW + 60 * T.MINUTE);
  assert.equal(T.segmentsTotal(saved.segments), 30 * T.MINUTE); // 10 + 20, 30 dk boşluk yok
  assert.equal(saved.segments.length, 2);
  assert.equal(s.active, null);
});

test('tek aktif kronometre', () => {
  const s = M.defaultState(NOW);
  M.startTimer(s, 'psyc100', NOW);
  assert.throws(() => M.startTimer(s, 'psyc100', NOW + 1), /Zaten/);
});

test('gün 03:00\'te biter: gece yarısını aşan çalışma aynı güne, 03:00\'ü aşan bölünür', () => {
  const s = M.defaultState(NOW);
  // 31 Ekim 23:00 → 1 Kasım 01:30: tamamı 31 Ekim'e (ve Ekim ayına) yazılır
  M.startTimer(s, 'psyc100', at(2026, 10, 31, 23, 0));
  M.finishTimer(s, at(2026, 11, 1, 1, 30));
  const oct31 = { start: day(2026, 10, 31), end: day(2026, 11, 1) };
  assert.equal(T.segmentsInRange(s.sessions[0].segments, oct31), 150 * T.MINUTE);
  assert.equal(total(s, 'month', NOW), 0);
  assert.equal(total(s, 'month', at(2026, 10, 15)), 150 * T.MINUTE);
  assert.equal(T.startOfDay(at(2026, 11, 1, 1, 30)), day(2026, 10, 31));
  assert.equal(T.toISODate(at(2026, 11, 1, 2, 59)), '2026-10-31');
  assert.equal(T.toISODate(at(2026, 11, 1, 3, 0)), '2026-11-01');
  // 1 Kasım 02:00 → 04:30: 03:00 sınırında bölünür (ay sınırı da)
  const b = M.defaultState(NOW);
  M.startTimer(b, 'psyc100', at(2026, 11, 1, 2, 0));
  M.finishTimer(b, at(2026, 11, 1, 4, 30));
  assert.equal(T.segmentsInRange(b.sessions[0].segments, oct31), 60 * T.MINUTE);
  assert.equal(total(b, 'month', NOW), 90 * T.MINUTE);
  // Pazar gecesi 01:00 hâlâ geçen hafta; pazartesi 02:30 → 03:30 hafta sınırında bölünür
  const w = M.defaultState(NOW);
  M.startTimer(w, 'psyc100', at(2026, 11, 9, 0, 30));
  M.finishTimer(w, at(2026, 11, 9, 1, 30));
  assert.equal(total(w, 'week'), 0);
  M.startTimer(w, 'psyc100', at(2026, 11, 9, 2, 30));
  M.finishTimer(w, at(2026, 11, 9, 3, 30));
  assert.equal(total(w, 'week'), 30 * T.MINUTE);
});

test('manuel kayıt: 00:00–02:59 başlangıç seçilen günün gecesine yazılır', () => {
  const s = M.defaultState(NOW);
  M.addManual(s, { courseId: 'psyc100', date: '2026-11-05', startTime: '01:15', hours: 1, minutes: 0 }, NOW);
  const g = s.sessions[0].segments[0];
  assert.equal(g.start, at(2026, 11, 6, 1, 15));
  assert.equal(T.toISODate(g.start), '2026-11-05');
  assert.equal(T.segmentsInRange(s.sessions[0].segments, { start: day(2026, 11, 5), end: day(2026, 11, 6) }), 60 * T.MINUTE);
});

test('hafta pazartesi başlar, dönem bitiş günü dahil, aralık dışı sayılmaz', () => {
  const wk = T.rangeFor('week', NOW);
  assert.equal(new Date(wk.start).getDay(), 1);
  assert.equal(wk.start, day(2026, 11, 9));
  assert.equal(T.rangeFor('week', at(2026, 11, 15, 22)).start, day(2026, 11, 9));
  assert.equal(T.rangeFor('week', at(2026, 11, 16, 2)).start, day(2026, 11, 9)); // pazartesi 02:00 hâlâ pazar gecesi // pazar → aynı hafta
  const s = M.defaultState(NOW);
  M.setSemester(s, '2026-09-01', '2027-01-31');
  const sem = T.rangeFor('semester', NOW, s.semester);
  assert.equal(sem.start, day(2026, 9, 1));
  assert.equal(sem.end, day(2027, 2, 1));
  M.addManual(s, { courseId: 'psyc100', date: '2026-08-31', hours: 1, minutes: 0 }, NOW);
  assert.equal(total(s, 'semester'), 0);
  assert.throws(() => M.setSemester(s, '2027-01-01', '2026-01-01'), /önce/);
});

test('ders ekle/yeniden adlandır/renk/sil; silme kayıtları da siler; en az bir ders kalır', () => {
  const s = M.defaultState(NOW);
  const c = M.addCourse(s, '  MATH   103 ', '#123abc');
  assert.equal(c.name, 'MATH 103');
  assert.throws(() => M.addCourse(s, 'math 103'), /zaten/);
  M.renameCourse(s, c.id, 'MATH 104');
  M.setCourseColor(s, c.id, '#ABCDEF');
  assert.equal(c.color, '#abcdef');
  assert.throws(() => M.setCourseColor(s, c.id, 'red;background:url(x)'));
  M.addManual(s, { courseId: c.id, date: '2026-11-10', hours: 1, minutes: 0 }, NOW);
  M.startTimer(s, c.id, NOW);
  assert.equal(M.deleteCourse(s, c.id), 1);
  assert.equal(s.sessions.length, 0);
  assert.equal(s.active, null);
  assert.throws(() => M.deleteCourse(s, 'psyc100'), /En az bir/);
});

test('oturum silinince istatistik güncellenir', () => {
  const s = M.defaultState(NOW);
  const r = M.addManual(s, { courseId: 'psyc100', date: '2026-11-10', hours: 1, minutes: 0 }, NOW);
  assert.equal(total(s, 'today'), T.HOUR);
  M.deleteSession(s, r.id);
  assert.equal(total(s, 'today'), 0);
});

test('bozuk/uyumsuz yedekler anlaşılır hata verir', () => {
  const bad = ['', '{', '[]', 'null', '{"courses": "x"}', '{"courses": []}',
    '{"app":"baska","courses":[{"id":"a","name":"A"}]}', '{"version": 99, "courses":[{"id":"a","name":"A"}]}',
    '{"courses":[{"id":"a","name":"A"}], "sessions": {}}'];
  for (const b of bad) assert.throws(() => M.parseBackupText(b, NOW), M.DataError, b);
});

test('zararlı/bozuk alanlar temizlenir', () => {
  const raw = {
    courses: [
      { id: 'x', name: '<img src=x onerror=alert(1)>', color: 'javascript:alert(1)' },
      { id: 'x', name: 'tekrar' }, { id: 5, name: 'sayı id' }, { id: 'y', name: '   ' },
    ],
    sessions: [
      { id: 's1', courseId: 'x', segments: [{ start: NOW - 1000, end: NOW }, { start: 'a', end: 3 }, { start: NOW, end: NOW - 5 }] },
      { id: 's2', courseId: 'yok', segments: [{ start: NOW - 1000, end: NOW }] },
      { id: 's3', courseId: 'x', segments: [] },
      { id: 's4', courseId: 'x', source: 'manual', segments: [{ start: NOW - 2000, end: NOW }] },
    ],
    active: { courseId: 'x', segments: [], runningSince: NOW + 10 * T.HOUR },
    semester: { start: '2026-13-01', end: 'x' },
  };
  const { state, warnings } = M.normalize(raw, NOW);
  assert.equal(state.courses.length, 1);
  assert.equal(state.courses[0].name, '<img src=x onerror=alert(1)>'); // metin olarak kalır; arayüz textContent kullanır
  assert.match(state.courses[0].color, /^#[0-9a-f]{6}$/);
  assert.deepEqual(state.sessions.map((s) => s.id), ['s4', 's1']);
  assert.equal(state.sessions[1].segments.length, 1);
  assert.equal(state.sessions[0].source, 'manual');
  assert.equal(state.active.runningSince, null);
  assert.ok(warnings.length >= 3);
});

test('dışa aktar → içe aktar aynı veriyi verir', () => {
  const s = M.defaultState(NOW);
  const c = M.addCourse(s, 'ECON 201');
  M.addManual(s, { courseId: c.id, date: '2026-11-09', startTime: '23:30', hours: 1, minutes: 0 }, NOW);
  M.startTimer(s, 'psyc100', NOW - T.HOUR);
  M.pauseTimer(s, NOW - 30 * T.MINUTE);
  M.resumeTimer(s, NOW - 10 * T.MINUTE);
  const text = JSON.stringify(M.exportData(s, NOW));
  const back = M.parseBackupText(text, NOW);
  assert.deepEqual(back.warnings, []);
  assert.deepEqual(back.state, JSON.parse(JSON.stringify(s)));
  // gece yarısını geçen manuel kayıt (23:30 + 1 sa) 03:00'ten önce bittiği için tamamı o güne yazılır
  assert.equal(T.segmentsInRange(back.state.sessions[0].segments, T.rangeFor('today', at(2026, 11, 9, 12))), 60 * T.MINUTE);
});

test('localStorage yükleme: bozuk kayıt üzerine yazılmadan saklanır', () => {
  const store = new Map([[M.STORAGE_KEY, '{bozuk']]);
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const r = M.load(storage, NOW);
  assert.equal(r.warnings.length, 1);
  assert.equal(store.get(M.CORRUPT_KEY), '{bozuk');
});

const BACKUP = process.env.BACKUP;
test('eski (v1) yedek içe aktarılır, hiçbir kayıt kaybolmaz', { skip: !BACKUP && 'BACKUP verilmedi' }, () => {
  const text = fs.readFileSync(BACKUP, 'utf8');
  const raw = JSON.parse(text);
  const { state, warnings } = M.parseBackupText(text, NOW);
  assert.deepEqual(warnings, []);
  assert.deepEqual(state.courses, raw.courses);
  assert.equal(state.sessions.length, raw.sessions.length);
  const rawTotal = raw.sessions.reduce((a, s) => a + T.segmentsTotal(s.segments), 0);
  const newTotal = state.sessions.reduce((a, s) => a + T.segmentsTotal(s.segments), 0);
  assert.equal(newTotal, rawTotal);
  assert.ok(state.sessions.every((s) => s.source === 'timer'));
  for (const rs of raw.sessions) {
    const ns = state.sessions.find((x) => x.id === rs.id);
    assert.deepEqual(ns.segments, rs.segments);
    assert.equal(ns.courseId, rs.courseId);
  }
  assert.deepEqual(state.semester, raw.semester);
  assert.deepEqual(state.active, raw.active);
  // yeni şemaya kaydet → tekrar oku: aynı
  const again = M.parseBackupText(JSON.stringify(M.exportData(state, NOW)), NOW);
  assert.deepEqual(again.state, state);
  console.log(`  eski yedek: ${state.courses.length} ders, ${state.sessions.length} oturum, ${T.formatDuration(rawTotal)}`);
});

test('sürümler eşit (app.js ↔ sw.js)', () => {
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8').match(/APP_VERSION = '([^']+)'/)[1];
  const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8').match(/VERSION = '([^']+)'/)[1];
  assert.equal(app, sw);
});
