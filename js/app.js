// Arayüz katmanı. Veri değişiklikleri model.js, hesaplar time.js üzerinden yapılır.
// Kullanıcı verisi DOM'a yalnızca textContent ile yazılır (innerHTML kullanılmaz).

import * as M from './model.js';
import * as T from './time.js';
import * as I from './insights.js';
import { createSync } from './sync.js';
import * as C from './celebrate.js';
import * as Sound from './sound.js';
import * as FX from './fx.js';
import * as CD from './charts-data.js';
import * as Charts from './charts.js';
import * as Focus from './focus.js';
import * as Ambient from './ambient.js';

export const APP_VERSION = '1.5.5'; // sw.js içindeki VERSION ile aynı tutulmalı
const SELECTED_KEY = 'dersZamani.seciliDers';
// Yeni dersler için canlı, birbiriyle uyumlu renkler (beyaz zeminde ≥3:1). Eski renkler aynen korunur.
const UI_PALETTE = ['#0d9c8b', '#6a58e6', '#e0445a', '#3576dd', '#1d9a52',
  '#d9480f', '#c2255c', '#b07d00', '#7048e8', '#5c677d'];

let state;
let view = 'home';
let period = 'week';
let statsSem = 'current'; // İstatistik'te seçili dönem: 'current' ya da geçmiş dönemin id'si
let lastDay = T.startOfDay(Date.now());
let sync;
let animateNumbers = false; // İstatistik sekmesi açılınca kutucuklar bir kez sayarak dolar
let animateCharts = false;  // grafikler yalnızca sekme/dönem değişince canlanır (15 sn'lik yenilemede değil)

const $ = (sel) => document.querySelector(sel);
const now = () => Date.now();

// ---------- Küçük DOM yardımcıları ----------

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'style') Object.assign(node.style, v);
    else if (k === 'vars') for (const [n, val] of Object.entries(v)) node.style.setProperty(n, val);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, String(v));
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

function safeColor(c) {
  return /^#[0-9a-f]{6}$/i.test(c) ? c : '#66836a';
}

function dot(color) {
  return el('span', { class: 'dot', style: { background: safeColor(color) } });
}

let toastTimer, toastOutTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('out');
  // animasyonu yeniden başlat
  if (!t.hidden) { t.hidden = true; void t.offsetWidth; }
  t.hidden = false;
  clearTimeout(toastTimer);
  clearTimeout(toastOutTimer);
  toastTimer = setTimeout(() => {
    t.classList.add('out');
    toastOutTimer = setTimeout(() => { t.hidden = true; t.classList.remove('out'); }, FX.reducedMotion() ? 0 : 220);
  }, 2800);
}

// ---------- Kutlama kayıtları (eşitlenmez; yalnızca bu cihaz) ----------

let fired = new Set();

function loadFired() {
  let text = null;
  try { text = localStorage.getItem(C.FIRED_KEY); } catch { /* yok */ }
  const keys = C.parseFired(text);
  fired = new Set(keys || []);
  return keys === null;
}

function saveFired() {
  try { localStorage.setItem(C.FIRED_KEY, C.serializeFired(C.prune([...fired], now()))); } catch { /* yer yok */ }
}

// Şu an kazanılmış her şeyi "kutlandı" say (ilk açılış, senkron, içe aktarma: geçmiş veri için kutlama yok).
function markSilently() {
  const list = C.pending(C.earned(state, now()), fired);
  if (!list.length) return;
  for (const x of list) fired.add(x.key);
  saveFired();
}

// ---------- Kalıcılık ----------

// celebrate: true yalnızca kullanıcının oturum eklediği/düzenlediği/bitirdiği işlemlerde.
// Dönüş: yeni (henüz kutlanmamış) başarıların listesi.
function commit({ celebrate = false } = {}) {
  try {
    M.save(localStorage, state);
  } catch {
    toast('Kaydedilemedi: cihaz depolama alanı dolu olabilir.');
  }
  const fresh = C.pending(C.earned(state, now()), fired);
  if (fresh.length) {
    for (const x of fresh) fired.add(x.key);
    saveFired();
  }
  renderAll();
  sync.schedule();
  return celebrate ? fresh : [];
}

// Buluttan gelen birleşik durumu uygular (bulut senkronu çağırır).
function applySynced(next) {
  state = next;
  try { M.save(localStorage, state); } catch { /* yer yok */ }
  markSilently();
  renderAll();
}

function reloadFromStorage() {
  const r = M.load(localStorage, now());
  state = r.state;
  markSilently();
  return r;
}

function getSelectedCourse() {
  if (state.active) return state.active.courseId;
  let id = null;
  try { id = localStorage.getItem(SELECTED_KEY); } catch { /* yok */ }
  return state.courses.some((c) => c.id === id) ? id : state.courses[0].id;
}

function setSelectedCourse(id) {
  try { localStorage.setItem(SELECTED_KEY, id); } catch { /* yok */ }
}

function courseById(id) {
  return state.courses.find((c) => c.id === id);
}

// Kaydedilmiş oturumlar + o an açık kronometre (istatistiklere canlı yansısın diye).
function sessionsWithActive(t) {
  if (!state.active) return state.sessions;
  const segs = T.activeSegments(state.active, t);
  if (!segs.length) return state.sessions;
  return state.sessions.concat([{ courseId: state.active.courseId, segments: segs }]);
}

// ---------- Ortak çubuk grafik ----------

function renderBars(container, totals, { includeZero = false, emptyText = '' } = {}) {
  container.replaceChildren();
  const sum = [...totals.values()].reduce((a, b) => a + b, 0);
  const rows = state.courses
    .map((c) => ({ c, v: totals.get(c.id) || 0 }))
    .filter((r) => includeZero || r.v >= T.MINUTE)
    .sort((a, b) => b.v - a.v);
  if (sum === 0 && !includeZero) {
    if (emptyText) container.append(el('p', { class: 'empty', text: emptyText }));
    return;
  }
  const max = Math.max(1, ...rows.map((r) => r.v));
  for (const { c, v } of rows) {
    const pct = sum > 0 ? Math.round((v / sum) * 100) : 0;
    const fill = el('div', { class: 'bar-fill', style: { width: `${(v / max) * 100}%`, background: safeColor(c.color) } });
    container.append(
      el('div', { class: 'bar-row' + (v === 0 ? ' zero' : '') },
        el('div', { class: 'bar-head' },
          el('span', { class: 'bar-name' }, dot(c.color), el('span', { text: c.name })),
          el('span', { class: 'bar-val', text: v > 0 ? `${T.formatDuration(v)} · %${pct}` : '0 dk' })),
        el('div', { class: 'bar-track' }, fill)),
    );
  }
  if (sum === 0 && emptyText) container.append(el('p', { class: 'empty', text: emptyText }));
}

// ---------- Ana sayfa ----------

function renderTimerSelect() {
  const sel = $('#timer-course');
  const current = getSelectedCourse();
  sel.replaceChildren(...state.courses.map((c) => el('option', { value: c.id, text: c.name })));
  sel.value = current;
  sel.disabled = !!state.active;
  renderCoursePicker(current);
}

// Kronometre kartındaki renkli ders çipleri (gizli #timer-course ile eşlenik).
function renderCoursePicker(current) {
  const box = $('#course-picker');
  const locked = !!state.active;
  box.replaceChildren(...state.courses.map((c) => el('button', {
    type: 'button', class: 'cchip', role: 'radio', 'data-pick': c.id,
    'aria-checked': c.id === current ? 'true' : 'false',
    disabled: locked && c.id !== current,
    vars: { '--c': safeColor(c.color) },
  }, dot(c.color), el('span', { text: c.name }))));
  box.classList.toggle('fits', state.courses.length <= 3);
  const on = box.querySelector('[aria-checked="true"]');
  if (on && box.scrollWidth > box.clientWidth) {
    box.scrollLeft = Math.max(0, on.offsetLeft - 16);
  }
}

function pickCourse(id) {
  if (state.active) {
    if (state.active.courseId !== id) toast('Ders değiştirmek için önce kronometreyi bitirin.');
    return;
  }
  if (id === getSelectedCourse()) return;
  Sound.play('tap');
  setSelectedCourse(id);
  renderHome();
}

const ICONS = {
  play: 'M8 5.5v13a1 1 0 0 0 1.5.86l10.6-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z',
  pause: 'M7 5h3.2v14H7zM13.8 5H17v14h-3.2z',
  check: 'M9.5 16.2 5.3 12l-1.8 1.8 6 6 11-11-1.8-1.8z',
};

function iconBtn(cls, act, text, icon) {
  return el('button', { type: 'button', class: `${cls} btn-ico`, 'data-act': act },
    icon ? FX.svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' }, FX.svg('path', { d: ICONS[icon] })) : null,
    text);
}

// Saat: iki nokta üst üste sıkılaştırılır; metin içeriği yine "00:00:00".
function setClock(text) {
  const c = $('#clock');
  if (c.dataset.v === text) return;
  c.dataset.v = text;
  const parts = text.split(':');
  c.replaceChildren(...parts.flatMap((p, i) => (i ? [el('span', { class: 'colon', text: ':' }), p] : [p])));
}

function streakMinutes() {
  return state.settings?.streakMin ?? M.DEFAULT_STREAK_MIN;
}

function renderTimer() {
  const t = now();
  const a = state.active;
  const card = $('#timer-card');
  const running = !!(a && a.runningSince != null);
  card.classList.toggle('running', running);
  card.classList.toggle('paused', !!a && !running);
  setClock(T.formatClock(T.activeElapsed(a, t)));
  const status = $('#timer-status');
  if (!a) status.textContent = 'Hazır';
  else if (running) status.textContent = `Çalışılıyor · ${courseById(a.courseId)?.name ?? ''}`;
  else status.textContent = `Duraklatıldı · ${courseById(a.courseId)?.name ?? ''}`;
  renderRing(t);
  Focus.refresh();

  const box = $('#timer-actions');
  const mode = !a ? 'idle' : running ? 'running' : 'paused';
  if (box.dataset.mode === mode) return;
  box.dataset.mode = mode;
  box.replaceChildren();
  if (mode === 'idle') {
    box.append(iconBtn('primary-btn', 'start', 'Başlat', 'play'));
  } else if (mode === 'running') {
    box.append(
      iconBtn('secondary-btn', 'pause', 'Duraklat', 'pause'),
      iconBtn('primary-btn', 'finish', 'Bitir ve Kaydet', 'check'));
  } else {
    box.append(
      iconBtn('primary-btn', 'resume', 'Devam Et', 'play'),
      iconBtn('secondary-btn', 'finish', 'Bitir ve Kaydet', 'check'),
      el('button', { type: 'button', class: 'link-btn', 'data-act': 'discard', text: 'Kaydetmeden sıfırla' }));
  }
}

// Günlük hedef halkası: bugünün toplamı / seri süresi. Hedef aşılınca mor "bonus" tur.
const RING_C = 2 * Math.PI * 104;
let ringWasComplete = null;
let ringLap = null;
// Halkanın hedefi: seçili (ya da çalışan) dersin günlük hedefi varsa o ders; yoksa seri hedefi (tüm dersler).
function ringGoal(t) {
  const all = sessionsWithActive(t);
  const todayTotals = T.totalsByCourse(all, T.rangeFor('today', t));
  const c = courseById(getSelectedCourse());
  if (c && c.dailyGoalMin) {
    return { course: c, goalMin: c.dailyGoalMin, today: todayTotals.get(c.id) || 0, all };
  }
  return { course: null, goalMin: streakMinutes(), today: [...todayTotals.values()].reduce((x, y) => x + y, 0), all };
}

