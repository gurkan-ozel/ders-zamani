// Arayüz katmanı. Veri değişiklikleri model.js, hesaplar time.js üzerinden yapılır.
// Kullanıcı verisi DOM'a yalnızca textContent ile yazılır (innerHTML kullanılmaz).

import * as M from './model.js';
import * as T from './time.js';
import * as I from './insights.js';
import { createSync } from './sync.js';

export const APP_VERSION = '1.2.0'; // sw.js içindeki VERSION ile aynı tutulmalı
const SELECTED_KEY = 'dersZamani.seciliDers';

let state;
let view = 'home';
let period = 'week';
let statsSem = 'current'; // İstatistik'te seçili dönem: 'current' ya da geçmiş dönemin id'si
let lastDay = T.startOfDay(Date.now());
let sync;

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

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2800);
}

// ---------- Kalıcılık ----------

function commit() {
  try {
    M.save(localStorage, state);
  } catch {
    toast('Kaydedilemedi: cihaz depolama alanı dolu olabilir.');
  }
  renderAll();
  sync.schedule();
}

// Buluttan gelen birleşik durumu uygular (bulut senkronu çağırır).
function applySynced(next) {
  state = next;
  try { M.save(localStorage, state); } catch { /* yer yok */ }
  renderAll();
}

function reloadFromStorage() {
  const r = M.load(localStorage, now());
  state = r.state;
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
}

function renderTimer() {
  const t = now();
  const a = state.active;
  const card = $('#timer-card');
  const running = !!(a && a.runningSince != null);
  card.classList.toggle('running', running);
  $('#clock').textContent = T.formatClock(T.activeElapsed(a, t));
  const status = $('#timer-status');
  if (!a) status.textContent = 'Hazır';
  else if (running) status.textContent = `Çalışılıyor · ${courseById(a.courseId)?.name ?? ''}`;
  else status.textContent = `Duraklatıldı · ${courseById(a.courseId)?.name ?? ''}`;

  const box = $('#timer-actions');
  const mode = !a ? 'idle' : running ? 'running' : 'paused';
  if (box.dataset.mode === mode) return;
  box.dataset.mode = mode;
  box.replaceChildren();
  if (mode === 'idle') {
    box.append(el('button', { type: 'button', class: 'primary-btn', 'data-act': 'start', text: 'Başlat' }));
  } else if (mode === 'running') {
    box.append(
      el('button', { type: 'button', class: 'secondary-btn', 'data-act': 'pause', text: 'Duraklat' }),
      el('button', { type: 'button', class: 'primary-btn', 'data-act': 'finish', text: 'Bitir ve Kaydet' }));
  } else {
    box.append(
      el('button', { type: 'button', class: 'primary-btn', 'data-act': 'resume', text: 'Devam Et' }),
      el('button', { type: 'button', class: 'secondary-btn', 'data-act': 'finish', text: 'Bitir ve Kaydet' }),
      el('button', { type: 'button', class: 'link-btn', 'data-act': 'discard', text: 'Kaydetmeden sıfırla' }));
  }
}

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
  c.goalMin ? goalProgress(weekTotals.get(c.id) || 0, c.goalMin) : null)));

  renderStreak(t, all);
  renderExamCard(t, weekTotals);
}

function goalProgress(ms, goalMin) {
  const goal = goalMin * T.MINUTE;
  const pct = Math.min(100, Math.round((ms / goal) * 100));
  const done = ms >= goal;
  return el('span', { class: 'cc-goal' + (done ? ' done' : ''), 'data-goal': '' },
    el('span', { class: 'cc-goal-track' }, el('span', { class: 'cc-goal-fill', style: { width: `${pct}%` } })),
    el('span', { class: 'cc-goal-text', text: done ? `Hedef tamam · ${T.formatDuration(goal)}` : `Hedef %${pct} · ${T.formatDuration(goal)}` }));
}

