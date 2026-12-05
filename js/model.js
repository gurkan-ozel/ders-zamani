// Veri modeli, doğrulama, eski yedeklerin taşınması ve localStorage kaydı.
// Arayüzden bağımsızdır; DOM'a dokunmaz.

import { parseISODate, toISODate, parseHHMM, startOfDay, addDays, MINUTE, DAY_START_H } from './time.js';

export const SCHEMA_VERSION = 2;
export const STORAGE_KEY = 'dersZamani.v2';
export const CORRUPT_KEY = 'dersZamani.bozukKayit';
export const PREVIOUS_KEY = 'dersZamani.iceAktarmaOncesi';

export const PALETTE = ['#66836a', '#8aa37b', '#4f7c8a', '#7b6fa6', '#b5838d',
  '#c08552', '#d4a24c', '#9c6b4e', '#5b6c5d', '#474747'];

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const MIN_TS = Date.UTC(2000, 0, 1);
const MAX_TS = Date.UTC(2100, 0, 1);
const MAX_SEGMENT = 7 * 24 * 60 * MINUTE;
export const MAX_MANUAL_MIN = 23 * 60 + 59;
export const MAX_NAME = 40;
export const MAX_NOTE = 280;
export const MAX_GOAL_MIN = 7 * 24 * 60;
export const MAX_DAILY_GOAL_MIN = 24 * 60;
export const RATING_KEYS = ['overall', 'boredom', 'productivity'];
export const MOODS = ['😭', '😕', '😐', '🙂', '🤩'];
export const DEFAULT_STREAK_MIN = 30;

export class DataError extends Error {}