const fmtMin = (m) => T.formatDuration(m * T.MINUTE);

function renderRing(t) {
  const rg = ringGoal(t);
  const { today, goalMin, course } = rg;
  const goal = goalMin * T.MINUTE;
  const k = goal > 0 ? today / goal : 0;
  // Hedef aşılınca halka "tur" atar: her tur farklı renkte (Apple Watch halkaları gibi)
  const lap = Math.floor(k);
  const frac = k - lap;
  const wrap = $('#ring-wrap');
  const complete = k >= 1;
  const LAPS = ['var(--good)', 'var(--pencil)', 'var(--flame)', 'var(--confetti-2)'];
  if (ringLap != null && lap !== ringLap) { wrap.classList.add('nofx'); requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.remove('nofx'))); }
  ringLap = lap;
  $('#ring-fill').style.strokeDashoffset = String(complete ? 0 : RING_C * (1 - k));
  $('#ring-bonus').style.strokeDashoffset = String(complete ? RING_C * (1 - frac) : RING_C);
  wrap.style.setProperty('--base', LAPS[Math.max(0, lap - 1) % LAPS.length]);
  wrap.style.setProperty('--lap', LAPS[lap % LAPS.length]);
  $('#ring-knob').style.transform = `rotate(${(complete ? frac : k) * 360}deg)`;
  wrap.classList.toggle('empty', today < T.MINUTE);
  wrap.classList.toggle('complete', complete);
  const bonus = k - 1;
  const mins = Math.floor(today / T.MINUTE);
  if (course) {
    // Ders hedefi: seri (30 dk vb.) arka planda ayrıca izlenir, burada küçük bir notla gösterilir
    const st = I.streak(rg.all, t, streakMinutes());
    $('#ring-label').textContent = `${course.name} · ${T.formatDuration(today)} / ${fmtMin(goalMin)}`;
    $('#ring-sub').textContent = (complete
      ? (bonus > 0 ? `Ders hedefi tamam · +${fmtMin(mins - goalMin)}` : 'Ders hedefi tamam ✓')
      : `Hedefe ${fmtMin(goalMin - mins)} kaldı`) + (st.todayDone ? ' · seri ✓' : '');
  } else {
    $('#ring-label').textContent = `Bugün ${mins} / ${goalMin} dk`;
    $('#ring-sub').textContent = complete
      ? (bonus > 0 ? `Hedef tamam · +${mins - goalMin} dk bonus` : 'Günlük hedef tamam ✓')
      : `Seriye ${goalMin - mins} dk kaldı`;
  }
  wrap.dataset.goal = course ? 'course' : 'streak';
  // Kronometre çalışırken hedef geçildiyse küçük bir kutlama (tam ekran değil; bitirince gelir)
  if (ringWasComplete === false && complete && state.active && !course
    && !I.streak(state.sessions, t, goalMin).todayDone) {
    wrap.classList.remove('pop'); void wrap.offsetWidth; wrap.classList.add('pop');
    Sound.play('ding');
    Sound.buzz(30);
    const chip = $('#streak-chip');
    chip.classList.remove('ignite'); void chip.offsetWidth; chip.classList.add('ignite');
    toast('Günlük hedef tamam! Bitirince serin işlenecek 🔥');
  }
  if (ringWasComplete === false && complete && state.active && course) {
    wrap.classList.remove('pop'); void wrap.offsetWidth; wrap.classList.add('pop');
    Sound.play('ding');
    Sound.buzz(30);
    toast(`${course.name}: günlük hedef tamam! 🎯`);
  }
  if (ringCourse !== (course ? course.id : null)) { ringCourse = course ? course.id : null; ringWasComplete = null; }
  else ringWasComplete = complete;
}
let ringCourse = null;

function renderHomeNumbers() {
  const t = now();
  const all = sessionsWithActive(t);
  const today = T.rangeFor('today', t);
  const week = T.rangeFor('week', t);
  const todayTotals = T.totalsByCourse(all, today);
  const weekTotals = T.totalsByCourse(all, week);
  const sum = [...todayTotals.values()].reduce((a, b) => a + b, 0);
  $('#today-total').textContent = T.formatDuration(sum);
  renderBars($('#today-bars'), todayTotals, {
    emptyText: 'Bugün henüz kayıt yok. Kronometreyi başlat ya da çalışma ekle.',
  });

  const selected = getSelectedCourse();
  const box = $('#course-cards');
  box.replaceChildren(...state.courses.map((c) => el('button', {
    type: 'button',
    class: 'course-card' + (c.id === selected ? ' selected' : ''),
    'data-course': c.id,
    'aria-pressed': c.id === selected ? 'true' : 'false',
    vars: { '--c': safeColor(c.color) },
  },
  el('span', { class: 'cc-name', text: c.name }),
  el('span', { class: 'cc-line' }, 'Bugün', el('b', { text: T.formatDuration(todayTotals.get(c.id) || 0) })),
  el('span', { class: 'cc-line' }, 'Bu hafta', el('b', { text: T.formatDuration(weekTotals.get(c.id) || 0) })),
  c.dailyGoalMin ? goalProgress(todayTotals.get(c.id) || 0, c.dailyGoalMin, 'Bugün') : null,
  c.goalMin ? goalProgress(weekTotals.get(c.id) || 0, c.goalMin, 'Hafta') : null)));

  renderStreak(t, all);
  renderExamCard(t, weekTotals);
}

function goalProgress(ms, goalMin, label) {
  const goal = goalMin * T.MINUTE;
  const pct = Math.min(100, Math.round((ms / goal) * 100));
  const done = ms >= goal;
  const daily = label === 'Bugün';
  return el('span', { class: 'cc-goal' + (done ? ' done' : '') + (daily ? ' daily' : ''), [daily ? 'data-daily-goal' : 'data-goal']: '' },
    el('span', { class: 'cc-goal-track' }, el('span', { class: 'cc-goal-fill', style: { width: `${pct}%` } })),
    el('span', { class: 'cc-goal-text', text: done
      ? `🎯 ${label} tamam · ${T.formatDuration(goal)}`
      : `${label} %${pct} · ${T.formatDuration(ms)} / ${T.formatDuration(goal)}` }));
}

// Seri düğmesi: alev (sönük/yanan) + sayı. Yapı bir kez kurulur, her saniye yalnızca güncellenir.
function renderStreak(t, all) {
  const chip = $('#streak-chip');
  const minMin = streakMinutes();
  const st = I.streak(all, t, minMin);
  chip.hidden = false;
  if (!chip.firstChild) chip.append(FX.flame({ size: 26 }), el('span', { class: 'sc-num' }));
  const fl = chip.querySelector('.flame');
  fl.classList.toggle('lit', st.todayDone);
  chip.classList.toggle('done', st.todayDone);
  chip.querySelector('.sc-num').textContent = String(st.current);
  const todayMin = Math.floor([...T.totalsByCourse(all, T.rangeFor('today', t)).values()].reduce((a, b) => a + b, 0) / T.MINUTE);
  chip.setAttribute('aria-label', `Seri: ${st.current} gün. ${st.todayDone ? 'Bugün tamam.' : `Bugün ${todayMin}/${minMin} dk.`} Ayrıntılar`);
  chip.dataset.best = st.best;
  chip.dataset.current = st.current;
  chip.dataset.rest = st.restUsed ? '1' : '';
}

function renderExamCard(t, weekTotals) {
  const list = I.upcomingExams(state.exams, t);
  $('#exam-card').hidden = list.length === 0;
  $('#exam-list').replaceChildren(...list.map((x) => {
    const c = courseById(x.courseId);
    const when = x.days === 0 ? 'Bugün!' : x.days === 1 ? 'Yarın' : `${x.days} gün`;
    return el('div', { class: 'exam-item' + (x.days <= 3 ? ' soon' : ''), 'data-exam': x.id },
      dot(c?.color),
      el('div', { class: 'exam-main' },
        el('div', { class: 'exam-title', text: `${c?.name ?? 'Ders'} · ${x.title}` }),
        el('div', { class: 'muted small', text: `${T.formatDayMonth(T.parseISODate(x.date))} · bu hafta ${T.formatDuration(weekTotals.get(x.courseId) || 0)} çalıştın` })),
      el('b', { class: 'exam-days', text: when }));
  }));
}

function renderHome() {
  $('#today-label').textContent = T.formatDateLong(now());
  renderTimerSelect();
  $('#timer-actions').dataset.mode = '';
  renderTimer();
  renderHomeNumbers();
}

// ---------- İstatistik ----------

const PERIODS = [
  ['today', 'Bugün'], ['week', 'Bu hafta'], ['month', 'Bu ay'], ['semester', 'Bu dönem'],
];

function rangeLabel(kind, range) {
  if (kind === 'month') return T.formatMonthYear(range.start);
  if (range.end <= range.start) return 'Dönem tarihleri ayarlanmadı';
  return T.formatRangeShort(range);
}

// İstatistikte seçili dönem (geçmiş dönem silinmişse mevcut döneme döner).
function selectedSemester() {
  if (statsSem !== 'current') {
    const s = (state.semesters || []).find((x) => x.id === statsSem);
    if (s) return s;
    statsSem = 'current';
  }
  return state.semester;
}

function currentSemesterName() {
  return state.semester.name || M.semesterName(state.semester.start);
}

// Bugünün oturumları (açık kronometre "sürüyor" olarak), başlangıca göre.
function todaySessionList(t) {
  const range = T.rangeFor('today', t);
  const out = [];
  const add = (s, live) => {
    const ms = T.segmentsInRange(s.segments, range);
    if (ms <= 0) return;
    const inDay = s.segments.filter((g) => T.overlap(g, range) > 0);
    out.push({ courseId: s.courseId, start: Math.max(inDay[0].start, range.start), end: Math.min(inDay[inDay.length - 1].end, range.end), ms, live });
  };
  for (const s of state.sessions) add(s, false);
  if (state.active) add({ courseId: state.active.courseId, segments: T.activeSegments(state.active, t) }, true);
  return out.sort((x, y) => x.start - y.start);
}

// ---------- Odak modu verisi ----------
const AY_KISA = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const GUN_KISA = ['Pz', 'Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct'];
const shortName = (n) => { const w = String(n || '').trim().split(/\s+/)[0] || ''; return w.length > 9 ? w.slice(0, 8) + '…' : w; };

function focusData(t = now()) {
  const a = state.active;
  if (!a) return { active: false };
  const running = a.runningSince != null;
  const all = sessionsWithActive(t);
  const fc = courseById(a.courseId);
  // Çalışılan dersin günlük hedefi varsa sahne o derse göre dolar
  const goalMin = fc?.dailyGoalMin || streakMinutes();
  const snap = CD.focusSnapshot(fc?.dailyGoalMin ? all.filter((x) => x.courseId === fc.id) : all, t, goalMin);
  const c = courseById(a.courseId);
  const color = safeColor(c?.color);
  const elapsed = T.activeElapsed(a, t);
  const clock = T.formatClock(elapsed);
  const d = new Date(t);
  return {
    active: true, running, color, courseName: c?.name ?? 'Ders',
    colors: [color, ...state.courses.filter((x) => x.id !== a.courseId).map((x) => safeColor(x.color))],
    clock, lcd: elapsed < T.HOUR ? clock.slice(3) : clock.replace(/^0/, ''),
    progress: snap.progress, total: snap.total, goal: snap.goal,
    todayText: T.formatDuration(snap.total), goalText: T.formatDuration(snap.goal),
    layers: snap.layers.map((l) => ({ color: safeColor(courseById(l.courseId)?.color), name: shortName(courseById(l.courseId)?.name ?? 'Ders'), ms: l.ms })),
    dateTag: `${d.getDate()} ${AY_KISA[d.getMonth()]} · ${GUN_KISA[d.getDay()]}`,
  };
}