function renderStreak(t, all) {
  const chip = $('#streak-chip');
  const minMin = state.settings?.streakMin ?? M.DEFAULT_STREAK_MIN;
  const st = I.streak(all, t, minMin);
  chip.hidden = false;
  const todayMs = T.totalsByCourse(all, T.rangeFor('today', t));
  let today = 0;
  for (const v of todayMs.values()) today += v;
  chip.classList.toggle('done', st.todayDone);
  chip.replaceChildren(
    el('span', { text: st.current > 0 ? `🔥 ${st.current} günlük seri` : '🔥 Seri başlat' }),
    el('span', { class: 'muted', text: st.todayDone ? ' · bugün ✓' : ` · bugün ${Math.floor(today / T.MINUTE)}/${minMin} dk` }));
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

function renderStats() {
  const t = now();
  const all = sessionsWithActive(t);
  const sem = selectedSemester();
  const tiles = $('#stat-tiles');
  tiles.replaceChildren(...PERIODS.map(([k, label]) => {
    const r = T.rangeFor(k, t, k === 'semester' ? sem : state.semester);
    const total = [...T.totalsByCourse(all, r).values()].reduce((a, b) => a + b, 0);
    return el('div', { class: 'tile', 'data-tile': k },
      el('div', { class: 't-label', text: label }),
      el('div', { class: 't-val', text: T.formatDuration(total) }),
      el('div', { class: 't-range', text: rangeLabel(k, r) }));
  }));
  for (const b of document.querySelectorAll('#period-tabs button')) {
    b.setAttribute('aria-selected', b.dataset.period === period ? 'true' : 'false');
  }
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
  $('#period-range').textContent = rangeLabel(period, r);
  renderBars($('#period-bars'), T.totalsByCourse(all, r), {
    includeZero: true,
    emptyText: 'Bu aralıkta kayıt yok.',
  });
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
      type: 'button', class: 'trend-col' + (i === weeks.length - 1 ? ' current' : ''),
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
    cols.push(el('div', { class: 'heat-col' }, cells));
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
        type: 'button', class: 'goal-btn' + (c.goalMin ? ' set' : ''), 'data-goal-btn': c.id,
        'aria-label': `${c.name} haftalık hedef`,
        text: c.goalMin ? `🎯 ${T.formatDuration(c.goalMin * T.MINUTE)}` : '🎯 Hedef',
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
  const sheet = el('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true' }, el('div', { class: 'grab' }));
  const backdrop = el('div', { class: 'sheet-backdrop' }, sheet);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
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
  productivity: ['Ne kadar verim aldın?', '1 hiç · 10 çok'],
};
const MOOD_LABELS = ['Berbat', 'Kötü', 'İdare eder', 'İyi', 'Süper'];

// Hepsi isteğe bağlı: seçili olana tekrar dokunmak seçimi kaldırır.
function reflectionFields(initial = {}) {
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
  const scales = M.RATING_KEYS.map((k) => el('div', { class: 'form-field scale-field', 'data-scale': k },
    el('span', { class: 'scale-q' }, RATING_QUESTIONS[k][0], el('span', { class: 'scale-hint', text: RATING_QUESTIONS[k][1] })),
    toggleRow('scale-row', Array.from({ length: 10 }, (_, i) => ({ text: String(i + 1), 'aria-label': `${RATING_QUESTIONS[k][0]} ${i + 1}` })),
      (i) => val.ratings[k] === i + 1, (i) => { if (val.ratings[k] === i + 1) delete val.ratings[k]; else val.ratings[k] = i + 1; })));
  const note = el('textarea', {
    class: 'input textarea', id: 'r-note', maxlength: M.MAX_NOTE, rows: 2,
    placeholder: 'Ne çalıştın? (örn. Ch. 4 problem seti)',
  });
  note.value = initial.note || '';
  const node = el('div', { class: 'reflection' },
    el('div', { class: 'form-field' }, 'Nasıl hissettin?', moodRow),
    scales,
    el('label', { class: 'form-field' }, 'Not', note));
  return { node, value: () => ({ note: note.value, mood: val.mood, ratings: { ...val.ratings } }) };
}

const hasReflection = (s) => !!(s.note || s.mood || (s.ratings && Object.keys(s.ratings).length));

