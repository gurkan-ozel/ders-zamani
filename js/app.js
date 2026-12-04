// Arayüz katmanı. Veri değişiklikleri model.js, hesaplar time.js üzerinden yapılır.
// Kullanıcı verisi DOM'a yalnızca textContent ile yazılır (innerHTML kullanılmaz).

import * as M from './model.js';
import * as T from './time.js';
import { createSync } from './sync.js';

export const APP_VERSION = '1.1.2'; // sw.js içindeki VERSION ile aynı tutulmalı
const SELECTED_KEY = 'dersZamani.seciliDers';

let state;
let view = 'home';
let period = 'week';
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
  el('span', { class: 'cc-line' }, 'Bu hafta', el('b', { text: T.formatDuration(weekTotals.get(c.id) || 0) })))));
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

function renderStats() {
  const t = now();
  const all = sessionsWithActive(t);
  const tiles = $('#stat-tiles');
  tiles.replaceChildren(...PERIODS.map(([k, label]) => {
    const r = T.rangeFor(k, t, state.semester);
    const total = [...T.totalsByCourse(all, r).values()].reduce((a, b) => a + b, 0);
    return el('div', { class: 'tile', 'data-tile': k },
      el('div', { class: 't-label', text: label }),
      el('div', { class: 't-val', text: T.formatDuration(total) }),
      el('div', { class: 't-range', text: rangeLabel(k, r) }));
  }));
  for (const b of document.querySelectorAll('#period-tabs button')) {
    b.setAttribute('aria-selected', b.dataset.period === period ? 'true' : 'false');
  }
  const r = T.rangeFor(period, t, state.semester);
  $('#period-range').textContent = rangeLabel(period, r);
  renderBars($('#period-bars'), T.totalsByCourse(all, r), {
    includeZero: true,
    emptyText: 'Bu aralıkta kayıt yok.',
  });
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
  return el('div', { class: 'log-item', 'data-session': s.id },
    dot(c?.color),
    el('div', { class: 'log-main' },
      el('div', { class: 'log-title', text: c?.name ?? 'Ders' }),
      el('div', { class: 'log-sub' },
        el('span', { text: span }),
        el('span', { class: 'badge' + (manual ? ' manual' : ''), text: manual ? 'Manuel kayıt' : 'Kronometre' }),
        !manual && s.segments.length > 1 ? el('span', { text: `${s.segments.length} parça` }) : null)),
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
        type: 'button', class: 'icon-btn', 'aria-label': `${c.name} dersini sil`, text: '🗑',
        onclick: () => confirmDeleteCourse(c),
      }));
  }));
  if (document.activeElement?.id !== 'sem-start') $('#sem-start').value = state.semester.start;
  if (document.activeElement?.id !== 'sem-end') $('#sem-end').value = state.semester.end;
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

    const form = el('form', { novalidate: true },
      el('h3', { text: 'Çalışma ekle' }),
      el('p', { class: 'muted small', text: 'Kronometresiz yaptığın çalışmayı ekle. Günlük’te “Manuel kayıt” olarak görünür.' }),
      el('label', { class: 'form-field' }, 'Ders', course),
      el('label', { class: 'form-field' }, 'Tarih', date),
      el('div', { class: 'form-field' }, 'Süre', el('div', { class: 'stepper' }, hours, mins)),
      el('label', { class: 'form-field' }, 'Başlangıç saati (isteğe bağlı)', startTime),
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
          hours: Number(hours.value), minutes: Number(mins.value),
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
  const name = M.backupFileName(t);
  const blob = new Blob([text], { type: 'application/json' });
  const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIOS && typeof File === 'function' && navigator.canShare) {
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: name });
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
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
  toast('Yedek indirildi.');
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
      toast(s ? `${courseById(s.courseId).name} · ${T.formatDuration(T.segmentsTotal(s.segments))} kaydedildi.`
        : '1 saniyeden kısa olduğu için kaydedilmedi.');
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
  $('#log-list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-delete]');
    if (!b) return;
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
      M.setSemester(state, $('#sem-start').value, $('#sem-end').value);
      commit();
      toast('Dönem kaydedildi.');
    } catch (err) {
      if (!(err instanceof M.DataError)) throw err;
      toast(err.message);
    }
  });
  $('#export-btn').addEventListener('click', exportBackup);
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