function renderStats() {
  const t = now();
  const all = sessionsWithActive(t);
  const sem = selectedSemester();
  const tiles = $('#stat-tiles');
  const countIn = animateNumbers;
  animateNumbers = false;
  tiles.replaceChildren(...PERIODS.map(([k, label]) => {
    const r = T.rangeFor(k, t, k === 'semester' ? sem : state.semester);
    const total = [...T.totalsByCourse(all, r).values()].reduce((a, b) => a + b, 0);
    const val = el('div', { class: 't-val', text: T.formatDuration(total) });
    if (countIn && total >= T.MINUTE) {
      FX.countUp(val, total, { dur: 900, format: (v) => T.formatDuration(v) });
    }
    return el('div', { class: 'tile', 'data-tile': k },
      el('div', { class: 't-label', text: label }),
      val,
      el('div', { class: 't-range', text: rangeLabel(k, r) }));
  }));
  const tabs = [...document.querySelectorAll('#period-tabs button')];
  tabs.forEach((b, i) => {
    const on = b.dataset.period === period;
    b.setAttribute('aria-selected', on ? 'true' : 'false');
    if (on) $('#seg-thumb').style.transform = `translateX(${i * 100}%)`;
  });
  const semSel = $('#stats-sem');
  const past = state.semesters || [];
  semSel.hidden = period !== 'semester' || past.length === 0;
  if (!semSel.hidden) {
    semSel.replaceChildren(
      el('option', { value: 'current', text: `${currentSemesterName()} (şimdiki)` }),
      ...past.slice().reverse().map((x) => el('option', { value: x.id, text: x.name })));
    semSel.value = statsSem;
  }
  const r = T.rangeFor(period, t, sem);
  const anim = animateCharts && !FX.reducedMotion();
  animateCharts = false;
  const a = state.active;
  Charts.renderPeriod($('#period-chart'), $('#period-extra'), {
    period, now: t, sessions: all, courses: state.courses,
    colorOf: (id) => safeColor(courseById(id)?.color),
    nameOf: (id) => courseById(id)?.name ?? 'Silinmiş ders',
    goal: streakMinutes() * T.MINUTE,
    running: !!(a && a.runningSince != null),
    activeColor: safeColor(courseById(a?.courseId)?.color),
    semRange: T.rangeFor('semester', t, sem),
    semName: sem === state.semester ? currentSemesterName() : sem.name,
    exams: state.exams || [],
    todaySessions: period === 'today' ? todaySessionList(t) : [],
    animate: anim,
  });
  const totals = T.totalsByCourse(all, r);
  $('#share-range').textContent = rangeLabel(period, r);
  renderBars($('#period-bars'), totals, {
    includeZero: true,
    emptyText: 'Bu aralıkta kayıt yok.',
  });
  const donutBox = $('#share-donut');
  const share = period === 'semester' ? CD.courseShare(totals) : [];
  donutBox.hidden = !share.length;
  if (share.length) {
    const top = share[0], sum = I.semesterSummary(all, sem, t);
    Charts.donut(donutBox, share.map((x) => ({ ...x, name: courseById(x.courseId)?.name ?? 'Ders' })),
      share.reduce((acc, x) => acc + x.ms, 0), {
        colorOf: (id) => safeColor(courseById(id)?.color), animate: anim,
        side: [
          el('small', { text: 'En çok çalışılan' }),
          el('b', { class: 'donut-top', vars: { '--cc': safeColor(courseById(top.courseId)?.color) } }, el('i'), el('span', { text: courseById(top.courseId)?.name ?? 'Ders' })),
          el('span', { class: 'muted', text: `%${top.pct} · ${T.formatDuration(top.ms)}` }),
          el('small', { text: 'Haftalık ortalama' }),
          el('b', { text: T.formatDuration(sum.weeklyAvg) }),
        ],
      });
  }
  renderReflectionStats(r);
  renderTrend(t, all);
  renderHeatmap(t, all, sem);
  renderCompare(t, all);
}

const RATING_LABELS = { overall: 'Genel', boredom: 'Sıkılma', productivity: 'Verim' };

function renderReflectionStats(range) {
  const box = $('#reflect-stats');
  const st = I.reflectionStats(state.sessions, range);
  $('#reflect-range').textContent = `${PERIODS.find(([k]) => k === period)[1]} · ${st.rated} değerlendirilmiş oturum`;
  if (!st.rated) {
    box.replaceChildren(el('p', { class: 'empty', text: 'Bu aralıkta değerlendirme yok. Oturumu bitirirken ya da Günlük’te kayda dokunarak ekleyebilirsin.' }));
    return;
  }
  box.replaceChildren(
    el('div', { class: 'rating-avgs' }, M.RATING_KEYS.map((k) => el('div', { class: 'rating-avg', 'data-rating-avg': k },
      el('span', { class: 'muted small', text: RATING_LABELS[k] }),
      el('b', { text: st.avg[k] == null ? '–' : `${st.avg[k].toFixed(1).replace('.', ',')}/10` })))),
    el('div', { class: 'mood-dist' }, M.MOODS.map((m, i) => el('span', { class: 'mood-count' + (st.moods[i] ? '' : ' zero') },
      el('span', { class: 'mood-emoji', text: m }), el('b', { text: String(st.moods[i]) })))));
}

function renderTrend(t, all) {
  const box = $('#trend');
  const weeks = I.weeklyTrend(all, t, 12);
  const max = Math.max(T.HOUR, ...weeks.map((w) => w.total));
  const nonzero = weeks.filter((w) => w.total > 0);
  const avg = nonzero.length ? weeks.reduce((a, w) => a + w.total, 0) / weeks.length : 0;
  const cols = weeks.map((w, i) => {
    const parts = state.courses
      .filter((c) => (w.totals.get(c.id) || 0) > 0)
      .map((c) => el('span', {
        class: 'trend-part',
        style: { height: `${((w.totals.get(c.id) || 0) / max) * 100}%`, background: safeColor(c.color) },
      }));
    const label = i === weeks.length - 1 ? 'Bu' : i % 3 === (weeks.length - 1) % 3 ? T.formatDayMonth(w.start).replace(/ (\S{3})\S*/, ' $1') : '';
    return el('button', {
      type: 'button', class: 'trend-col' + (i === weeks.length - 1 ? ' current' : ''), vars: { '--i': i },
      'aria-label': `${T.formatDayMonth(w.start)} haftası: ${T.formatDuration(w.total)}`,
      onclick: () => toast(`${T.formatRangeShort({ start: w.start, end: T.addDays(w.start, 7) })}: ${T.formatDuration(w.total)}`),
    },
    el('span', { class: 'trend-stack' }, parts),
    el('span', { class: 'trend-label', text: label }));
  });
  box.replaceChildren(
    el('div', { class: 'trend-cols' }, cols),
    el('p', { class: 'muted small', text: nonzero.length ? `Haftalık ortalama ${T.formatDuration(avg)} · en yüksek ${T.formatDuration(Math.max(...weeks.map((w) => w.total)))}` : 'Son 12 haftada kayıt yok.' }));
}

// Isı haritası: sütunlar hafta (pzt–paz), renk yoğunluğu o günün toplam süresi.
const HEAT_LEVELS = [0, 1, 30, 60, 120, 240]; // dakika eşikleri
function heatLevel(ms) {
  const m = ms / T.MINUTE;
  let lvl = 0;
  for (let i = 1; i < HEAT_LEVELS.length; i++) if (m >= HEAT_LEVELS[i]) lvl = i;
  return lvl;
}

function renderHeatmap(t, all, sem) {
  const box = $('#heatmap');
  const r = T.rangeFor('semester', t, sem);
  const today = T.startOfDay(t);
  if (r.end <= r.start) { box.replaceChildren(el('p', { class: 'empty', text: 'Dönem tarihleri ayarlanmadı.' })); return; }
  const lastDay = Math.min(T.addDays(r.end, -1), today);
  let first = T.startOfWeek(r.start);
  const MAX_WEEKS = 26;
  const lastWeek = T.startOfWeek(lastDay);
  if ((lastWeek - first) / (7 * 24 * T.HOUR) >= MAX_WEEKS) first = T.addDays(lastWeek, -7 * (MAX_WEEKS - 1));
  const totals = I.dailyTotals(all, first, T.addDays(lastWeek, 7));
  $('#heatmap-range').textContent = `${sem === state.semester ? currentSemesterName() : sem.name} · ${T.formatRangeShort(r)}`;
  const cols = [];
  const nWeeks = Math.round((lastWeek - first) / (7 * 24 * T.HOUR)) + 1;
  for (let w = first; w <= lastWeek; w = T.addDays(w, 7)) {
    const cells = [];
    for (let d = 0; d < 7; d++) {
      const day = T.addDays(w, d);
      const inRange = day >= r.start && day < r.end && day <= today;
      const v = totals.get(day) || 0;
      cells.push(el('span', {
        class: `heat-cell l${inRange ? heatLevel(v) : 0}` + (inRange ? '' : ' out') + (day === today ? ' today' : ''),
        'data-day': T.toISODate(day),
        title: `${T.formatDayMonth(day)}: ${T.formatDuration(v)}`,
        onclick: inRange ? () => toast(`${T.formatDateLong(day)}: ${T.formatDuration(v)}`) : null,
      }));
    }
    cols.push(el('div', { class: 'heat-col', vars: { '--i': Math.max(0, cols.length - nWeeks + 14) } }, cells));
  }
  const legend = el('div', { class: 'heat-legend muted small' }, 'Az',
    [0, 1, 2, 3, 4, 5].map((l) => el('span', { class: `heat-cell l${l}` })), 'Çok');
  box.replaceChildren(
    el('div', { class: 'heatmap' },
      el('div', { class: 'heat-days muted' }, ['Pt', '', 'Ça', '', 'Cu', '', 'Pz'].map((d) => el('span', { text: d }))),
      el('div', { class: 'heat-grid' }, cols)),
    legend);
  const grid = box.querySelector('.heat-grid');
  grid.scrollLeft = grid.scrollWidth;
}