export function uid() {
  if (globalThis.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

export function cleanName(name) {
  if (typeof name !== 'string') return '';
  // kontrol karakterlerini at, boşlukları sadeleştir
  return name.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
}

export function defaultSemester(now) {
  const d = new Date(now);
  const y = d.getFullYear(), m = d.getMonth();
  if (m >= 8) return { start: `${y}-09-01`, end: `${y + 1}-01-31` };
  if (m === 0) return { start: `${y - 1}-09-01`, end: `${y}-01-31` };
  return { start: `${y}-02-01`, end: `${y}-06-30` };
}

// Dönemin varsayılan adı: başlangıç ayına göre "2026 Güz", "2027 Bahar", "2027 Yaz".
export function semesterName(start) {
  const t = parseISODate(start);
  if (t == null) return 'Dönem';
  const d = new Date(t);
  const y = d.getFullYear(), m = d.getMonth();
  if (m >= 8) return `${y} Güz`;
  if (m === 0) return `${y - 1} Güz`;
  if (m <= 4) return `${y} Bahar`;
  return `${y} Yaz`;
}

export function defaultState(now = Date.now()) {
  return {
    courses: [{ id: 'psyc100', name: 'PSYC 100', color: '#66836a' }],
    sessions: [],
    active: null,
    semester: defaultSemester(now),
    exams: [],
    semesters: [],
    settings: { streakMin: DEFAULT_STREAK_MIN },
  };
}

export function cleanNote(note) {
  if (typeof note !== 'string') return '';
  return note.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, MAX_NOTE);
}

const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

// Oturum değerlendirmesi: not, ruh hali (1–5) ve üç 1–10 ölçeği. Hepsi isteğe bağlı;
// boş alanlar kaydedilmez. target'a yazar (varsa eskilerini siler).
function applyReflection(target, r) {
  delete target.note; delete target.mood; delete target.ratings;
  if (!r || typeof r !== 'object') return;
  const note = cleanNote(r.note);
  if (note) target.note = note;
  if (isInt(r.mood, 1, MOODS.length)) target.mood = r.mood;
  if (r.ratings && typeof r.ratings === 'object') {
    const out = {};
    for (const k of RATING_KEYS) if (isInt(r.ratings[k], 1, 10)) out[k] = r.ratings[k];
    if (Object.keys(out).length) target.ratings = out;
  }
}

// ---------- Doğrulama / taşıma ----------

function validSegment(g) {
  return g && typeof g === 'object'
    && Number.isFinite(g.start) && Number.isFinite(g.end)
    && g.start >= MIN_TS && g.end <= MAX_TS
    && g.end > g.start && g.end - g.start <= MAX_SEGMENT;
}

function cleanSegments(list) {
  if (!Array.isArray(list)) return { segs: [], dropped: 0 };
  const segs = [];
  let dropped = 0;
  for (const g of list) {
    if (validSegment(g)) segs.push({ start: g.start, end: g.end });
    else dropped++;
  }
  segs.sort((a, b) => a.start - b.start);
  return { segs, dropped };
}

// Ham (yedekten ya da localStorage'dan gelen) veriyi doğrular ve v2 durumuna çevirir.
// Sürüm 1 (eski) yedeklerde "source" alanı yoktur: bunlar kronometre kaydı sayılır.
// Kurtarılamayan bir sorun varsa DataError fırlatır.
export function normalize(raw, now = Date.now()) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new DataError('Dosya bir Ders Zamanı yedeği gibi görünmüyor.');
  }
  if (raw.app !== undefined && raw.app !== 'ders-zamani') {
    throw new DataError('Bu dosya başka bir uygulamaya ait.');
  }
  if (raw.version !== undefined) {
    if (!Number.isInteger(raw.version) || raw.version < 1) {
      throw new DataError('Yedek sürümü okunamadı.');
    }
    if (raw.version > SCHEMA_VERSION) {
      throw new DataError('Bu yedek uygulamanın daha yeni bir sürümüyle alınmış. Önce uygulamayı güncelleyin.');
    }
  }
  if (!Array.isArray(raw.courses)) {
    throw new DataError('Yedekte ders listesi bulunamadı.');
  }
  if (raw.sessions !== undefined && !Array.isArray(raw.sessions)) {
    throw new DataError('Yedekteki oturum listesi bozuk.');
  }

  const warnings = [];
  const courses = [];
  const seenCourse = new Set();
  let usedColors = 0;
  for (const c of raw.courses) {
    if (!c || typeof c !== 'object') continue;
    const id = typeof c.id === 'string' && c.id.trim() && c.id.length <= 100 ? c.id : null;
    const name = cleanName(c.name);
    if (!id || !name || seenCourse.has(id)) continue;
    seenCourse.add(id);
    const color = typeof c.color === 'string' && COLOR_RE.test(c.color)
      ? c.color.toLowerCase() : PALETTE[usedColors % PALETTE.length];
    usedColors++;
    const course = { id, name, color };
    if (isInt(c.goalMin, 1, MAX_GOAL_MIN)) course.goalMin = c.goalMin;
    if (isInt(c.dailyGoalMin, 1, MAX_DAILY_GOAL_MIN)) course.dailyGoalMin = c.dailyGoalMin;
    courses.push(course);
  }
  const skippedCourses = raw.courses.length - courses.length;
  if (skippedCourses > 0) warnings.push(`${skippedCourses} geçersiz ders atlandı.`);
  if (courses.length === 0) {
    throw new DataError('Yedekte geçerli bir ders yok.');
  }

  const sessions = [];
  const seenSession = new Set();
  let skippedSessions = 0;
  let droppedSegments = 0;
  for (const s of raw.sessions || []) {
    if (!s || typeof s !== 'object' || !seenCourse.has(s.courseId)) { skippedSessions++; continue; }
    const { segs, dropped } = cleanSegments(s.segments);
    droppedSegments += dropped;
    if (segs.length === 0) { skippedSessions++; continue; }
    let id = typeof s.id === 'string' && s.id && s.id.length <= 100 ? s.id : uid();
    if (seenSession.has(id)) id = uid();
    seenSession.add(id);
    const source = s.source === 'manual' ? 'manual' : 'timer';
    const out = { id, courseId: s.courseId, source, segments: segs };
    if (Number.isFinite(s.createdAt)) out.createdAt = s.createdAt;
    if (source === 'manual' && typeof s.date === 'string' && parseISODate(s.date) != null) out.date = s.date;
    applyReflection(out, s);
    sessions.push(out);
  }
  if (skippedSessions > 0) warnings.push(`${skippedSessions} geçersiz oturum atlandı.`);
  if (droppedSegments > 0) warnings.push(`${droppedSegments} geçersiz zaman parçası atlandı.`);

  let active = null;
  if (raw.active && typeof raw.active === 'object') {
    const a = raw.active;
    if (seenCourse.has(a.courseId)) {
      const { segs } = cleanSegments(a.segments);
      let runningSince = null;
      if (Number.isFinite(a.runningSince) && a.runningSince >= MIN_TS) {
        if (a.runningSince <= now + MINUTE) runningSince = a.runningSince;
        else warnings.push('Gelecek tarihli çalışan kronometre durduruldu.');
      }
      active = { courseId: a.courseId, segments: segs, runningSince };
    } else {
      warnings.push('Aktif kronometrenin dersi bulunamadı; kronometre sıfırlandı.');
    }
  }

  let semester = defaultSemester(now);
  if (raw.semester && typeof raw.semester === 'object') {
    const s = parseISODate(raw.semester.start);
    const e = parseISODate(raw.semester.end);
    if (s != null && e != null && e >= s) {
      semester = { start: raw.semester.start, end: raw.semester.end };
      const n = cleanName(raw.semester.name);
      if (n) semester.name = n;
    } else warnings.push('Dönem tarihleri geçersizdi; varsayılan dönem kullanıldı.');
  }

  // Sınavlar (yoksa boş; silinen derse ait sınavlar atılır)
  const exams = [];
  const seenExam = new Set();
  for (const x of Array.isArray(raw.exams) ? raw.exams : []) {
    if (!x || typeof x !== 'object' || !seenCourse.has(x.courseId)) continue;
    if (parseISODate(x.date) == null) continue;
    const id = typeof x.id === 'string' && x.id && x.id.length <= 100 && !seenExam.has(x.id) ? x.id : uid();
    seenExam.add(id);
    exams.push({ id, courseId: x.courseId, title: cleanName(x.title) || 'Sınav', date: x.date });
  }
  exams.sort((a, b) => a.date.localeCompare(b.date));

  // Kaydedilmiş (geçmiş) dönemler
  const semesters = [];
  const seenSem = new Set();
  for (const x of Array.isArray(raw.semesters) ? raw.semesters : []) {
    if (!x || typeof x !== 'object') continue;
    const s = parseISODate(x.start), e = parseISODate(x.end);
    if (s == null || e == null || e < s) continue;
    const id = typeof x.id === 'string' && x.id && x.id.length <= 100 && !seenSem.has(x.id) ? x.id : uid();
    seenSem.add(id);
    semesters.push({ id, name: cleanName(x.name) || semesterName(x.start), start: x.start, end: x.end });
  }
  semesters.sort((a, b) => a.start.localeCompare(b.start));

  const settings = { streakMin: DEFAULT_STREAK_MIN };
  if (raw.settings && typeof raw.settings === 'object' && isInt(raw.settings.streakMin, 1, 24 * 60)) {
    settings.streakMin = raw.settings.streakMin;
  }

  sessions.sort((a, b) => a.segments[0].start - b.segments[0].start);
  return { state: { courses, sessions, active, semester, exams, semesters, settings }, warnings };
}