// Kronometre bitince açılır. Oturum zaten kaydedildi; bu pencere yalnızca değerlendirme ekler.
function reflectionSheet(session) {
  openSheet((sheet, close) => {
    const c = courseById(session.courseId);
    const f = reflectionFields(session);
    sheet.append(
      el('h3', { text: 'Oturum nasıldı?' }),
      el('p', { class: 'muted small', text: `${c?.name ?? 'Ders'} · ${T.formatDuration(T.segmentsTotal(session.segments))} kaydedildi. Değerlendirme isteğe bağlı; boş bırakabilirsin.` }),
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
      el('details', { class: 'reflect-details', open: hasReflection(s) },
        el('summary', { text: 'Değerlendirme (isteğe bağlı)' }), f.node),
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
        commit();
        close();
        toast('Kayıt güncellendi.');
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
      el('details', { class: 'reflect-details' },
        el('summary', { text: 'Değerlendirme (isteğe bağlı)' }), f.node),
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
        commit();
        close();
        toast(`${courseById(s.courseId).name} · ${T.formatDuration(T.segmentsTotal(s.segments))} eklendi.`);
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
    const cur = c.goalMin || 0;
    const hours = el('select', { class: 'select', id: 'g-hours', 'aria-label': 'Saat' },
      Array.from({ length: 61 }, (_, i) => el('option', { value: i, text: `${i} saat` })));
    hours.value = String(Math.min(60, Math.floor(cur / 60)) || (cur ? 0 : 5));
    const mins = el('select', { class: 'select', id: 'g-mins', 'aria-label': 'Dakika' },
      [0, 15, 30, 45].map((m) => el('option', { value: m, text: `${m} dakika` })));
    mins.value = String([0, 15, 30, 45].includes(cur % 60) ? cur % 60 : 0);
    const error = el('p', { class: 'error', hidden: true });
    const save = (m) => {
      try {
        M.setCourseGoal(state, c.id, m);
        commit();
        close();
        toast(m ? `${c.name}: haftalık hedef ${T.formatDuration(m * T.MINUTE)}.` : `${c.name}: hedef kaldırıldı.`);
      } catch (err) {
        if (!(err instanceof M.DataError)) throw err;
        error.textContent = err.message; error.hidden = false;
      }
    };
    const form = el('form', { novalidate: true },
      el('h3', { text: `${c.name} · haftalık hedef` }),
      el('p', { class: 'muted small', text: 'Hafta pazartesi başlar. İlerleme ana sayfadaki ders kartında görünür.' }),
      el('div', { class: 'form-field' }, 'Hedef', el('div', { class: 'stepper' }, hours, mins)),
      error,
      el('div', { class: 'actions' },
        el('button', { type: 'submit', class: 'primary-btn', text: 'Kaydet' }),
        c.goalMin ? el('button', { type: 'button', class: 'ghost-btn', text: 'Hedefi kaldır', onclick: () => save(0) }) : null,
        el('button', { type: 'button', class: 'ghost-btn', text: 'Vazgeç', onclick: close })));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const m = Number(hours.value) * 60 + Number(mins.value);
      if (m === 0) { error.textContent = 'Hedef 0 olamaz. Kaldırmak için “Hedefi kaldır”a bas.'; error.hidden = false; return; }
      save(m);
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
  for (const col of M.PALETTE) {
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
    let color = M.PALETTE[state.courses.length % M.PALETTE.length];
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

function showView(name) {
  view = name;
  for (const sec of document.querySelectorAll('.view')) sec.hidden = sec.dataset.view !== name;
  for (const b of document.querySelectorAll('#tabbar button')) {
    if (b.dataset.tab === name) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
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

function timerAction(act) {
  const t = now();
  try {
    if (act === 'start') {
      M.startTimer(state, $('#timer-course').value, t);
      setSelectedCourse(state.active.courseId);
    } else if (act === 'pause') M.pauseTimer(state, t);
    else if (act === 'resume') M.resumeTimer(state, t);
    else if (act === 'finish') {
      const s = M.finishTimer(state, t);
      if (s) setTimeout(() => reflectionSheet(s), 0);
      else toast('1 saniyeden kısa olduğu için kaydedilmedi.');
    }
  } catch (e) {
    if (!(e instanceof M.DataError)) throw e;
    toast(e.message);
  }
  commit();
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
  });
  $('#course-cards').addEventListener('click', (e) => {
    const b = e.target.closest('[data-course]');
    if (!b) return;
    if (state.active) {
      if (state.active.courseId !== b.dataset.course) toast('Ders değiştirmek için önce kronometreyi bitirin.');
      return;
    }
    setSelectedCourse(b.dataset.course);
    renderHome();
  });
  $('#period-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-period]');
    if (!b) return;
    period = b.dataset.period;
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
  $('#streak-chip').addEventListener('click', () => {
    const b = $('#streak-chip').dataset;
    const minMin = state.settings?.streakMin ?? M.DEFAULT_STREAK_MIN;
    messageSheet('Seri', `Günde en az ${T.formatDuration(minMin * T.MINUTE)} çalıştığın ardışık günler. Her hafta 1 gün dinlenme hakkın var; o gün seriyi bozmaz.`, [
      `Şimdiki seri: ${b.current} gün`,
      `En uzun seri: ${b.best} gün`,
      b.rest ? 'Bu haftaki dinlenme hakkını kullandın.' : 'Bu hafta dinlenme hakkın duruyor.',
      'Süreyi Ayarlar → Seri bölümünden değiştirebilirsin.',
    ]);
  });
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

  setInterval(tick, 1000);
}

function tick() {
  const t = now();
  const day = T.startOfDay(t);
  if (day !== lastDay) { lastDay = day; renderAll(); return; }
  if (!state.active || state.active.runningSince == null) return;
  if (view === 'home') { renderTimer(); renderHomeNumbers(); }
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
  bind();
  showView('home');
  if (r.warnings.length) messageSheet('Uyarı', r.warnings[0], r.warnings.slice(1));
  registerSW();
  sync.syncNow();
}

init();