function renderCompare(t, all) {
  const past = state.semesters || [];
  $('#compare-card').hidden = past.length === 0;
  if (!past.length) return;
  const list = [
    ...past.map((x) => ({ name: x.name, sem: x })),
    { name: `${currentSemesterName()} (şimdiki)`, sem: state.semester },
  ].filter((x) => !(x.sem !== state.semester && x.sem.start === state.semester.start && x.sem.end === state.semester.end));
  const rows = list.map((x) => ({ ...x, sum: I.semesterSummary(all, x.sem, t) }));
  const max = Math.max(T.MINUTE, ...rows.map((r) => r.sum.total));
  $('#sem-compare').replaceChildren(...rows.reverse().map(({ name, sum }) => {
    const top = sum.topId ? courseById(sum.topId) : null;
    return el('div', { class: 'bar-row', 'data-compare': '' },
      el('div', { class: 'bar-head' },
        el('span', { class: 'bar-name' }, el('span', { text: name })),
        el('span', { class: 'bar-val', text: T.formatDuration(sum.total) })),
      el('div', { class: 'bar-track' }, el('div', { class: 'bar-fill', style: { width: `${(sum.total / max) * 100}%`, background: 'var(--accent)' } })),
      el('div', { class: 'muted small compare-sub', text: `Haftada ort. ${T.formatDuration(sum.weeklyAvg)}${top ? ` · en çok ${top.name}` : ''}` }));
  }));
}

// ---------- Günlük ----------

function renderLog() {
  const list = $('#log-list');
  list.replaceChildren();
  if (!state.sessions.length) {
    list.append(el('div', { class: 'card' }, el('p', { class: 'empty', text: 'Henüz kayıt yok.' })));
    return;
  }
  const sorted = state.sessions.slice().sort((a, b) => b.segments[0].start - a.segments[0].start);
  const groups = new Map();
  for (const s of sorted) {
    const day = T.startOfDay(s.segments[0].start);
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(s);
  }
  for (const [day, items] of groups) {
    const total = items.reduce((a, s) => a + T.segmentsTotal(s.segments), 0);
    list.append(el('div', { class: 'day-group' },
      el('div', { class: 'day-head' },
        el('span', { text: T.formatDateLong(day) }),
        el('b', { text: T.formatDuration(total) })),
      items.map(logItem)));
  }
}

function logItem(s) {
  const c = courseById(s.courseId);
  const first = s.segments[0].start;
  const last = s.segments[s.segments.length - 1].end;
  const manual = s.source === 'manual';
  const crossesDay = T.startOfDay(last - 1) !== T.startOfDay(first);
  const span = `${T.formatTime(first)}–${T.formatTime(last)}${crossesDay ? ' (+1 gün)' : ''}`;
  const r = s.ratings || {};
  const scores = M.RATING_KEYS.filter((k) => r[k]).map((k) => `${RATING_LABELS[k]} ${r[k]}`).join(' · ');
  return el('div', { class: 'log-item', 'data-session': s.id, role: 'button', tabindex: '0', 'aria-label': `${c?.name ?? 'Ders'} kaydını düzenle` },
    dot(c?.color),
    el('div', { class: 'log-main' },
      el('div', { class: 'log-title' }, s.mood ? el('span', { class: 'log-mood', text: M.MOODS[s.mood - 1] }) : null, c?.name ?? 'Ders'),
      el('div', { class: 'log-sub' },
        el('span', { text: span }),
        el('span', { class: 'badge' + (manual ? ' manual' : ''), text: manual ? 'Manuel kayıt' : 'Kronometre' }),
        !manual && s.segments.length > 1 ? el('span', { text: `${s.segments.length} parça` }) : null,
        scores ? el('span', { class: 'log-scores', text: scores }) : null),
      s.note ? el('div', { class: 'log-note', text: s.note }) : null),
    el('span', { class: 'log-dur', text: T.formatDuration(T.segmentsTotal(s.segments)) }),
    el('button', { type: 'button', class: 'icon-btn', 'data-delete': s.id, 'aria-label': 'Kaydı sil', text: '🗑' }));
}

// ---------- Ayarlar ----------