export function parseBackupText(text, now = Date.now()) {
  if (typeof text !== 'string' || !text.trim()) throw new DataError('Dosya boş.');
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new DataError('Dosya geçerli bir JSON değil; bozuk olabilir.');
  }
  return normalize(raw, now);
}

export function exportData(state, now = Date.now()) {
  return {
    app: 'ders-zamani',
    version: SCHEMA_VERSION,
    exportedAt: new Date(now).toISOString(),
    courses: state.courses.map((c) => ({ ...c })),
    sessions: state.sessions.map((s) => ({
      ...s,
      segments: s.segments.map((g) => ({ ...g })),
      ...(s.ratings ? { ratings: { ...s.ratings } } : {}),
    })),
    active: state.active
      ? { ...state.active, segments: state.active.segments.map((g) => ({ ...g })) }
      : null,
    semester: { ...state.semester },
    exams: (state.exams || []).map((x) => ({ ...x })),
    semesters: (state.semesters || []).map((x) => ({ ...x })),
    settings: { streakMin: DEFAULT_STREAK_MIN, ...(state.settings || {}) },
  };
}

export function backupFileName(now = Date.now()) {
  return `ders-zamani-yedek-${toISODate(now)}.json`;
}

// ---------- Kalıcı kayıt ----------

// Okuma: bozuk kayıt varsa üzerine yazmadan önce ayrı bir anahtara kopyalanır.
export function load(storage, now = Date.now()) {
  let text = null;
  try { text = storage.getItem(STORAGE_KEY); } catch { /* erişilemiyor */ }
  if (text == null) return { state: defaultState(now), warnings: [], fresh: true };
  try {
    const { state, warnings } = parseBackupText(text, now);
    return { state, warnings, fresh: false };
  } catch {
    try { storage.setItem(CORRUPT_KEY, text); } catch { /* yer yok */ }
    return {
      state: defaultState(now),
      warnings: ['Kayıtlı veriler okunamadı. Ham kopya ayrı saklandı; varsa yedeğinizi geri yükleyin.'],
      fresh: true,
    };
  }
}

