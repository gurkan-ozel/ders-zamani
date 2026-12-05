// İstatistik grafikleri ve odak sahneleri için saf veri hesapları (DOM yok).
// Tüm zamanlar ms; gün/hafta/ay sınırları time.js ile (yerel saat, yaz saati dahil).

import * as T from './time.js';

const DAY = 24 * T.HOUR;

// Bir günün parçaları: [{ courseId, start, end }] — güne kırpılmış, başlangıca göre sıralı.
export function daySegments(sessions, dayStart) {
  const dayEnd = T.addDays(dayStart, 1);
  const out = [];
  for (const s of sessions) {
    for (const g of s.segments) {
      const start = Math.max(g.start, dayStart), end = Math.min(g.end, dayEnd);
      if (end > start) out.push({ courseId: s.courseId, start, end });
    }
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

// Gün içi birikim çizgisi. Noktalar: { t, v, courseId } — courseId yalnızca yükselen (çalışılan) kısımlarda.
// Çakışan parçalar (ör. kronometre + manuel) zamanı kaydırmadan toplama eklenir; çizgi hep artan kalır.
export function dayCumulative(segs, from, until) {
  const pts = [{ t: from, v: 0, courseId: null }];
  let v = 0, lastT = from;
  for (const g of segs) {
    const s = Math.max(g.start, lastT);
    const e = Math.max(g.end, s);
    if (s > lastT) pts.push({ t: s, v, courseId: null });
    v += g.end - g.start;
    pts.push({ t: e, v, courseId: g.courseId });
    lastT = e;
  }
  if (until > lastT) pts.push({ t: until, v, courseId: null });
  return { points: pts, total: v };
}

// Hedefe kalan süre ve (kronometre çalışıyorsa) hedefe varış saati.
export function goalEta(totalMs, goalMs, now, running) {
  const remaining = Math.max(0, goalMs - totalMs);
  return { remaining, done: remaining === 0 && goalMs > 0, eta: running && remaining > 0 ? now + remaining : null };
}

// Bugünün kum kavanozu katmanları: art arda aynı ders birleşir, sıra zamana göre.
export function dayLayers(segs) {
  const out = [];
  for (const g of segs) {
    const ms = g.end - g.start;
    if (ms <= 0) continue;
    const last = out[out.length - 1];
    if (last && last.courseId === g.courseId) last.ms += ms;
    else out.push({ courseId: g.courseId, ms });
  }
  return out;
}

// Haftanın 7 günü (pazartesi başlar): { day, totals: Map, total, future, today }
export function weekStacks(sessions, now) {
  const start = T.startOfWeek(now), today = T.startOfDay(now);
  const out = [];
  for (let i = 0; i < 7; i++) {
    const day = T.addDays(start, i);
    const totals = T.totalsByCourse(sessions, { start: day, end: T.addDays(day, 1) });
    let total = 0;
    for (const v of totals.values()) total += v;
    out.push({ day, totals, total, future: day > today, today: day === today });
  }
  return out;
}

// Bu haftanın şu ana kadarki toplamı, geçen haftanın aynı dilimiyle karşılaştırılır.
export function weekCompare(sessions, now) {
  const start = T.startOfWeek(now);
  const prevStart = T.addDays(start, -7);
  const span = now - start;
  const sum = (range) => { let v = 0; for (const x of T.totalsByCourse(sessions, range).values()) v += x; return v; };
  const cur = sum({ start, end: now });
  const prev = sum({ start: prevStart, end: Math.min(start, prevStart + span) });
  return { cur, prev, pct: prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null };
}

// Ayın günleri: { day, total, future }
export function monthDaily(sessions, now) {
  const start = T.startOfMonth(now), end = T.addMonths(start, 1), today = T.startOfDay(now);
  const totals = dailyMap(sessions, start, end);
  const days = [];
  for (let d = start; d < end; d = T.addDays(d, 1)) days.push({ day: d, total: totals.get(d) || 0, future: d > today });
  return { start, end, days };
}

function dailyMap(sessions, from, to) {
  const map = new Map();
  for (const s of sessions) {
    for (const g of s.segments) {
      if (g.end <= from || g.start >= to) continue;
      let day = T.startOfDay(Math.max(g.start, from));
      while (day < g.end && day < to) {
        const next = T.addDays(day, 1);
        const v = T.overlap(g, { start: day, end: next });
        if (v > 0) map.set(day, (map.get(day) || 0) + v);
        day = next;
      }
    }
  }
  return map;
}

// Geriye dönük n günlük ortalama (pencerenin başında daha az gün varsa onlarla).
export function movingAverage(values, n = 7) {
  const out = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    out.push(sum / Math.min(n, i + 1));
  }
  return out;
}

export function cumulative(values) {
  let acc = 0;
  return values.map((v) => (acc += v));
}

// Hedef temposu: n günde `total`a doğrusal varış; i. günün sonundaki hedef birikim.
export function paceAt(total, n, i) {
  return n > 0 ? (total * (i + 1)) / n : 0;
}

// Ay özeti: aktif gün sayısı, en iyi gün, birikim ve tempo (günlük hedef × ayın günü).
export function monthSummary(month, dailyGoalMs) {
  const past = month.days.filter((d) => !d.future);
  const cum = cumulative(past.map((d) => d.total));
  const total = cum.length ? cum[cum.length - 1] : 0;
  const target = dailyGoalMs * month.days.length;
  const paceNow = paceAt(target, month.days.length, past.length - 1);
  let best = null;
  for (const d of past) if (d.total > 0 && (!best || d.total > best.total)) best = d;
  return {
    total, cum, target, paceNow, diff: total - paceNow,
    activeDays: past.filter((d) => d.total >= T.MINUTE).length, elapsedDays: past.length, best,
  };
}

// Dönem serisi: günlük birikim, hedef temposu (günlük hedef × gün sayısı), bu hızla dönem sonu tahmini.
export function semesterSeries(sessions, range, now, dailyGoalMs) {
  if (!(range.end > range.start)) return null;
  const n = Math.round((range.end - range.start) / DAY);
  const today = T.startOfDay(now);
  const lastDay = Math.min(today, T.addDays(range.end, -1));
  const totals = dailyMap(sessions, range.start, range.end);
  const daily = [];
  for (let d = range.start; d <= lastDay; d = T.addDays(d, 1)) daily.push(totals.get(d) || 0);
  const cum = cumulative(daily);
  const total = cum.length ? cum[cum.length - 1] : 0;
  const ended = now >= range.end;
  // geçen süre (gün, kesirli): bugün kısmen sayılır
  const elapsed = ended ? n : Math.max(0, Math.min(n, (now - range.start) / DAY));
  const target = dailyGoalMs * n;
  const paceNow = target * (elapsed / Math.max(1, n));
  const projection = ended ? total : elapsed >= 1 ? (total / elapsed) * n : null;
  return { n, daily, cum, total, elapsed, ended, notStarted: now < range.start, target, paceNow, diff: total - paceNow, projection };
}

// Sınav haftaları: aralıktaki sınavlar haftalara toplanır, ardışık haftalar birleşir.
// Dönüş: [{ start, end, count, titles }] — start/end gün başı (end hariç).
export function examBands(exams, range) {
  const weeks = new Map();
  for (const x of exams || []) {
    const d = T.parseISODate(x.date);
    if (d == null || d < range.start || d >= range.end) continue;
    const w = T.startOfWeek(d);
    const e = weeks.get(w) || { start: w, count: 0, titles: [] };
    e.count++;
    if (x.title && !e.titles.includes(x.title)) e.titles.push(x.title);
    weeks.set(w, e);
  }
  const sorted = [...weeks.values()].sort((a, b) => a.start - b.start);
  const out = [];
  for (const w of sorted) {
    const last = out[out.length - 1];
    if (last && last.end === w.start) {
      last.end = T.addDays(w.start, 7);
      last.count += w.count;
      for (const t of w.titles) if (!last.titles.includes(t)) last.titles.push(t);
    } else out.push({ start: w.start, end: T.addDays(w.start, 7), count: w.count, titles: w.titles.slice() });
  }
  for (const b of out) { b.start = Math.max(b.start, range.start); b.end = Math.min(b.end, range.end); }
  return out;
}

// Ders payları: [{ courseId, ms, pct }] büyükten küçüğe; yüzdeler toplamı 100.
export function courseShare(totals) {
  const rows = [...totals.entries()].filter(([, v]) => v > 0).map(([courseId, ms]) => ({ courseId, ms }));
  rows.sort((a, b) => b.ms - a.ms);
  const sum = rows.reduce((a, r) => a + r.ms, 0);
  if (!sum) return [];
  // en büyük kalan yöntemi: yuvarlanmış yüzdeler 100'e tamamlanır
  const raw = rows.map((r) => (r.ms / sum) * 100);
  const floor = raw.map(Math.floor);
  let left = 100 - floor.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => [v - floor[i], i]).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) { if (left <= 0) break; floor[i]++; left--; }
  return rows.map((r, i) => ({ ...r, pct: floor[i] }));
}