function renderSettings() {
  const box = $('#course-admin');
  box.replaceChildren(...state.courses.map((c) => {
    const input = el('input', {
      class: 'input', type: 'text', value: c.name, maxlength: M.MAX_NAME,
      'aria-label': 'Ders adı', enterkeyhint: 'done', autocomplete: 'off',
    });
    input.addEventListener('change', () => {
      try {
        M.renameCourse(state, c.id, input.value);
        commit();
        toast('Ders adı güncellendi.');
      } catch (e) {
        toast(e.message);
        input.value = c.name;
      }
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
    return el('div', { class: 'course-admin-row', 'data-course-row': c.id },
      el('button', {
        type: 'button', class: 'swatch-btn', 'aria-label': `${c.name} rengini değiştir`,
        style: { background: safeColor(c.color) }, onclick: () => colorSheet(c),
      }),
      input,
      el('button', {
        type: 'button', class: 'goal-btn' + (c.goalMin || c.dailyGoalMin ? ' set' : ''), 'data-goal-btn': c.id,
        'aria-label': `${c.name} haftalık hedef`,
        text: c.goalMin || c.dailyGoalMin
          ? `🎯 ${[c.dailyGoalMin ? `${T.formatDuration(c.dailyGoalMin * T.MINUTE)}/gün` : '', c.goalMin ? `${T.formatDuration(c.goalMin * T.MINUTE)}/hf` : ''].filter(Boolean).join(' · ')}`
          : '🎯 Hedef',
        onclick: () => goalSheet(c),
      }),
      el('button', {
        type: 'button', class: 'icon-btn', 'aria-label': `${c.name} dersini sil`, text: '🗑',
        onclick: () => confirmDeleteCourse(c),
      }));
  }));
  if (document.activeElement?.id !== 'sem-start') $('#sem-start').value = state.semester.start;
  if (document.activeElement?.id !== 'sem-end') $('#sem-end').value = state.semester.end;
  if (document.activeElement?.id !== 'sem-name') {
    $('#sem-name').value = state.semester.name || '';
    $('#sem-name').placeholder = M.semesterName(state.semester.start);
  }

  const t = now();
  const exams = state.exams || [];
  $('#exam-admin').replaceChildren(...(exams.length ? exams.map((x) => {
    const c = courseById(x.courseId);
    const d = I.daysUntil(x.date, t);
    return el('div', { class: 'admin-row' + (d < 0 ? ' past' : ''), 'data-exam-row': x.id },
      dot(c?.color),
      el('div', { class: 'admin-main' },
        el('div', { text: `${c?.name ?? 'Ders'} · ${x.title}` }),
        el('div', { class: 'muted small', text: `${T.formatDateLong(T.parseISODate(x.date))}${d < 0 ? ' · geçti' : ''}` })),
      el('button', {
        type: 'button', class: 'icon-btn', 'aria-label': 'Sınavı sil', text: '🗑',
        onclick: () => { M.deleteExam(state, x.id); commit(); toast('Sınav silindi.'); },
      }));
  }) : [el('p', { class: 'empty', text: 'Sınav eklenmedi. Eklediğin sınavlar ana sayfada geri sayımla görünür.' })]));

  const sems = state.semesters || [];
  $('#sem-admin').replaceChildren(...(sems.length ? sems.slice().reverse().map((x) => el('div', { class: 'admin-row', 'data-sem-row': x.id },
    el('div', { class: 'admin-main' },
      el('div', { text: x.name }),
      el('div', { class: 'muted small', text: T.formatRangeShort(T.rangeFor('semester', t, x)) })),
    el('button', {
      type: 'button', class: 'icon-btn', 'aria-label': `${x.name} dönemini listeden kaldır`, text: '🗑',
      onclick: async () => {
        const ok = await confirmSheet({
          title: `“${x.name}” listeden kaldırılsın mı?`,
          message: 'Yalnızca dönem tanımı kaldırılır; o tarihlerdeki çalışma kayıtların silinmez.',
          confirmText: 'Kaldır', danger: true,
        });
        if (ok) { M.deletePastSemester(state, x.id); commit(); }
      },
    }))) : [el('p', { class: 'empty', text: 'Henüz geçmiş dönem yok. Dönem tarihlerini değiştirdiğinde eski dönem buraya eklenir.' })]));

  const sm = $('#streak-min');
  const cur = state.settings?.streakMin ?? M.DEFAULT_STREAK_MIN;
  const opts = [...new Set([15, 30, 45, 60, 90, 120, 180, cur])].sort((a, b) => a - b);
  sm.replaceChildren(...opts.map((m) => el('option', { value: m, text: T.formatDuration(m * T.MINUTE) })));
  sm.value = String(cur);
  renderSync();
}

// ---------- Bulut senkronu (Ayarlar) ----------

function syncStatusText() {
  const st = sync.status;
  if (st.state === 'syncing') return 'Eşitleniyor…';
  if (st.state === 'error') return st.error;
  if (st.lastSync) return `Son eşitleme: ${new Date(st.lastSync).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`;
  return '';
}

function renderSync() {
  const box = $('#sync-box');
  if (!sync.configured) {
    box.dataset.mode = 'off';
    box.replaceChildren(el('p', { class: 'muted small', text: 'Bulut senkronu bu sürümde henüz kurulmadı. Veriler yalnızca bu cihazda.' }));
    return;
  }
  const acc = sync.account;
  if (acc) {
    box.dataset.mode = 'in';
    const st = sync.status;
    box.replaceChildren(
      el('p', { text: `Hesap: ${acc.email}` }),
      el('p', { class: `small ${st.state === 'error' ? 'sync-error' : 'muted'}`, id: 'sync-status', text: syncStatusText() }),
      el('button', {
        type: 'button', class: 'primary-btn', text: 'Şimdi eşitle', disabled: st.state === 'syncing',
        onclick: () => sync.syncNow(),
      }),
      el('button', {
        type: 'button', class: 'ghost-btn', text: 'Çıkış yap',
        onclick: async () => {
          const ok = await confirmSheet({
            title: 'Çıkış yapılsın mı?',
            message: 'Veriler bu cihazda kalır, ama artık diğer cihazlarla eşitlenmez.',
            confirmText: 'Çıkış yap',
          });
          if (ok) { sync.signOut(); renderSync(); }
        },
      }));
    return;
  }
  // Giriş formu: yazarken yeniden çizilmesin diye yalnızca bir kez kurulur
  if (box.dataset.mode === 'out') {
    const msg = $('#sync-msg');
    if (sync.status.state === 'error') msg.textContent = sync.status.error;
    return;
  }
  box.dataset.mode = 'out';
  const email = el('input', {
    class: 'input', type: 'email', id: 'sync-email', placeholder: 'E-posta', autocomplete: 'username',
    autocapitalize: 'off', spellcheck: 'false', required: true,
  });
  const pass = el('input', {
    class: 'input', type: 'password', id: 'sync-pass', placeholder: 'Şifre (en az 6 karakter)',
    autocomplete: 'current-password', minlength: 6, required: true,
  });
  const msg = el('p', { class: 'small sync-error', id: 'sync-msg' });
  let busy = false;
  const go = async (create) => {
    if (busy) return;
    if (!email.value.trim() || !pass.value) { msg.textContent = 'E-posta ve şifre girin.'; return; }
    busy = true;
    msg.textContent = create ? 'Hesap oluşturuluyor…' : 'Giriş yapılıyor…';
    try {
      await sync.signIn(email.value, pass.value, create);
      box.dataset.mode = '';
      renderSync();
      toast(sync.status.state === 'ok' ? 'Giriş yapıldı, veriler eşitlendi.' : 'Giriş yapıldı.');
    } catch (e) {
      msg.textContent = e.message;
    } finally {
      busy = false;
    }
  };
  const form = el('form', { novalidate: true, class: 'sync-form' },
    el('p', { class: 'muted small', text: 'Aynı hesapla Mac, iPad ve iPhone\'da giriş yapın; veriler otomatik eşitlenir. İlk girişte bu cihazdaki kayıtlar buluta yüklenir, hiçbiri silinmez.' }),
    email, pass, msg,
    el('button', { type: 'submit', class: 'primary-btn', text: 'Giriş yap' }),
    el('button', { type: 'button', class: 'ghost-btn', text: 'Hesap oluştur', onclick: () => go(true) }),
    el('button', {
      type: 'button', class: 'link-btn', text: 'Şifremi unuttum',
      onclick: async () => {
        if (!email.value.trim()) { msg.textContent = 'Önce e-postanızı yazın.'; return; }
        try {
          await sync.resetPassword(email.value);
          msg.textContent = 'Şifre sıfırlama e-postası gönderildi.';
        } catch (e) { msg.textContent = e.message; }
      },
    }));
  form.addEventListener('submit', (e) => { e.preventDefault(); go(false); });
  box.replaceChildren(form);
}

// ---------- Sheet (alt pencere) ----------

function openSheet(build, onClose) {
  const root = $('#sheet-root');
  const sheet = el('div', { class: 'sheet sheet-panel', role: 'dialog', 'aria-modal': 'true' }, el('div', { class: 'grab' }));
  const backdrop = el('div', { class: 'sheet-backdrop' }, sheet);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    if (FX.reducedMotion()) backdrop.remove();
    else {
      // .sheet sınıfı hemen kalkar (pencere kapanmış sayılır), panel kayarak çıkar
      sheet.classList.remove('sheet');
      sheet.classList.add('leaving');
      backdrop.classList.add('out');
      setTimeout(() => backdrop.remove(), 230);
    }
    if (onClose) onClose();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  document.addEventListener('keydown', onKey);
  build(sheet, close);
  root.append(backdrop);
  return close;
}

// Onay penceresi; arka plana dokunarak kapatmak "Vazgeç" sayılır.
function confirmSheet({ title, message, details = [], confirmText, danger = false, cancelText = 'Vazgeç' }) {
  return new Promise((resolve) => {
    let answer = false;
    openSheet((sheet, close) => {
      sheet.append(
        el('h3', { text: title }),
        message ? el('p', { text: message }) : null,
        details.length ? el('ul', { class: 'summary-list' }, details.map((d) => el('li', { text: d }))) : null,
        el('div', { class: 'actions' },
          el('button', {
            type: 'button', class: danger ? 'danger-btn' : 'primary-btn', text: confirmText, 'data-confirm': '',
            onclick: () => { answer = true; close(); },
          }),
          el('button', { type: 'button', class: 'ghost-btn', text: cancelText, onclick: close })));
    }, () => resolve(answer));
  });
}

function messageSheet(title, message, details = []) {
  openSheet((sheet, close) => {
    sheet.append(
      el('h3', { text: title }),
      el('p', { text: message }),
      details.length ? el('ul', { class: 'summary-list' }, details.map((d) => el('li', { text: d }))) : null,
      el('div', { class: 'actions' },
        el('button', { type: 'button', class: 'primary-btn', text: 'Tamam', onclick: close })));
  });
}

// ---------- Oturum değerlendirmesi ----------

const RATING_QUESTIONS = {
  overall: ['Genel olarak nasıl bir oturumdu?', '1 kötü · 10 harika'],
  boredom: ['Ne kadar sıkıldın?', '1 hiç · 10 çok'],
  productivity: ['Verimlilik', '1 hiç · 10 çok'],
};
const MOOD_LABELS = ['Berbat', 'Kötü', 'İdare eder', 'İyi', 'Süper'];

// Hepsi isteğe bağlı: seçili olana tekrar dokunmak seçimi kaldırır.
// Verimlilik ve yorum hep görünür; ruh hali ve diğer puanlar açılır bölümdedir.
function reflectionFields(initial = {}, { expanded = false } = {}) {
  const val = {
    mood: initial.mood ?? null,
    ratings: { ...(initial.ratings || {}) },
  };
  const toggleRow = (cls, items, isOn, onTap) => {
    const row = el('div', { class: cls });
    const paint = () => { [...row.children].forEach((b, i) => b.setAttribute('aria-pressed', isOn(i) ? 'true' : 'false')); };
    items.forEach((it, i) => row.append(el('button', {
      type: 'button', ...it, onclick: () => { onTap(i); paint(); },
    })));
    paint();
    return row;
  };
  const moodRow = toggleRow('mood-row', M.MOODS.map((m, i) => ({ text: m, 'aria-label': MOOD_LABELS[i], 'data-mood': i + 1 })),
    (i) => val.mood === i + 1, (i) => { val.mood = val.mood === i + 1 ? null : i + 1; });
  const scale = (k) => el('div', { class: 'form-field scale-field', 'data-scale': k },
    el('span', { class: 'scale-q' }, RATING_QUESTIONS[k][0], el('span', { class: 'scale-hint', text: RATING_QUESTIONS[k][1] })),
    toggleRow('scale-row', Array.from({ length: 10 }, (_, i) => ({ text: String(i + 1), 'aria-label': `${RATING_QUESTIONS[k][0]} ${i + 1}` })),
      (i) => val.ratings[k] === i + 1, (i) => { if (val.ratings[k] === i + 1) delete val.ratings[k]; else val.ratings[k] = i + 1; }));
  const note = el('textarea', {
    class: 'input textarea', id: 'r-note', maxlength: M.MAX_NOTE, rows: 2,
    placeholder: 'Ne çalıştın? (örn. Ch. 4 problem seti)',
  });
  note.value = initial.note || '';
  const hasExtras = !!(val.mood || val.ratings.overall || val.ratings.boredom);
  const node = el('div', { class: 'reflection' },
    scale('productivity'),
    el('label', { class: 'form-field' }, 'Yorum', note),
    el('details', { class: 'reflect-details', open: expanded || hasExtras },
      el('summary', { text: 'Ruh hali ve diğer puanlar' }),
      el('div', { class: 'form-field' }, 'Nasıl hissettin?', moodRow),
      M.RATING_KEYS.filter((k) => k !== 'productivity').map(scale)));
  return { node, value: () => ({ note: note.value, mood: val.mood, ratings: { ...val.ratings } }) };
}

// Kronometre bitince açılır. Oturum zaten kaydedildi; bu pencere yalnızca değerlendirme ekler.
function reflectionSheet(session) {
  openSheet((sheet, close) => {
    const c = courseById(session.courseId);
    const f = reflectionFields(session, { expanded: true });
    const ms = T.segmentsTotal(session.segments);
    const mins = Math.max(1, Math.round(ms / T.MINUTE));
    const t = now();
    const todayMs = [...T.totalsByCourse(state.sessions, T.rangeFor('today', t)).values()].reduce((a, b) => a + b, 0);
    const st = I.streak(state.sessions, t, streakMinutes());
    const num = el('div', { class: 'reward-num', text: `+${mins} dk` });
    sheet.append(
      el('div', { class: 'reward', 'data-reward': '' },
        el('div', { class: 'reward-badge', 'aria-hidden': 'true', text: '⭐' }),
        el('div', {},
          num,
          el('div', { class: 'reward-sub', text: `${c?.name ?? 'Ders'} · bugün toplam ${T.formatDuration(todayMs)}${st.todayDone ? ' · seri güvende 🔥' : ''}` }))),
      el('h3', { text: 'Oturum nasıldı?' }),
      el('p', { class: 'muted small', text: `${c?.name ?? 'Ders'} · ${T.formatDuration(ms)} kaydedildi. Değerlendirme isteğe bağlı; boş bırakabilirsin.` }),
      f.node,
      el('div', { class: 'actions' },
        el('button', {
          type: 'button', class: 'primary-btn', text: 'Kaydet', 'data-reflect-save': '',
          onclick: () => {
            if (state.sessions.some((x) => x.id === session.id)) {
              M.setReflection(state, session.id, f.value());
              commit();
              toast('Değerlendirme kaydedildi.');
            }
            close();
          },
        }),
        el('button', { type: 'button', class: 'ghost-btn', text: 'Geç', 'data-reflect-skip': '', onclick: close })));
    if (mins > 1) {
      let n = 0;
      FX.countUp(num, mins, { dur: Math.min(1100, 300 + mins * 12), format: (v) => `+${Math.round(v)} dk`, onStep: () => { if (n++ % 3 === 0) Sound.play('count'); } });
    }
  });
}

// Günlük'te kayda dokununca: ders, zaman ve değerlendirme düzenlenir.
function editSessionSheet(s) {
  const t = now();
  const todayISO = T.toISODate(t);
  const first = s.segments[0].start;
  const totalMin = Math.max(1, Math.round(T.segmentsTotal(s.segments) / T.MINUTE));
  const orig = {
    date: T.toISODate(first), start: T.formatTime(first),
    h: Math.min(23, Math.floor(totalMin / 60)), m: totalMin >= 24 * 60 ? 59 : totalMin % 60,
  };
  openSheet((sheet, close) => {
    const course = el('select', { class: 'select', id: 'e-course' },
      state.courses.map((c) => el('option', { value: c.id, text: c.name })));
    course.value = s.courseId;
    const date = el('input', { class: 'input', type: 'date', id: 'e-date', value: orig.date, max: todayISO });
    const start = el('input', { class: 'input', type: 'time', id: 'e-start', value: orig.start });
    const hours = el('select', { class: 'select', id: 'e-hours', 'aria-label': 'Saat' },
      Array.from({ length: 24 }, (_, i) => el('option', { value: i, text: `${i} saat` })));
    hours.value = String(orig.h);
    const mins = el('select', { class: 'select', id: 'e-mins', 'aria-label': 'Dakika' },
      Array.from({ length: 60 }, (_, i) => el('option', { value: i, text: `${i} dakika` })));
    mins.value = String(orig.m);
    const f = reflectionFields(s);
    const error = el('p', { class: 'error', hidden: true });
    const multi = s.segments.length > 1;
    const form = el('form', { novalidate: true },
      el('h3', { text: 'Kaydı düzenle' }),
      el('label', { class: 'form-field' }, 'Ders', course),
      el('div', { class: 'two-col' },
        el('label', {}, 'Tarih', date),
        el('label', {}, 'Başlangıç', start)),
      el('div', { class: 'form-field' }, 'Süre', el('div', { class: 'stepper' }, hours, mins)),
      multi ? el('p', { class: 'muted small', text: `Bu kayıt ${s.segments.length} parçadan oluşuyor. Tarih, saat ya da süreyi değiştirirsen tek parçaya birleşir.` }) : null,
      f.node,
      error,
      el('div', { class: 'actions' },
        el('button', { type: 'submit', class: 'primary-btn', text: 'Kaydet' }),
        el('button', { type: 'button', class: 'ghost-btn', text: 'Vazgeç', onclick: close })));
    form.addEventListener('input', () => { error.hidden = true; });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const timingChanged = date.value !== orig.date || start.value !== orig.start
        || Number(hours.value) !== orig.h || Number(mins.value) !== orig.m;
      try {
        if (timingChanged && !start.value) throw new M.DataError('Başlangıç saatini girin.');
        M.updateSession(state, s.id, {
          courseId: course.value,
          timing: timingChanged ? { date: date.value, startTime: start.value, hours: Number(hours.value), minutes: Number(mins.value) } : undefined,
          reflection: f.value(),
        }, now());
        const fresh = commit({ celebrate: true });
        close();
        toast('Kayıt güncellendi.');
        if (fresh.length) setTimeout(() => celebrateAll(fresh), FX.reducedMotion() ? 0 : 280);
      } catch (err) {
        if (!(err instanceof M.DataError)) throw err;
        error.textContent = err.message;
        error.hidden = false;
      }
    });
    sheet.append(form);
  });
}

