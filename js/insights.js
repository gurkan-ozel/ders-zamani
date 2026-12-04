// Türetilmiş göstergeler: günlük toplamlar, seri, haftalık trend, sınav geri sayımı,
// dönem karşılaştırması, değerlendirme ortalamaları ve CSV. Saf fonksiyonlar; DOM'a dokunmaz.

import * as T from './time.js';
import { RATING_KEYS, MOODS, DEFAULT_STREAK_MIN } from './model.js';

// [from, to) aralığındaki her gün için toplam süre: Map(günBaşı -> ms)
export function dailyTotals(sessions, from, to) {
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

// Seri: hedef süreyi (varsayılan 30 dk) tutturan ardışık günler.
// Her hafta (pazartesi–pazar) 1 gün "dinlenme hakkı" vardır: o gün seriyi bozmaz ama sayılmaz.
// Bugün henüz tutturulmadıysa seri bozulmuş sayılmaz.
export function streak(sessions, now, minMin = DEFAULT_STREAK_MIN) {
  const today = T.startOfDay(now);
  let first = Infinity;
  for (const s of sessions) if (s.segments.length) first = Math.min(first, s.segments[0].start);
  if (first === Infinity) return { current: 0, best: 0, todayDone: false, restUsed: false };
  const from = T.startOfDay(first);
  const totals = dailyTotals(sessions, from, T.addDays(today, 1));
  const need = minMin * T.MINUTE;
  let count = 0, best = 0, week = null, rest = false;
  let todayDone = false;
  for (let day = from; day <= today; day = T.addDays(day, 1)) {
    const w = T.startOfWeek(day);
    if (w !== week) { week = w; rest = false; }
    const met = (totals.get(day) || 0) >= need;
    if (met) {
      count++;
      if (day === today) todayDone = true;
    } else if (day === today) {
      // gün bitmedi
    } else if (count > 0 && !rest) {
      rest = true;
    } else {
      count = 0;
    }
    best = Math.max(best, count);
  }
  return { current: count, best, todayDone, restUsed: rest };
}

// Seri takvimi: streak() ile aynı kuralla her günün durumu.
// Map(günBaşı -> 'done' | 'rest' | 'missed' | 'today'); 'today' = bugün henüz tutturulmadı.
// (streak()'in davranışını değiştirmemek için ayrı bir fonksiyon; ikisi aynı yürüyüşü yapar.)
export function streakDays(sessions, now, minMin = DEFAULT_STREAK_MIN) {
  const today = T.startOfDay(now);
  const out = new Map();
  let first = Infinity;
  for (const s of sessions) if (s.segments.length) first = Math.min(first, s.segments[0].start);
  if (first === Infinity) { out.set(today, 'today'); return out; }
  const from = Math.min(T.startOfDay(first), today);
  const totals = dailyTotals(sessions, from, T.addDays(today, 1));
  const need = minMin * T.MINUTE;
  let count = 0, week = null, rest = false;
  for (let day = from; day <= today; day = T.addDays(day, 1)) {
    const w = T.startOfWeek(day);
    if (w !== week) { week = w; rest = false; }
    const met = (totals.get(day) || 0) >= need;
    if (met) { count++; out.set(day, 'done'); }
    else if (day === today) out.set(day, 'today');
    else if (count > 0 && !rest) { rest = true; out.set(day, 'rest'); }
    else { count = 0; out.set(day, 'missed'); }
  }
  return out;
}

// Bu haftanın (pazartesi–pazar) 7 günü: { day, iso, status }; gelecek günler 'future'.
export function streakWeek(sessions, now, minMin = DEFAULT_STREAK_MIN) {
  const days = streakDays(sessions, now, minMin);
  const start = T.startOfWeek(now);
  const today = T.startOfDay(now);
  const out = [];
  for (let i = 0; i < 7; i++) {
    const day = T.addDays(start, i);
    out.push({ day, iso: T.toISODate(day), status: day > today ? 'future' : (days.get(day) || 'missed') });
  }
  return out;
}

// Son n hafta (bu hafta dahil), her biri için ders bazında toplamlar.
export function weeklyTrend(sessions, now, n = 12) {
  const thisWeek = T.startOfWeek(now);
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const start = T.startOfWeek(T.addDays(thisWeek, -7 * i));
    const range = { start, end: T.addDays(start, 7) };
    const totals = T.totalsByCourse(sessions, range);
    let total = 0;
    for (const v of totals.values()) total += v;
    out.push({ start, totals, total });
  }
  return out;
}

