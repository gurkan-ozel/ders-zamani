// 1.4: grafik ve odak sahnesi veri hesapları (saf). TZ=Europe/Istanbul ile çalıştırın.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../js/time.js';
import * as D from '../js/charts-data.js';

const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const day = (y, mo, d) => at(y, mo, d, 3); // çalışma günü 03:00'te başlar
const MIN = T.MINUTE, H = T.HOUR;
const sess = (courseId, start, mins) => ({ courseId, segments: [{ start, end: start + mins * MIN }] });
const NOW = at(2026, 12, 4, 16, 27); // Cuma

test('daySegments güne kırpar ve sıralar; gece yarısını aşan parça bölünür', () => {
  const day = at(2026, 12, 4);
  const list = [sess('b', at(2026, 12, 4, 13, 30), 20), sess('a', at(2026, 12, 3, 23, 30), 60), sess('c', at(2026, 12, 4, 9), 30)];
  const segs = D.daySegments(list, day);
  assert.deepEqual(segs.map((s) => s.courseId), ['a', 'c', 'b']);
  assert.equal(segs[0].start, day);
  assert.equal(segs[0].end - segs[0].start, 30 * MIN);
});

test('dayCumulative: düz molalar, yükselen kısımlar derse göre; toplam doğru', () => {
  const day = at(2026, 12, 4);
  const segs = D.daySegments([sess('m', at(2026, 12, 4, 9, 5), 69), sess('e', at(2026, 12, 4, 13, 30), 20)], day);
  const { points, total } = D.dayCumulative(segs, at(2026, 12, 4, 7), NOW);
  assert.equal(total, 89 * MIN);
  assert.deepEqual(points.map((p) => [p.courseId, p.v / MIN]), [[null, 0], [null, 0], ['m', 69], [null, 69], ['e', 89], [null, 89]]);
  for (let i = 1; i < points.length; i++) assert.ok(points[i].t >= points[i - 1].t && points[i].v >= points[i - 1].v);
});

test('dayCumulative: çakışan parçalar zamanı geri almaz ama toplama girer', () => {
  const day = at(2026, 12, 4);
  const segs = D.daySegments([sess('a', at(2026, 12, 4, 10), 60), sess('b', at(2026, 12, 4, 10, 30), 60)], day);
  const { points, total } = D.dayCumulative(segs, day, NOW);
  assert.equal(total, 120 * MIN);
  for (let i = 1; i < points.length; i++) assert.ok(points[i].t >= points[i - 1].t);
});

test('goalEta: yalnızca çalışırken varış saati verir', () => {
  assert.deepEqual(D.goalEta(136 * MIN, 180 * MIN, NOW, true), { remaining: 44 * MIN, done: false, eta: NOW + 44 * MIN });
  assert.equal(D.goalEta(136 * MIN, 180 * MIN, NOW, false).eta, null);
  assert.equal(D.goalEta(200 * MIN, 180 * MIN, NOW, true).done, true);
});

test('dayLayers: art arda aynı ders birleşir; focusSnapshot ilerleme', () => {
  const day = at(2026, 12, 4);
  const list = [sess('m', at(2026, 12, 4, 9), 30), sess('m', at(2026, 12, 4, 10), 39), sess('e', at(2026, 12, 4, 13), 20), sess('m', at(2026, 12, 4, 15), 10)];
  assert.deepEqual(D.dayLayers(D.daySegments(list, day)).map((l) => [l.courseId, l.ms / MIN]), [['m', 69], ['e', 20], ['m', 10]]);
  const f = D.focusSnapshot(list, NOW, 60);
  assert.equal(f.total, 99 * MIN);
  assert.equal(f.progress, 99 / 60);
});

test('weekStacks: pazartesi başlar, ders yığınları, bugün ve gelecek işaretli', () => {
  const list = [sess('a', at(2026, 11, 30, 10), 60), sess('b', at(2026, 11, 30, 12), 30), sess('a', at(2026, 12, 4, 9), 45), sess('a', at(2026, 11, 29, 9), 45)];
  const w = D.weekStacks(list, NOW);
  assert.equal(w.length, 7);
  assert.equal(w[0].day, day(2026, 11, 30));
  assert.equal(w[0].total, 90 * MIN);
  assert.equal(w[0].totals.get('b'), 30 * MIN);
  assert.equal(w[4].today, true);
  assert.equal(w[4].total, 45 * MIN);
  assert.deepEqual(w.map((d) => d.future), [false, false, false, false, false, true, true]);
});

test('weekCompare: geçen haftanın aynı dilimiyle', () => {
  const list = [sess('a', at(2026, 11, 24, 10), 100), sess('a', at(2026, 11, 28, 10), 500), sess('a', at(2026, 12, 1, 10), 110)];
  const c = D.weekCompare(list, NOW);
  assert.equal(c.cur, 110 * MIN);
  assert.equal(c.prev, 100 * MIN); // cumartesi (28 Kas) dilim dışında
  assert.equal(c.pct, 10);
  assert.equal(D.weekCompare([], NOW).pct, null);
});