// ---------- Manuel çalışma ekleme ----------

function manualSheet() {
  const t = now();
  const todayISO = T.toISODate(t);
  openSheet((sheet, close) => {
    const course = el('select', { class: 'select', id: 'm-course' },
      state.courses.map((c) => el('option', { value: c.id, text: c.name })));
    course.value = getSelectedCourse();
    const date = el('input', { class: 'input', type: 'date', id: 'm-date', value: todayISO, max: todayISO, required: true });
    const hours = el('select', { class: 'select', id: 'm-hours', 'aria-label': 'Saat' },
      Array.from({ length: 24 }, (_, i) => el('option', { value: i, text: `${i} saat` })));
    hours.value = '1';
    const mins = el('select', { class: 'select', id: 'm-mins', 'aria-label': 'Dakika' },
      Array.from({ length: 60 }, (_, i) => el('option', { value: i, text: `${i} dakika` })));
    mins.value = '0';
    const startTime = el('input', { class: 'input', type: 'time', id: 'm-start' });
    const error = el('p', { class: 'error', hidden: true });
    const f = reflectionFields();

    const form = el('form', { novalidate: true },
      el('h3', { text: 'Çalışma ekle' }),
      el('p', { class: 'muted small', text: 'Kronometresiz yaptığın çalışmayı ekle. Günlük’te “Manuel kayıt” olarak görünür.' }),
      el('label', { class: 'form-field' }, 'Ders', course),
      el('label', { class: 'form-field' }, 'Tarih', date),
      el('div', { class: 'form-field' }, 'Süre', el('div', { class: 'stepper' }, hours, mins)),
      el('label', { class: 'form-field' }, 'Başlangıç saati (isteğe bağlı)', startTime),
      f.node,
      error,
      el('div', { class: 'actions' },
        el('button', { type: 'submit', class: 'primary-btn', text: 'Kaydet' }),
        el('button', { type: 'button', class: 'ghost-btn', text: 'Vazgeç', onclick: close })));

    form.addEventListener('input', () => { error.hidden = true; });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      try {
        const s = M.addManual(state, {
          courseId: course.value, date: date.value, startTime: startTime.value || '',
          hours: Number(hours.value), minutes: Number(mins.value), reflection: f.value(),
        }, now());
        setSelectedCourse(course.value);
        const fresh = commit({ celebrate: true });
        close();
        toast(`${courseById(s.courseId).name} · ${T.formatDuration(T.segmentsTotal(s.segments))} eklendi.`);
        if (fresh.length) setTimeout(() => celebrateAll(fresh), FX.reducedMotion() ? 0 : 280);
        else { Sound.play('finish'); Sound.buzz(20); }
      } catch (err) {
        if (!(err instanceof M.DataError)) throw err;
        error.textContent = err.message;
        error.hidden = false;
      }
    });
    sheet.append(form);
  });
}

// ---------- Hedef / sınav / geçmiş dönem ----------

function goalSheet(c) {
  openSheet((sheet, close) => {
    const durSelects = (id, cur, maxH, fallbackH) => {
      const hours = el('select', { class: 'select', id: `${id}-hours`, 'aria-label': 'Saat' },
        Array.from({ length: maxH + 1 }, (_, i) => el('option', { value: i, text: `${i} saat` })));
      hours.value = String(cur ? Math.min(maxH, Math.floor(cur / 60)) : fallbackH);
      const mins = el('select', { class: 'select', id: `${id}-mins`, 'aria-label': 'Dakika' },
        [0, 15, 30, 45].map((m) => el('option', { value: m, text: `${m} dakika` })));
      mins.value = String(cur && [0, 15, 30, 45].includes(cur % 60) ? cur % 60 : (cur ? 0 : (fallbackH ? 0 : 45)));
      return { hours, mins, value: () => Number(hours.value) * 60 + Number(mins.value) };
    };
    const daily = durSelects('gd', c.dailyGoalMin || 0, 12, 0);
    const weekly = durSelects('g', c.goalMin || 0, 60, 5);
    const dailyOn = el('input', { type: 'checkbox', id: 'gd-on', checked: !!c.dailyGoalMin });
    const weeklyOn = el('input', { type: 'checkbox', id: 'g-on', checked: !!c.goalMin });
    const sync = () => {
      for (const x of [daily.hours, daily.mins]) x.disabled = !dailyOn.checked;
      for (const x of [weekly.hours, weekly.mins]) x.disabled = !weeklyOn.checked;
    };
    dailyOn.addEventListener('change', sync);
    weeklyOn.addEventListener('change', sync);
    sync();
    const error = el('p', { class: 'error', hidden: true });
    const form = el('form', { novalidate: true },
      el('h3', { text: `${c.name} · hedefler` }),
      el('p', { class: 'muted small', text: 'İlerleme ana sayfadaki ders kartında görünür; hedefi tutunca kutlama gelir. Seri hedefi (Ayarlar → Seri) bundan ayrıdır.' }),
      el('label', { class: 'goal-toggle' }, dailyOn, el('span', { text: 'Günlük hedef' })),
      el('div', { class: 'form-field' }, el('div', { class: 'stepper' }, daily.hours, daily.mins)),
      el('label', { class: 'goal-toggle' }, weeklyOn, el('span', { text: 'Haftalık hedef (hafta pazartesi başlar)' })),
      el('div', { class: 'form-field' }, el('div', { class: 'stepper' }, weekly.hours, weekly.mins)),
      error,
      el('div', { class: 'actions' },
        el('button', { type: 'submit', class: 'primary-btn', text: 'Kaydet' }),
        el('button', { type: 'button', class: 'ghost-btn', text: 'Vazgeç', onclick: close })));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const d = dailyOn.checked ? daily.value() : 0;
      const w = weeklyOn.checked ? weekly.value() : 0;
      if ((dailyOn.checked && d === 0) || (weeklyOn.checked && w === 0)) {
        error.textContent = 'Hedef 0 olamaz. İstemediğin hedefin işaretini kaldır.'; error.hidden = false; return;
      }
      try {
        M.setCourseDailyGoal(state, c.id, d);
        M.setCourseGoal(state, c.id, w);
        commit();
        close();
        const parts = [d ? `günlük ${T.formatDuration(d * T.MINUTE)}` : '', w ? `haftalık ${T.formatDuration(w * T.MINUTE)}` : ''].filter(Boolean);
        toast(parts.length ? `${c.name}: ${parts.join(', ')} hedef.` : `${c.name}: hedefler kaldırıldı.`);
      } catch (err) {
        if (!(err instanceof M.DataError)) throw err;
        error.textContent = err.message; error.hidden = false;
      }
    });
    sheet.append(form);
  });
}

function examSheet() {
  openSheet((sheet, close) => {
    const course = el('select', { class: 'select', id: 'x-course' },
      state.courses.map((c) => el('option', { value: c.id, text: c.name })));
    course.value = getSelectedCourse();
    const title = el('input', { class: 'input', type: 'text', id: 'x-title', maxlength: M.MAX_NAME, placeholder: 'Ara sınav', autocomplete: 'off', list: 'x-titles' });
    const titles = el('datalist', { id: 'x-titles' }, ['Ara sınav', 'Final', 'Quiz', 'Ödev teslimi', 'Proje'].map((v) => el('option', { value: v })));
    const date = el('input', { class: 'input', type: 'date', id: 'x-date', min: T.toISODate(now()) });
    const error = el('p', { class: 'error', hidden: true });
    const form = el('form', { novalidate: true },
      el('h3', { text: 'Sınav ekle' }),
      el('label', { class: 'form-field' }, 'Ders', course),
      el('label', { class: 'form-field' }, 'Ad', title, titles),
      el('label', { class: 'form-field' }, 'Tarih', date),
      error,
      el('div', { class: 'actions' },
        el('button', { type: 'submit', class: 'primary-btn', text: 'Ekle' }),
        el('button', { type: 'button', class: 'ghost-btn', text: 'Vazgeç', onclick: close })));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      try {
        const x = M.addExam(state, { courseId: course.value, title: title.value || 'Ara sınav', date: date.value });
        commit();
        close();
        toast(`${courseById(x.courseId).name} · ${x.title} eklendi.`);
      } catch (err) {
        if (!(err instanceof M.DataError)) throw err;
        error.textContent = err.message; error.hidden = false;
      }
    });
    sheet.append(form);
  });
}

function pastSemesterSheet() {
  openSheet((sheet, close) => {
    const name = el('input', { class: 'input', type: 'text', id: 'ps-name', maxlength: M.MAX_NAME, placeholder: 'Örn. 2026 Bahar', autocomplete: 'off' });
    const start = el('input', { class: 'input', type: 'date', id: 'ps-start' });
    const end = el('input', { class: 'input', type: 'date', id: 'ps-end' });
    const error = el('p', { class: 'error', hidden: true });
    const form = el('form', { novalidate: true },
      el('h3', { text: 'Geçmiş dönem ekle' }),
      el('p', { class: 'muted small', text: 'İstatistik’te bu dönemi seçip şimdiki dönemle karşılaştırabilirsin.' }),
      el('label', { class: 'form-field' }, 'Ad', name),
      el('div', { class: 'two-col' }, el('label', {}, 'Başlangıç', start), el('label', {}, 'Bitiş', end)),
      error,
      el('div', { class: 'actions' },
        el('button', { type: 'submit', class: 'primary-btn', text: 'Ekle' }),
        el('button', { type: 'button', class: 'ghost-btn', text: 'Vazgeç', onclick: close })));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      try {
        const x = M.addPastSemester(state, { name: name.value, start: start.value, end: end.value });
        commit();
        close();
        toast(`${x.name} eklendi.`);
      } catch (err) {
        if (!(err instanceof M.DataError)) throw err;
        error.textContent = err.message; error.hidden = false;
      }
    });
    sheet.append(form);
  });
}

// ---------- Ders ekleme / renk / silme ----------

function paletteChooser(initial, onPick) {
  let current = initial;
  const wrap = el('div');
  const grid = el('div', { class: 'palette' });
  const custom = el('input', { type: 'color', value: safeColor(initial), 'aria-label': 'Özel renk' });
  const paint = () => {
    for (const b of grid.children) b.setAttribute('aria-pressed', b.dataset.color === current ? 'true' : 'false');
  };
  for (const col of UI_PALETTE) {
    grid.append(el('button', {
      type: 'button', 'data-color': col, 'aria-label': 'Renk', style: { background: col },
      onclick: () => { current = col; custom.value = col; paint(); onPick(col); },
    }));
  }
  custom.addEventListener('input', () => { current = custom.value.toLowerCase(); paint(); onPick(current); });
  wrap.append(grid, el('label', { class: 'custom-color' }, custom, 'Başka bir renk seç'));
  paint();
  return wrap;
}