// Bugünden itibaren gün farkı (takvim günü; yaz saatinden etkilenmez).
export function daysUntil(isoDate, now) {
  const t = T.parseISODate(isoDate);
  if (t == null) return null;
  return Math.round((t - T.startOfDay(now)) / (24 * T.HOUR));
}

export function upcomingExams(exams, now) {
  return (exams || [])
    .map((x) => ({ ...x, days: daysUntil(x.date, now) }))
    .filter((x) => x.days != null && x.days >= 0)
    .sort((a, b) => a.days - b.days);
}

// Dönem özeti: toplam, haftalık ortalama (dönemin bugüne kadar geçen kısmına göre), en çok çalışılan ders.
export function semesterSummary(sessions, sem, now) {
  const range = T.rangeFor('semester', now, sem);
  const totals = T.totalsByCourse(sessions, range);
  let total = 0, topId = null, topV = 0;
  for (const [id, v] of totals) {
    total += v;
    if (v > topV) { topV = v; topId = id; }
  }
  const elapsedEnd = Math.min(range.end, T.addDays(T.startOfDay(now), 1));
  const days = Math.max(1, Math.round((elapsedEnd - range.start) / (24 * T.HOUR)));
  const weeks = range.start >= elapsedEnd ? 0 : days / 7;
  return { range, totals, total, weeklyAvg: weeks > 0 ? total / Math.max(1, weeks) : 0, topId, topV };
}

// Aralıktaki değerlendirilmiş oturumların ortalamaları ve ruh hali dağılımı.
export function reflectionStats(sessions, range) {
  const sums = Object.fromEntries(RATING_KEYS.map((k) => [k, { sum: 0, n: 0 }]));
  const moods = MOODS.map(() => 0);
  let rated = 0;
  for (const s of sessions) {
    if (!s.segments.length || !s.segments.some((g) => T.overlap(g, range) > 0)) continue;
    let any = false;
    if (s.ratings) {
      for (const k of RATING_KEYS) {
        if (Number.isInteger(s.ratings[k])) { sums[k].sum += s.ratings[k]; sums[k].n++; any = true; }
      }
    }
    if (Number.isInteger(s.mood)) { moods[s.mood - 1]++; any = true; }
    if (any) rated++;
  }
  const avg = Object.fromEntries(RATING_KEYS.map((k) => [k, sums[k].n ? sums[k].sum / sums[k].n : null]));
  return { avg, moods, rated };
}

// ---------- CSV ----------

const CSV_HEAD = ['Tarih', 'Başlangıç', 'Bitiş', 'Ders', 'Dakika', 'Kaynak',
  'Genel (1-10)', 'Sıkılma (1-10)', 'Verim (1-10)', 'Ruh hali (1-5)', 'Ruh hali', 'Not'];

function cell(v) {
  let s = v == null ? '' : String(v);
  // Excel formül enjeksiyonuna karşı
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[";\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

// Noktalı virgülle ayrılmış, UTF-8 BOM'lu CSV (Türkçe Excel doğrudan açar; R'da read.csv2).
export function toCSV(state) {
  const names = new Map(state.courses.map((c) => [c.id, c.name]));
  const rows = [CSV_HEAD];
  const list = state.sessions.slice().sort((a, b) => a.segments[0].start - b.segments[0].start);
  for (const s of list) {
    const first = s.segments[0].start;
    const last = s.segments[s.segments.length - 1].end;
    const r = s.ratings || {};
    rows.push([
      T.toISODate(first), T.formatTime(first), T.formatTime(last), names.get(s.courseId) ?? '',
      Math.round(T.segmentsTotal(s.segments) / T.MINUTE),
      s.source === 'manual' ? 'manuel' : 'kronometre',
      r.overall ?? '', r.boredom ?? '', r.productivity ?? '',
      s.mood ?? '', s.mood ? MOODS[s.mood - 1] : '', s.note ?? '',
    ]);
  }
  return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
}

export function csvFileName(now = Date.now()) {
  return `ders-zamani-kayitlar-${T.toISODate(now)}.csv`;
}