test('monthDaily + monthSummary: gün sayısı, aktif gün, en iyi gün, tempo', () => {
  const list = [sess('a', at(2026, 12, 1, 10), 60), sess('a', at(2026, 12, 3, 10), 120), sess('a', at(2026, 12, 20, 10), 60)];
  const m = D.monthDaily(list, NOW);
  assert.equal(m.days.length, 31);
  assert.equal(m.days.filter((d) => !d.future).length, 4);
  const s = D.monthSummary(m, 30 * MIN);
  assert.equal(s.total, 180 * MIN); // gelecekteki 20 Aralık sayılmaz
  assert.deepEqual(s.cum.map((v) => v / MIN), [60, 60, 180, 180]);
  assert.equal(s.activeDays, 2);
  assert.equal(s.best.day, day(2026, 12, 3));
  assert.equal(s.target, 31 * 30 * MIN);
  assert.equal(s.paceNow, 4 * 30 * MIN);
  assert.equal(s.diff, 60 * MIN);
});

test('movingAverage, cumulative, paceAt', () => {
  assert.deepEqual(D.movingAverage([7, 0, 14, 7], 2), [7, 3.5, 7, 10.5]);
  assert.deepEqual(D.movingAverage([1, 2, 3], 7), [1, 1.5, 2]);
  assert.deepEqual(D.cumulative([1, 2, 3]), [1, 3, 6]);
  assert.equal(D.paceAt(300, 30, 29), 300);
  assert.equal(D.paceAt(300, 30, 0), 10);
});

test('semesterSeries: birikim, tempo, tahmin; bitmiş dönemde tahmin = toplam', () => {
  const sem = { start: '2026-09-15', end: '2026-12-13' }; // 90 gün
  const range = T.rangeFor('semester', NOW, sem);
  const list = [sess('a', at(2026, 9, 15, 10), 120), sess('a', at(2026, 10, 1, 10), 60), sess('a', at(2026, 12, 4, 10), 60)];
  const s = D.semesterSeries(list, range, NOW, 30 * MIN);
  assert.equal(s.n, 90);
  assert.equal(s.total, 240 * MIN);
  assert.equal(s.daily.length, 81); // 15 Eyl – 4 Ara
  assert.equal(s.cum[s.cum.length - 1], 240 * MIN);
  assert.equal(s.target, 90 * 30 * MIN);
  assert.ok(s.elapsed > 80 && s.elapsed < 81);
  assert.ok(Math.abs(s.projection - (240 * MIN / s.elapsed) * 90) < 1);
  assert.equal(s.ended, false);
  const later = D.semesterSeries(list, range, at(2027, 1, 5), 30 * MIN);
  assert.equal(later.ended, true);
  assert.equal(later.projection, later.total);
  assert.equal(later.daily.length, 90);
  assert.equal(D.semesterSeries(list, { start: 0, end: 0 }, NOW, 1), null);
});

test('examBands: aralıktaki sınavlar haftalara toplanır, ardışık haftalar birleşir', () => {
  const range = T.rangeFor('semester', NOW, { start: '2026-09-15', end: '2027-01-20' });
  const exams = [
    { courseId: 'a', title: 'Vize', date: '2026-11-04' },
    { courseId: 'b', title: 'Vize', date: '2026-11-10' },
    { courseId: 'c', title: 'Quiz', date: '2026-12-02' },
    { courseId: 'd', title: 'Eski', date: '2026-01-01' },
  ];
  const b = D.examBands(exams, range);
  assert.equal(b.length, 2);
  assert.equal(b[0].start, day(2026, 11, 2));
  assert.equal(b[0].end, day(2026, 11, 16));
  assert.equal(b[0].count, 2);
  assert.deepEqual(b[0].titles, ['Vize']);
  assert.equal(b[1].count, 1);
});

test('courseShare: büyükten küçüğe, yüzdeler 100', () => {
  const rows = D.courseShare(new Map([['a', 1], ['b', 1], ['c', 1], ['z', 0]]));
  assert.equal(rows.length, 3);
  assert.equal(rows.reduce((a, r) => a + r.pct, 0), 100);
  assert.deepEqual(D.courseShare(new Map()), []);
});

test('niceAxis ve axisLabel', () => {
  const a = D.niceAxis(200 * MIN);
  assert.equal(a.step, 60 * MIN);
  assert.equal(a.top, 4 * H);
  assert.equal(a.ticks.length, 5);
  assert.equal(D.niceAxis(0).top, H);
  assert.equal(D.axisLabel(0), '0');
  assert.equal(D.axisLabel(30 * MIN), '30dk');
  assert.equal(D.axisLabel(90 * MIN), '1,5sa');
  assert.equal(D.axisLabel(120 * H), '120sa');
});