function addCourseSheet() {
  openSheet((sheet, close) => {
    let color = UI_PALETTE[state.courses.length % UI_PALETTE.length];
    const name = el('input', { class: 'input', type: 'text', maxlength: M.MAX_NAME, placeholder: 'Örn. MATH 103', autocomplete: 'off', id: 'new-course-name' });
    const error = el('p', { class: 'error', hidden: true });
    const form = el('form', { novalidate: true },
      el('h3', { text: 'Ders ekle' }),
      el('label', { class: 'form-field' }, 'Ders adı', name),
      el('div', { class: 'form-field' }, 'Renk', paletteChooser(color, (c) => { color = c; })),
      error,
      el('div', { class: 'actions' },
        el('button', { type: 'submit', class: 'primary-btn', text: 'Ekle' }),
        el('button', { type: 'button', class: 'ghost-btn', text: 'Vazgeç', onclick: close })));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      try {
        const c = M.addCourse(state, name.value, color);
        commit();
        close();
        toast(`${c.name} eklendi.`);
      } catch (err) {
        if (!(err instanceof M.DataError)) throw err;
        error.textContent = err.message;
        error.hidden = false;
      }
    });
    sheet.append(form);
    setTimeout(() => name.focus(), 50);
  });
}

function colorSheet(c) {
  openSheet((sheet, close) => {
    sheet.append(
      el('h3', { text: `${c.name} rengi` }),
      paletteChooser(c.color, (col) => {
        M.setCourseColor(state, c.id, col);
        commit();
      }),
      el('div', { class: 'actions' }, el('button', { type: 'button', class: 'primary-btn', text: 'Tamam', onclick: close })));
  });
}

async function confirmDeleteCourse(c) {
  if (state.courses.length <= 1) {
    messageSheet('Silinemez', 'En az bir ders kalmalı. Önce başka bir ders ekleyin.');
    return;
  }
  const n = M.sessionCountFor(state, c.id);
  const details = [n > 0 ? `Bu derse ait ${n} kayıt da kalıcı olarak silinecek.` : 'Bu derse ait kayıt yok.'];
  if (state.active && state.active.courseId === c.id) details.push('Bu derste açık olan kronometre de kapatılacak.');
  details.push('Bu işlem geri alınamaz.');
  const ok = await confirmSheet({
    title: `“${c.name}” silinsin mi?`, details,
    confirmText: n > 0 ? `Dersi ve ${n} kaydı sil` : 'Dersi sil', danger: true,
  });
  if (!ok) return;
  M.deleteCourse(state, c.id);
  commit();
  toast('Ders silindi.');
}

// ---------- Yedek ----------

async function exportBackup() {
  const t = now();
  const text = JSON.stringify(M.exportData(state, t), null, 2);
  if (await shareOrDownload(text, M.backupFileName(t), 'application/json')) toast('Yedek indirildi.');
}

async function exportCSV() {
  const t = now();
  if (!state.sessions.length) { toast('Henüz dışa aktarılacak kayıt yok.'); return; }
  if (await shareOrDownload(I.toCSV(state), I.csvFileName(t), 'text/csv')) toast('CSV indirildi.');
}

// iOS'ta paylaşım sayfası, diğerlerinde indirme. İndirme bağlantısı kullanıldıysa true döner.
async function shareOrDownload(text, name, type) {
  const blob = new Blob([text], { type });
  const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIOS && typeof File === 'function' && navigator.canShare) {
    const file = new File([blob], name, { type });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: name });
        return false;
      } catch (e) {
        if (e && e.name === 'AbortError') return false;
        // paylaşım başarısızsa indirme bağlantısına düş
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return true;
}

async function importBackupFile(file) {
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) {
    messageSheet('Yedek yüklenemedi', 'Dosya çok büyük (10 MB üstü). Doğru dosyayı seçtiğinizden emin olun.');
    return;
  }
  let text;
  try {
    text = await file.text();
  } catch {
    messageSheet('Yedek yüklenemedi', 'Dosya okunamadı.');
    return;
  }
  let result;
  try {
    result = M.parseBackupText(text, now());
  } catch (e) {
    if (!(e instanceof M.DataError)) throw e;
    messageSheet('Yedek yüklenemedi', e.message, ['Mevcut verilerinize dokunulmadı.']);
    return;
  }
  const s = result.state;
  const manual = s.sessions.filter((x) => x.source === 'manual').length;
  const total = s.sessions.reduce((a, x) => a + T.segmentsTotal(x.segments), 0);
  const details = [
    `${s.courses.length} ders: ${s.courses.map((c) => c.name).join(', ')}`,
    `${s.sessions.length} oturum (${manual} manuel), toplam ${T.formatDuration(total)}`,
    `Dönem: ${s.semester.start} – ${s.semester.end}`,
    ...result.warnings,
    `Bu cihazdaki mevcut veriler (${state.courses.length} ders, ${state.sessions.length} oturum${state.active ? ', açık kronometre' : ''}) silinip yedektekiyle değiştirilecek.`,
    ...(sync.account ? ['Bulut senkronu açık: diğer cihazlarınızdaki veriler de yedektekiyle değişecek.'] : []),
  ];
  const ok = await confirmSheet({
    title: 'Yedek geri yüklensin mi?',
    message: `“${file.name}”`,
    details,
    confirmText: 'Evet, geri yükle',
    danger: true,
  });
  if (!ok) return;
  try { localStorage.setItem(M.PREVIOUS_KEY, JSON.stringify(M.exportData(state))); } catch { /* yer yok */ }
  state = s;
  commit();
  toast('Yedek geri yüklendi.');
}

// ---------- Sekmeler ve olaylar ----------

let enterTimer;
function showView(name) {
  const changed = view !== name;
  view = name;
  for (const sec of document.querySelectorAll('.view')) {
    sec.hidden = sec.dataset.view !== name;
    sec.classList.remove('enter');
  }
  [...document.querySelectorAll('#tabbar button')].forEach((b, i) => {
    if (b.dataset.tab === name) {
      b.setAttribute('aria-current', 'page');
      $('#tab-pill').style.transform = `translateX(${i * 100}%)`;
    } else b.removeAttribute('aria-current');
  });
  const sec = document.querySelector(`.view[data-view="${name}"]`);
  if (!FX.reducedMotion()) {
    void sec.offsetWidth;
    sec.classList.add('enter');
    clearTimeout(enterTimer);
    enterTimer = setTimeout(() => sec.classList.remove('enter'), 1300);
    if (name === 'stats' && changed) { animateNumbers = true; animateCharts = true; }
  }
  renderAll();
  window.scrollTo(0, 0);
}

function renderAll() {
  if (view === 'home') renderHome();
  else if (view === 'stats') renderStats();
  else if (view === 'log') renderLog();
  else if (view === 'settings') renderSettings();
}

// Sırayla kutlama ekranları (seri önce, sonra hedefler); hepsi kapanınca çözülür.
async function celebrateAll(list) {
  for (const x of list) {
    if (x.type === 'streak') await celebrateStreak(x);
    else if (x.type === 'goal') await celebrateGoal(x);
    else if (x.type === 'daily') await celebrateGoal(x, true);
  }
}

function celebrateStreak(x) {
  const copy = C.streakCopy(x, Math.random());
  const big = !!(x.milestone || x.newBest);
  const t = now();
  const week = I.streakWeek(state.sessions, t, streakMinutes());
  return FX.celebrate({
    kind: 'streak', big,
    hero: FX.flame({ size: 128, lit: true }),
    count: { from: Math.max(0, x.count - 1), to: x.count },
    title: `🔥 ${copy.title}`,
    line: copy.line,
    badge: copy.badge,
    extra: weekStrip(week, t),
    colors: ['#ff9600', '#ffc800', '#ff6a00', '#ff6589', '#0d9c8b', '#6a58e6'],
    sound: 'fanfare',
  });
}

function celebrateGoal(x, daily = false) {
  const c = courseById(x.courseId);
  const col = safeColor(c?.color);
  const star = FX.svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' },
    FX.svg('path', { d: 'M12 2.8l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 16.8l-5.5 2.9 1-6.1-4.4-4.3 6.1-.9z' }));
  const hero = el('div', { class: 'medal' },
    el('span', { class: 'ribbon l' }), el('span', { class: 'ribbon r' }),
    el('div', { class: 'disc' }, star));
  return FX.celebrate({
    kind: 'goal', accent: col,
    hero,
    title: daily ? 'Günlük hedef tamam!' : 'Haftalık hedef tamam!',
    line: daily
      ? `Bugünkü ${T.formatDuration(x.goalMin * T.MINUTE)} hedefini tutturdun. Yarın da buradayız! 🎯`
      : `Bu haftaki ${T.formatDuration(x.goalMin * T.MINUTE)} hedefini tutturdun. Hedef avcısı! 🎯`,
    extra: el('div', { class: 'cel-goal-extra' },
      el('span', { class: 'cel-course' }, dot(col), el('span', { text: c?.name ?? 'Ders' })),
      el('div', { class: 'cel-meter', 'aria-hidden': 'true' }, el('i'))),
    colors: [col, '#ffbd1a', '#ff6589', '#6a58e6', '#0d9c8b'],
    sound: 'ding',
  });
}

const WEEKDAYS = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'];
const WEEK_ICON = { done: '✓', rest: '❄', missed: '·', today: '', future: '' };
function weekStrip(week, t) {
  const today = T.startOfDay(t);
  return el('div', { class: 'week-strip', role: 'list', 'aria-label': 'Bu hafta' }, week.map((d, i) => {
    const isToday = d.day === today;
    const label = { done: 'tamam', rest: 'dinlenme günü', missed: 'kaçırıldı', today: 'bugün, henüz değil', future: 'gelecek' }[d.status];
    return el('div', {
      class: `wk ${d.status}${isToday ? ' is-today today' : ''}`, role: 'listitem', 'data-day': d.iso,
      'aria-label': `${WEEKDAYS[i]}: ${label}`,
    }, el('i', { 'aria-hidden': 'true', text: WEEK_ICON[d.status] }), el('span', { 'aria-hidden': 'true', text: WEEKDAYS[i] }));
  }));
}

function streakSheet() {
  const t = now();
  const all = sessionsWithActive(t);
  const minMin = streakMinutes();
  const st = I.streak(all, t, minMin);
  const todayMin = Math.floor([...T.totalsByCourse(all, T.rangeFor('today', t)).values()].reduce((a, b) => a + b, 0) / T.MINUTE);
  openSheet((sheet, close) => {
    sheet.append(
      el('h3', { class: 'sr-only', text: 'Seri' }),
      el('div', { class: 'streak-hero' + (st.todayDone ? ' lit' : '') },
        FX.flame({ size: 72, lit: st.todayDone }),
        el('div', {},
          el('b', { text: String(st.current) }),
          el('span', { text: st.current === 1 ? 'günlük seri' : 'günlük seri' }),
          el('p', { class: 'muted small', text: st.todayDone ? 'Bugün tamam. Alev yanıyor! 🔥' : `Bugün ${todayMin}/${minMin} dk · seriyi yakmak için ${Math.max(0, minMin - todayMin)} dk daha` }))),
      el('div', { class: 'streak-stats' },
        el('div', {}, el('small', { text: 'En uzun seri' }), el('b', { text: `${st.best} gün` })),
        el('div', {}, el('small', { text: 'Dinlenme hakkı' }), el('b', { text: st.restUsed ? 'Kullanıldı' : '1 gün var' }))),
      weekStrip(I.streakWeek(all, t, minMin), t),
      el('div', { class: 'week-legend' },
        el('span', {}, el('i', { style: { background: 'var(--flame)' } }), 'Tamam'),
        el('span', {}, el('i', { style: { background: 'var(--ice)' } }), 'Dinlenme günü'),
        el('span', {}, el('i', { style: { background: 'var(--line-strong)' } }), 'Kaçırıldı')),
      el('p', { class: 'muted small', text: `Günde en az ${T.formatDuration(minMin * T.MINUTE)} çalıştığın ardışık günler. Her hafta 1 gün dinlenme hakkın var; o gün seriyi bozmaz. Süreyi Ayarlar → Seri bölümünden değiştirebilirsin.` }),
      el('div', { class: 'actions' }, el('button', { type: 'button', class: 'primary-btn', text: 'Tamam', onclick: close })));
  });
}