export function save(storage, state) {
  storage.setItem(STORAGE_KEY, JSON.stringify(exportData(state)));
}

// ---------- Dersler ----------

export function addCourse(state, name, color) {
  const n = cleanName(name);
  if (!n) throw new DataError('Ders adı boş olamaz.');
  if (state.courses.some((c) => c.name.toLocaleLowerCase('tr') === n.toLocaleLowerCase('tr'))) {
    throw new DataError('Bu adda bir ders zaten var.');
  }
  const col = COLOR_RE.test(color || '') ? color.toLowerCase() : PALETTE[state.courses.length % PALETTE.length];
  const course = { id: uid(), name: n, color: col };
  state.courses.push(course);
  return course;
}

export function renameCourse(state, id, name) {
  const c = findCourse(state, id);
  const n = cleanName(name);
  if (!n) throw new DataError('Ders adı boş olamaz.');
  if (state.courses.some((o) => o.id !== id && o.name.toLocaleLowerCase('tr') === n.toLocaleLowerCase('tr'))) {
    throw new DataError('Bu adda bir ders zaten var.');
  }
  c.name = n;
}

export function setCourseColor(state, id, color) {
  if (!COLOR_RE.test(color || '')) throw new DataError('Geçersiz renk.');
  findCourse(state, id).color = color.toLowerCase();
}

export function deleteCourse(state, id) {
  findCourse(state, id);
  if (state.courses.length <= 1) throw new DataError('En az bir ders kalmalı.');
  const removed = state.sessions.filter((s) => s.courseId === id).length;
  state.courses = state.courses.filter((c) => c.id !== id);
  state.sessions = state.sessions.filter((s) => s.courseId !== id);
  state.exams = (state.exams || []).filter((x) => x.courseId !== id);
  if (state.active && state.active.courseId === id) state.active = null;
  return removed;
}

// Haftalık hedef (dakika). 0 ya da boş: hedef yok.
export function setCourseGoal(state, id, minutes) {
  const c = findCourse(state, id);
  const m = Number(minutes);
  if (!Number.isInteger(m) || m < 0 || m > MAX_GOAL_MIN) throw new DataError('Geçersiz hedef.');
  if (m === 0) delete c.goalMin;
  else c.goalMin = m;
}

// Ders bazında günlük hedef (dakika). 0: hedef yok. Seri hedefinden (settings.streakMin) ayrıdır.
export function setCourseDailyGoal(state, id, minutes) {
  const c = findCourse(state, id);
  const m = Number(minutes);
  if (!Number.isInteger(m) || m < 0 || m > MAX_DAILY_GOAL_MIN) throw new DataError('Geçersiz hedef.');
  if (m === 0) delete c.dailyGoalMin;
  else c.dailyGoalMin = m;
}

