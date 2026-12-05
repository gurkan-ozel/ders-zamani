// Zaman hesapları — arayüzden bağımsız, saf fonksiyonlar.
// Tüm hesaplar milisaniye cinsinden zaman damgaları (Date.now()) üzerinden yapılır.
// Gün/hafta/ay sınırları cihazın yerel saat dilimine göre hesaplanır (yaz saati dahil).
// 1.5.4: "çalışma günü" gece yarısı değil 03:00'te başlar; 00:00–02:59 arası bir önceki güne sayılır
// (gece geç saate kadar çalışma tek güne yazılsın). Kayıtlar zaman damgası olarak durduğu için veri değişmez.

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY_START_H = 3;

export function startOfDay(t) {
  const d = new Date(t);
  if (d.getHours() < DAY_START_H) d.setDate(d.getDate() - 1);
  d.setHours(DAY_START_H, 0, 0, 0);
  return d.getTime();
}

export function addDays(t, n) {
  const d = new Date(t);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

// Hafta pazartesi başlar.
export function startOfWeek(t) {
  const d = new Date(startOfDay(t));
  const fromMonday = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - fromMonday);
  return d.getTime();
}

export function startOfMonth(t) {
  const d = new Date(startOfDay(t));
  d.setDate(1);
  return d.getTime();
}

export function addMonths(t, n) {
  const d = new Date(t);
  d.setMonth(d.getMonth() + n);
  return d.getTime();
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// "2026-11-10" -> o çalışma gününün başlangıcı (yerel 03:00); geçersizse null.
export function parseISODate(s) {
  if (typeof s !== 'string') return null;
  const m = ISO_DATE.exec(s);
  if (!m) return null;
  const y = +m[1], mo = +m[2], da = +m[3];
  const d = new Date(y, mo - 1, da);
  if (d.getFullYear() !== y || d.getMonth() !== mo - 1 || d.getDate() !== da) return null;
  d.setHours(DAY_START_H, 0, 0, 0);
  return d.getTime();
}

// Zaman damgasının ait olduğu çalışma günü (01:30 → bir önceki tarih).
export function toISODate(t) {
  const d = new Date(startOfDay(t));
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// "14:30" -> 870 (dakika); geçersizse null.
export function parseHHMM(s) {
  if (typeof s !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const h = +m[1], mi = +m[2];
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

// Bir zaman aralığı: [start, end) — end hariç.
export function rangeFor(kind, now, semester) {
  switch (kind) {
    case 'today': {
      const s = startOfDay(now);
      return { start: s, end: addDays(s, 1) };
    }
    case 'week': {
      const s = startOfWeek(now);
      return { start: s, end: addDays(s, 7) };
    }
    case 'month': {
      const s = startOfMonth(now);
      return { start: s, end: addMonths(s, 1) };
    }
    case 'semester': {
      const s = parseISODate(semester && semester.start);
      const e = parseISODate(semester && semester.end);
      if (s == null || e == null || e < s) return { start: 0, end: 0 };
      return { start: s, end: addDays(e, 1) }; // bitiş günü dahil
    }
    default:
      throw new Error('Bilinmeyen aralık: ' + kind);
  }
}

// Bir parçanın aralık içinde kalan kısmı (ms). Aralık dışı kısımlar sayılmaz;
// gece yarısını aşan oturumlar böylece doğru güne/haftaya/aya bölünür.
export function overlap(seg, range) {
  const s = Math.max(seg.start, range.start);
  const e = Math.min(seg.end, range.end);
  return e > s ? e - s : 0;
}

export function segmentsTotal(segments) {
  let sum = 0;
  for (const g of segments) sum += Math.max(0, g.end - g.start);
  return sum;
}

export function segmentsInRange(segments, range) {
  let sum = 0;
  for (const g of segments) sum += overlap(g, range);
  return sum;
}

// Aktif kronometrenin o ana kadarki parçaları (çalışıyorsa açık parça "şimdi"de kapatılır).
// Duraklatılan aralıklar hiçbir parçada yer almadığı için toplama girmez.
export function activeSegments(active, now) {
  if (!active) return [];
  const segs = active.segments.slice();
  if (active.runningSince != null && now > active.runningSince) {
    segs.push({ start: active.runningSince, end: now });
  }
  return segs;
}

export function activeElapsed(active, now) {
  return segmentsTotal(activeSegments(active, now));
}

// Ders bazında toplamlar: Map(courseId -> ms)
export function totalsByCourse(sessions, range) {
  const map = new Map();
  for (const s of sessions) {
    const v = segmentsInRange(s.segments, range);
    if (v > 0) map.set(s.courseId, (map.get(s.courseId) || 0) + v);
  }
  return map;
}

// ---- Biçimlendirme ----

export function formatDuration(ms) {
  const totalMin = Math.floor(Math.max(0, ms) / MINUTE);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m} dk`;
  if (m === 0) return `${h} sa`;
  return `${h} sa ${m} dk`;
}

export function formatClock(ms) {
  const total = Math.floor(Math.max(0, ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const p = (n) => String(n).padStart(2, '0');
  return `${p(h)}:${p(m)}:${p(s)}`;
}

export function formatTime(t) {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz',
  'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const GUNLER = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];

export function formatDateLong(t) {
  const d = new Date(startOfDay(t));
  return `${d.getDate()} ${AYLAR[d.getMonth()]} ${d.getFullYear()}, ${GUNLER[d.getDay()]}`;
}

export function formatDayMonth(t) {
  const d = new Date(startOfDay(t));
  return `${d.getDate()} ${AYLAR[d.getMonth()]}`;
}

export function formatMonthYear(t) {
  const d = new Date(startOfDay(t));
  return `${AYLAR[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatRangeShort(range) {
  const a = new Date(startOfDay(range.start));
  const b = new Date(startOfDay(range.end - 1));
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) {
    if (a.getDate() === b.getDate()) return formatDayMonth(range.start);
    return `${a.getDate()}–${b.getDate()} ${AYLAR[a.getMonth()]}`;
  }
  const sameYear = a.getFullYear() === b.getFullYear();
  return `${formatDayMonth(range.start)}${sameYear ? '' : ' ' + a.getFullYear()} – ${formatDayMonth(range.end - 1)} ${b.getFullYear()}`;
}