// Eksen için "güzel" adım (saat cinsinden ölçek): max ms'yi kapsayan 3–5 çizgi.
export function niceAxis(maxMs, { minMax = T.HOUR, ticks = 4 } = {}) {
  const max = Math.max(minMax, maxMs);
  const steps = [15, 30, 60, 120, 180, 240, 360, 600, 1200, 1800, 3000, 6000].map((m) => m * T.MINUTE);
  let step = steps[steps.length - 1];
  for (const s of steps) if (max / s <= ticks) { step = s; break; }
  const top = Math.ceil(max / step) * step;
  const out = [];
  for (let v = 0; v <= top + 1; v += step) out.push(v);
  return { top, step, ticks: out };
}

// Eksen etiketi: 0, 30dk, 1sa, 1,5sa, 120sa
export function axisLabel(ms) {
  if (ms <= 0) return '0';
  const m = Math.round(ms / T.MINUTE);
  if (m < 60) return `${m}dk`;
  const h = m / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(1).replace('.', ',')}sa`;
}

// Odak sahneleri için bugünün özeti.
export function focusSnapshot(sessions, now, goalMin) {
  const day = T.startOfDay(now);
  const segs = daySegments(sessions, day);
  const layers = dayLayers(segs);
  const total = layers.reduce((a, l) => a + l.ms, 0);
  const goal = Math.max(1, goalMin) * T.MINUTE;
  return { total, goal, progress: total / goal, layers };
}