export function findCourse(state, id) {
  const c = state.courses.find((x) => x.id === id);
  if (!c) throw new DataError('Ders bulunamadı.');
  return c;
}

export function sessionCountFor(state, id) {
  return state.sessions.filter((s) => s.courseId === id).length;
}

// ---------- Kronometre ----------
// active = { courseId, segments: [{start,end}], runningSince: ms | null }
// Çalışırken runningSince dolu; duraklatınca açık parça kapatılıp segments'e eklenir.

export function startTimer(state, courseId, now) {
  if (state.active) throw new DataError('Zaten açık bir kronometre var.');
  findCourse(state, courseId);
  state.active = { courseId, segments: [], runningSince: now };
}

export function pauseTimer(state, now) {
  const a = state.active;
  if (!a || a.runningSince == null) return;
  if (now > a.runningSince) a.segments.push({ start: a.runningSince, end: now });
  a.runningSince = null;
}

export function resumeTimer(state, now) {
  const a = state.active;
  if (!a || a.runningSince != null) return;
  a.runningSince = now;
}

// Kronometreyi kapatır ve oturumu kaydeder. 1 saniyeden kısa oturumlar kaydedilmez.
export function finishTimer(state, now) {
  const a = state.active;
  if (!a) return null;
  pauseTimer(state, now);
  state.active = null;
  const segs = a.segments.filter((g) => g.end > g.start);
  const total = segs.reduce((t, g) => t + g.end - g.start, 0);
  if (total < 1000) return null;
  const session = { id: uid(), courseId: a.courseId, source: 'timer', segments: segs, createdAt: now };
  state.sessions.push(session);
  return session;
}

export function discardTimer(state) {
  state.active = null;
}

// ---------- Manuel kayıt ----------
// input = { courseId, date: 'YYYY-MM-DD', startTime?: 'HH:MM', hours, minutes }
// Başlangıç saati verilirse kayıt o saatte başlar. Verilmezse kayıt seçilen günün içinde kalacak
// şekilde yerleştirilir (bugünse "şimdi"de biter), böylece tamamı o güne yazılır.
function manualTiming(input, now) {
  const day = parseISODate(input.date);
  if (day == null) throw new DataError('Geçerli bir tarih seçin.');
  if (day > startOfDay(now)) throw new DataError('Gelecekteki bir tarihe kayıt eklenemez.');
  const h = Number(input.hours), m = Number(input.minutes);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || m < 0 || m > 59) {
    throw new DataError('Süreyi saat ve dakika olarak girin.');
  }
  const total = h * 60 + m;
  if (total <= 0) throw new DataError('Süre 0 dakika olamaz.');
  if (total > MAX_MANUAL_MIN) throw new DataError('Süre en fazla 23 saat 59 dakika olabilir.');
  const dur = total * MINUTE;
  const dayEnd = addDays(day, 1);

  let start;
  if (input.startTime) {
    const mins = parseHHMM(input.startTime);
    if (mins == null) throw new DataError('Başlangıç saati geçersiz.');
    const d = new Date(day);
    // 00:00–02:59 seçilen çalışma gününün gecesidir: takvimde ertesi gün
    if (mins < DAY_START_H * 60) d.setDate(d.getDate() + 1);
    d.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
    start = d.getTime();
  } else if (day === startOfDay(now)) {
    const end = Math.floor(now / MINUTE) * MINUTE;
    start = Math.max(day, end - dur);
  } else {
    const noon = new Date(day); noon.setHours(12, 0, 0, 0);
    start = Math.max(day, Math.min(noon.getTime(), dayEnd - dur));
  }
  if (start > now) throw new DataError('Gelecekteki bir saate kayıt eklenemez.');
  return { start, end: start + dur };
}

export function addManual(state, input, now) {
  findCourse(state, input.courseId);
  const seg = manualTiming(input, now);
  const session = {
    id: uid(), courseId: input.courseId, source: 'manual', date: input.date,
    segments: [seg], createdAt: now,
  };
  if (input.reflection) applyReflection(session, input.reflection);
  state.sessions.push(session);
  state.sessions.sort((a, b) => a.segments[0].start - b.segments[0].start);
  return session;
}

