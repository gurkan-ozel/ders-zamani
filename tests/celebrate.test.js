// 1.3: kutlama tetikleyicileri ve seri takvimi (saf fonksiyonlar).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';
import * as T from '../js/time.js';
import * as I from '../js/insights.js';
import * as C from '../js/celebrate.js';

const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const NOW = at(2026, 12, 4, 18, 0); // Cuma
const add = (s, date, h, m = 0, courseId = 'psyc100') =>
  M.addManual(s, { courseId, date, startTime: '10:00', hours: h, minutes: m }, NOW);

test('bugün hedefe ulaşılmadıysa seri kutlaması yok; ulaşınca bir kez', () => {
  const s = M.defaultState(NOW);
  add(s, '2026-12-04', 0, 20);
  assert.deepEqual(C.earned(s, NOW), []);
  add(s, '2026-12-04', 0, 15);
  const e = C.earned(s, NOW);
  assert.equal(e.length, 1);
  assert.equal(e[0].key, 'streak:2026-12-04');
  assert.equal(e[0].count, 1);
  const fired = new Set();
  assert.equal(C.pending(e, fired).length, 1);
  fired.add(e[0].key);
  assert.equal(C.pending(C.earned(s, NOW), fired).length, 0);
});

test('seri sayısı, dönüm noktası ve rekor', () => {
  const s = M.defaultState(NOW);
  for (const d of ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']) add(s, d, 1);
  let [c] = C.earned(s, NOW);
  assert.equal(c.count, 4);
  assert.equal(c.milestone, null);
  assert.equal(c.newBest, true); // önceki en iyi 3
  assert.equal(c.prevBest, 3);
  assert.match(C.streakCopy(c).line, /rekor/i);

  const s2 = M.defaultState(NOW);
  for (const d of ['2026-12-02', '2026-12-03', '2026-12-04']) add(s2, d, 1);
  [c] = C.earned(s2, NOW);
  assert.equal(c.count, 3);
  assert.equal(c.milestone, 3);
  assert.equal(C.streakCopy(c).badge, '3 gün');
  assert.equal(C.streakCopy(c).title, '3 günlük seri!');
});

test('önceki daha uzun seri varken rekor sayılmaz', () => {
  const s = M.defaultState(NOW);
  for (const d of ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']) add(s, d, 1);
  for (const d of ['2026-12-03', '2026-12-04']) add(s, d, 1);
  const [c] = C.earned(s, NOW);
  assert.equal(c.count, 2);
  assert.equal(c.best, 5);
  assert.equal(c.newBest, false);
});

test('haftalık hedef anahtarı pazartesi başlangıçlı ve ders bazında', () => {
  const s = M.defaultState(NOW);
  M.setCourseGoal(s, 'psyc100', 120);
  add(s, '2026-11-30', 1); // pazartesi
  assert.equal(C.earned(s, NOW).filter((x) => x.type === 'goal').length, 0);
  add(s, '2026-12-01', 0, 30);
  add(s, '2026-12-03', 0, 30);
  const g = C.earned(s, NOW).filter((x) => x.type === 'goal');
  assert.equal(g.length, 1);
  assert.equal(g[0].key, 'goal:psyc100:2026-11-30');
  // geçen haftanın kayıtları bu haftanın hedefini doldurmaz
  const s2 = M.defaultState(NOW);
  M.setCourseGoal(s2, 'psyc100', 60);
  add(s2, '2026-11-29', 3); // pazar, önceki hafta
  assert.equal(C.earned(s2, NOW).filter((x) => x.type === 'goal').length, 0);
});

test('pending seriyi hedeften önce sıralar', () => {
  const list = [{ key: 'goal:a:2026-11-30', type: 'goal' }, { key: 'streak:2026-12-04', type: 'streak' }];
  assert.deepEqual(C.pending(list, []).map((x) => x.type), ['streak', 'goal']);
});

test('prune eski ve bozuk anahtarları atar; parse bozuk metne dayanıklı', () => {
  const keys = ['streak:2026-12-04', 'streak:2026-10-01', 'goal:a:2026-11-30', 'garip', 'streak:2026-12-04'];
  assert.deepEqual(C.prune(keys, NOW), ['streak:2026-12-04', 'goal:a:2026-11-30']);
  assert.equal(C.parseFired(null), null);
  assert.deepEqual(C.parseFired('{bozuk'), []);
  assert.deepEqual(C.parseFired(C.serializeFired(['streak:2026-12-04'])), ['streak:2026-12-04']);
  assert.deepEqual(C.parseFired('["x", 3]'), ['x']);
});

test('streakWeek: tamam / dinlenme / kaçırılan / bugün / gelecek', () => {
  const s = M.defaultState(NOW);
  add(s, '2026-11-30', 1); // pzt tamam
  // sal boş -> dinlenme hakkı
  add(s, '2026-12-02', 1); // çar tamam
  // per boş -> kaçırıldı (hak kullanıldı)
  const w = I.streakWeek(s.sessions, NOW, 30);
  assert.deepEqual(w.map((d) => d.status), ['done', 'rest', 'done', 'missed', 'today', 'future', 'future']);
  assert.equal(w[0].iso, '2026-11-30');
  add(s, '2026-12-04', 0, 45);
  assert.equal(I.streakWeek(s.sessions, NOW, 30)[4].status, 'done');
});

test('streakDays streak() ile tutarlı', () => {
  const s = M.defaultState(NOW);
  for (const d of ['2026-11-20', '2026-11-21', '2026-11-23', '2026-11-25', '2026-11-26', '2026-12-04']) add(s, d, 1);
  const st = I.streak(s.sessions, NOW, 30);
  const days = I.streakDays(s.sessions, NOW, 30);
  // bugünden geriye: tamam ya da dinlenme olan ardışık günlerdeki "tamam" sayısı = current
  let n = 0;
  for (let d = T.startOfDay(NOW); days.has(d); d = T.addDays(d, -1)) {
    const v = days.get(d);
    if (v === 'missed') break;
    if (v === 'done') n++;
  }
  assert.equal(n, st.current);
  assert.equal(I.streakDays([], NOW).get(T.startOfDay(NOW)), 'today');
});