function timerAction(act) {
  const t = now();
  let finished = null;
  try {
    if (act === 'start') {
      M.startTimer(state, $('#timer-course').value, t);
      setSelectedCourse(state.active.courseId);
      Sound.play('start');
      Sound.buzz(15);
    } else if (act === 'pause') { M.pauseTimer(state, t); Sound.play('pause'); }
    else if (act === 'resume') { M.resumeTimer(state, t); Sound.play('start'); }
    else if (act === 'finish') {
      finished = M.finishTimer(state, t);
      if (!finished) toast('1 saniyeden kısa olduğu için kaydedilmedi.');
    }
  } catch (e) {
    if (!(e instanceof M.DataError)) throw e;
    toast(e.message);
  }
  const fresh = commit({ celebrate: act === 'finish' });
  Focus.refresh();
  if (finished) {
    const s = finished;
    if (!fresh.length) { Sound.play('finish'); Sound.buzz([15, 40, 25]); }
    setTimeout(async () => {
      await celebrateAll(fresh);
      reflectionSheet(s);
    }, 0);
  }
}

function bind() {
  $('#tabbar').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (b) showView(b.dataset.tab);
  });
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="add-manual"]')) manualSheet();
  });
  $('#timer-actions').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    if (b.dataset.act === 'discard') {
      const ok = await confirmSheet({
        title: 'Kronometre sıfırlansın mı?',
        message: `${T.formatClock(T.activeElapsed(state.active, now()))} süre kaydedilmeden silinecek.`,
        confirmText: 'Kaydetmeden sıfırla', danger: true,
      });
      if (ok) { M.discardTimer(state); commit(); }
      return;
    }
    timerAction(b.dataset.act);
  });
  $('#timer-course').addEventListener('change', (e) => {
    setSelectedCourse(e.target.value);
    renderHomeNumbers();
    renderRing(now());
  });
  $('#course-cards').addEventListener('click', (e) => {
    const b = e.target.closest('[data-course]');
    if (b) pickCourse(b.dataset.course);
  });
  $('#course-picker').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick]');
    if (b && !b.disabled) pickCourse(b.dataset.pick);
  });
  // Ses: iOS'ta AudioContext yalnızca dokunuşla açılır
  document.addEventListener('pointerdown', () => Sound.unlock(), { capture: true });
  // Çok hafif dokunma sesi: sekmeler, seçimler, puanlar
  document.addEventListener('click', (e) => {
    if (e.target.closest('#tabbar button, #period-tabs button, .mood-row button, .scale-row button, .palette button, .tgl')) Sound.play('tap');
  }, { capture: true });
  const paintSound = () => {
    const on = Sound.isOn();
    $('#sound-btn').setAttribute('aria-pressed', on ? 'true' : 'false');
    $('#sound-btn').setAttribute('aria-label', on ? 'Sesler açık (kapatmak için dokun)' : 'Sesler kapalı (açmak için dokun)');
    $('#sound-toggle').setAttribute('aria-checked', on ? 'true' : 'false');
  };
  const flipSound = () => {
    Sound.setOn(!Sound.isOn());
    paintSound();
    toast(Sound.isOn() ? '🔊 Sesler açık' : '🔇 Sesler kapalı');
  };
  const paintAmbient = () => {
    const on = Ambient.isOn();
    $('#ambient-toggle').setAttribute('aria-checked', on ? 'true' : 'false');
    const v = Math.round(Ambient.volume() * 100);
    if (document.activeElement !== $('#ambient-vol')) $('#ambient-vol').value = String(v);
    $('#ambient-vol-out').textContent = `%${v}`;
    $('#ambient-vol-row').classList.toggle('off', !on);
  };
  $('#ambient-toggle').addEventListener('click', () => {
    Ambient.setOn(!Ambient.isOn());
    toast(Ambient.isOn() ? '🌧️ Ortam sesi açık · odak modunda çalar' : 'Ortam sesi kapalı');
  });
  $('#ambient-vol').addEventListener('input', (e) => Ambient.setVolume(Number(e.target.value) / 100));
  Ambient.onChange(paintAmbient);
  paintAmbient();
  // Tema (Sistem · Açık · Koyu · Cozy): js/theme-boot.js uygular; burada yalnızca seçici boyanır
  const Theme = window.DZTheme;
  const paintTheme = () => {
    const pref = Theme ? Theme.get() : 'system';
    for (const b of document.querySelectorAll('[data-theme-pick]')) {
      b.setAttribute('aria-checked', b.dataset.themePick === pref ? 'true' : 'false');
    }
  };
  $('#theme-pick').addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme-pick]');
    if (!b || !Theme || Theme.get() === b.dataset.themePick) return;
    Sound.play('tap');
    Theme.set(b.dataset.themePick);
    paintTheme();
  });
  if (Theme) Theme.onChange(paintTheme);
  paintTheme();
  $('#sound-btn').addEventListener('click', flipSound);
  $('#sound-toggle').addEventListener('click', flipSound);
  paintSound();
  $('#period-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-period]');
    if (!b) return;
    period = b.dataset.period;
    animateCharts = true;
    renderStats();
  });
  const openEdit = (e) => {
    if (e.target.closest('[data-delete]')) return false;
    const item = e.target.closest('[data-session]');
    const s = item && state.sessions.find((x) => x.id === item.dataset.session);
    if (s) editSessionSheet(s);
    return !!s;
  };
  $('#log-list').addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-session]')) { e.preventDefault(); openEdit(e); }
  });
  $('#log-list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-delete]');
    if (!b) { openEdit(e); return; }
    const s = state.sessions.find((x) => x.id === b.dataset.delete);
    if (!s) return;
    const c = courseById(s.courseId);
    const ok = await confirmSheet({
      title: 'Kayıt silinsin mi?',
      message: `${c?.name ?? 'Ders'} · ${T.formatDuration(T.segmentsTotal(s.segments))} · ${T.formatDateLong(s.segments[0].start)}`,
      confirmText: 'Kaydı sil', danger: true,
    });
    if (!ok) return;
    M.deleteSession(state, s.id);
    commit();
    toast('Kayıt silindi.');
  });
  $('#add-course-btn').addEventListener('click', addCourseSheet);
  $('#semester-form').addEventListener('submit', (e) => {
    e.preventDefault();
    try {
      const prev = { ...state.semester };
      const start = $('#sem-start').value, end = $('#sem-end').value;
      M.setSemester(state, start, end);
      const changed = prev.start !== start || prev.end !== end;
      const nm = M.cleanName($('#sem-name').value);
      // Tarihler değiştiyse eski dönemin adı yeni döneme taşınmasın
      if (nm && !(changed && nm === prev.name)) state.semester.name = nm;
      const archived = changed ? M.archiveSemester(state, prev) : null;
      commit();
      toast(archived ? `Dönem kaydedildi. “${archived.name}” geçmiş dönemlere eklendi.` : 'Dönem kaydedildi.');
    } catch (err) {
      if (!(err instanceof M.DataError)) throw err;
      toast(err.message);
    }
  });
  $('#export-btn').addEventListener('click', exportBackup);
  $('#csv-btn').addEventListener('click', exportCSV);
  $('#add-exam-btn').addEventListener('click', examSheet);
  $('#add-sem-btn').addEventListener('click', pastSemesterSheet);
  $('#streak-min').addEventListener('change', (e) => {
    M.setStreakMin(state, Number(e.target.value));
    commit();
    toast('Seri süresi güncellendi.');
  });
  $('#stats-sem').addEventListener('change', (e) => { statsSem = e.target.value; renderStats(); });
  $('#streak-chip').addEventListener('click', () => { Sound.play('pop'); streakSheet(); });
  $('#import-btn').addEventListener('click', () => $('#import-file').click());
  $('#import-file').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    await importBackupFile(f);
  });

  // Başka sekmede/pencerede değişiklik olursa ya da uygulama arka plandan dönerse
  // durumu depodan yeniden oku: süre zaman damgalarından yeniden hesaplanır.
  window.addEventListener('storage', (e) => {
    if (e.key === M.STORAGE_KEY) { reloadFromStorage(); renderAll(); }
  });
  const refresh = () => {
    if (document.visibilityState !== 'visible') return;
    if (!document.querySelector('.sheet')) reloadFromStorage();
    renderAll();
  };
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('pageshow', refresh);
  window.addEventListener('focus', refresh);
  // Bulut: uygulama öne gelince, bağlantı dönünce ve açıkken dakikada bir eşitle
  const pull = () => { if (document.visibilityState === 'visible') sync.schedule(300); };
  document.addEventListener('visibilitychange', pull);
  window.addEventListener('focus', pull);
  window.addEventListener('online', pull);
  setInterval(pull, 60_000);

  let lastW = window.innerWidth, rz;
  window.addEventListener('resize', () => {
    clearTimeout(rz);
    rz = setTimeout(() => { if (window.innerWidth !== lastW) { lastW = window.innerWidth; if (view === 'stats') renderStats(); } }, 150);
  });

  setInterval(tick, 1000);
}

function tick() {
  const t = now();
  const day = T.startOfDay(t);
  if (day !== lastDay) { lastDay = day; renderAll(); return; }
  if (!state.active || state.active.runningSince == null) return;
  if (view === 'home') { renderTimer(); renderHomeNumbers(); }
  else if (Focus.isOpen()) Focus.refresh();
  else if (view === 'stats' && !(Math.floor(t / 1000) % 15)) renderStats();
}

// ---------- Service worker ----------

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
  // Yalnızca kullanıcı "Yenile"ye bastıysa yeniden yükle (ilk kurulumda clients.claim da bu olayı tetikler).
  let wantReload = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!wantReload) return;
    wantReload = false;
    location.reload();
  });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const offer = (worker) => {
      if (!worker || !navigator.serviceWorker.controller) return; // ilk kurulumda sorma
      $('#update-bar').hidden = false;
      $('#update-btn').onclick = () => { wantReload = true; worker.postMessage('SKIP_WAITING'); };
    };
    if (reg.waiting) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch(() => {});
}

// ---------- Başlat ----------

function init() {
  loadFired(); // ilk açılışta (anahtar yoksa) mevcut başarılar sessizce "kutlandı" sayılır
  const r = reloadFromStorage();
  sync = createSync({
    storage: localStorage,
    getState: () => state,
    applyState: applySynced,
    onStatus: () => { if (view === 'settings') renderSync(); },
  });
  if (r.fresh && !r.warnings.length) {
    try { M.save(localStorage, state); } catch { /* yok */ }
  }
  $('#app-version').textContent = APP_VERSION;
  Focus.init({ getData: () => focusData(), onAction: (act) => timerAction(act) });
  bind();
  showView('home');
  if (r.warnings.length) messageSheet('Uyarı', r.warnings[0], r.warnings.slice(1));
  registerSW();
  sync.syncNow();
}

init();