export function findSession(state, id) {
  const s = state.sessions.find((x) => x.id === id);
  if (!s) throw new DataError('Kayıt bulunamadı.');
  return s;
}

// Değerlendirmeyi (not, ruh hali, ölçekler) yazar; boş gelen alanlar silinir.
export function setReflection(state, id, reflection) {
  applyReflection(findSession(state, id), reflection);
}

// Kaydı düzenler. patch = { courseId?, timing?: { date, startTime, hours, minutes }, reflection? }
// timing verilirse oturum tek parçaya indirilir (kronometre parçaları birleşir).
export function updateSession(state, id, patch, now) {
  const s = findSession(state, id);
  if (patch.courseId !== undefined) findCourse(state, patch.courseId);
  const seg = patch.timing ? manualTiming(patch.timing, now) : null;
  if (patch.courseId !== undefined) s.courseId = patch.courseId;
  if (seg) {
    s.segments = [seg];
    if (s.source === 'manual') s.date = patch.timing.date;
  }
  if (patch.reflection !== undefined) applyReflection(s, patch.reflection);
  state.sessions.sort((a, b) => a.segments[0].start - b.segments[0].start);
  return s;
}

export function deleteSession(state, id) {
  const before = state.sessions.length;
  state.sessions = state.sessions.filter((s) => s.id !== id);
  return state.sessions.length < before;
}

// ---------- Dönem ----------

export function setSemester(state, start, end) {
  const s = parseISODate(start), e = parseISODate(end);
  if (s == null || e == null) throw new DataError('Geçerli tarihler seçin.');
  if (e < s) throw new DataError('Dönem bitişi başlangıçtan önce olamaz.');
  state.semester = { start, end };
}

// Dönem değiştirilirken eskisini "geçmiş dönemler"e ekler (aynı tarihli kayıt yoksa).
// Eklenen dönemi döndürür, eklenmediyse null.
export function archiveSemester(state, sem) {
  if (!sem || parseISODate(sem.start) == null || parseISODate(sem.end) == null) return null;
  state.semesters = state.semesters || [];
  if (state.semesters.some((x) => x.start === sem.start && x.end === sem.end)) return null;
  const item = { id: uid(), name: cleanName(sem.name) || semesterName(sem.start), start: sem.start, end: sem.end };
  state.semesters.push(item);
  state.semesters.sort((a, b) => a.start.localeCompare(b.start));
  return item;
}

export function addPastSemester(state, { name, start, end }) {
  const s = parseISODate(start), e = parseISODate(end);
  if (s == null || e == null) throw new DataError('Geçerli tarihler seçin.');
  if (e < s) throw new DataError('Dönem bitişi başlangıçtan önce olamaz.');
  const item = archiveSemester(state, { name, start, end });
  if (!item) throw new DataError('Bu tarihlerde bir dönem zaten kayıtlı.');
  return item;
}

export function deletePastSemester(state, id) {
  state.semesters = (state.semesters || []).filter((x) => x.id !== id);
}

// ---------- Sınavlar ----------

export function addExam(state, { courseId, title, date }) {
  findCourse(state, courseId);
  if (parseISODate(date) == null) throw new DataError('Geçerli bir sınav tarihi seçin.');
  const exam = { id: uid(), courseId, title: cleanName(title) || 'Sınav', date };
  state.exams = state.exams || [];
  state.exams.push(exam);
  state.exams.sort((a, b) => a.date.localeCompare(b.date));
  return exam;
}

export function deleteExam(state, id) {
  state.exams = (state.exams || []).filter((x) => x.id !== id);
}

export function setStreakMin(state, minutes) {
  const m = Number(minutes);
  if (!Number.isInteger(m) || m < 1 || m > 24 * 60) throw new DataError('Geçersiz süre.');
  state.settings = { ...(state.settings || {}), streakMin: m };
}
