// Odak modu: kronometre kartında halka yerine sahne (Halka / Çamaşır / Yağmur / Kum) ve tam ekran "Odak modu".
// Görünüm tercihi eşitlenmeyen dersZamani.odak anahtarında. Ortam sesi ambient.js (dersZamani.ortam) ile.
// Pil: sahneler duraklatılınca, sekme gizlenince, görünmezken ya da "hareketi azalt" açıkken durur.

import { el, svg } from './fx.js';
import { createScene, SCENES } from './scenes.js';
import * as Ambient from './ambient.js';

export const VIEW_KEY = 'dersZamani.odak';
const VIEWS = ['ring', 'wash', 'rain', 'sand'];
const VIEW_LABEL = { ring: 'Halka', wash: 'Çamaşır', rain: 'Yağmur', sand: 'Kum' };

let view = 'ring';
try { const v = localStorage.getItem(VIEW_KEY); if (VIEWS.includes(v)) view = v; } catch { /* yok */ }

let getData = () => null;
let onAction = () => {};
const inlineScenes = {};   // kind -> sahne (bir kez kurulur)
let inlineKind = null;
let full = null;           // { root, scene, kind, ... }
let lastData = null;

export const currentView = () => view;
export const isOpen = () => !!full;

// ---------- simgeler ----------
const ICON = {
  ring: () => [svg('circle', { cx: 12, cy: 12, r: 7.5 }), svg('path', { d: 'M12 4.5a7.5 7.5 0 0 1 7.5 7.5', class: 'hi' })],
  wash: () => [svg('rect', { x: 4.5, y: 3.5, width: 15, height: 17, rx: 4 }), svg('circle', { cx: 12, cy: 13, r: 4.2 }), svg('path', { d: 'M7.5 7h3' })],
  rain: () => [svg('path', { d: 'M7 13.5a4 4 0 0 1 .6-8 5 5 0 0 1 9.4 1.6 3.3 3.3 0 0 1-.6 6.4z' }), svg('path', { d: 'M8.5 16.5l-1 2.5M12.5 16.5l-1 2.5M16.5 16.5l-1 2.5' })],
  sand: () => [svg('path', { d: 'M6.5 3.5h11M6.5 20.5h11M7.5 3.5c0 4.5 4.5 5.5 4.5 8.5s-4.5 4-4.5 8.5M16.5 3.5c0 4.5-4.5 5.5-4.5 8.5s4.5 4 4.5 8.5' })],
  expand: () => [svg('path', { d: 'M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15' })],
  close: () => [svg('path', { d: 'M6 6l12 12M18 6L6 18' })],
  play: () => [svg('path', { d: 'M8 5.5v13a1 1 0 0 0 1.5.86l10.6-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z', class: 'fillc' })],
  pause: () => [svg('path', { d: 'M7 5h3.2v14H7zM13.8 5H17v14h-3.2z', class: 'fillc' })],
  check: () => [svg('path', { d: 'M9.5 16.2 5.3 12l-1.8 1.8 6 6 11-11-1.8-1.8z', class: 'fillc' })],
  speakerOff: () => [svg('path', { d: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z', class: 'fillc' }), svg('path', { d: 'M16 9.5l5 5M21 9.5l-5 5' })],
  speaker: () => [svg('path', { d: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z', class: 'fillc' }), svg('path', { d: 'M15.5 9.2a4 4 0 0 1 0 5.6M18 6.8a7.5 7.5 0 0 1 0 10.4' })],
  drop: () => [svg('path', { d: 'M12 2.5c3.3 4.3 6.5 8 6.5 11.5a6.5 6.5 0 0 1-13 0c0-3.5 3.2-7.2 6.5-11.5z', class: 'fillc' })],
  grid: () => [svg('rect', { x: 4, y: 4, width: 7, height: 7, rx: 2, class: 'fillc' }), svg('rect', { x: 13, y: 4, width: 7, height: 7, rx: 2, class: 'fillc', opacity: '.35' }), svg('rect', { x: 4, y: 13, width: 7, height: 7, rx: 2, class: 'fillc' }), svg('rect', { x: 13, y: 13, width: 7, height: 7, rx: 2, class: 'fillc' })],
  glass: () => [svg('path', { d: 'M6 3h12v2c0 3-3 5-4.5 7 1.5 2 4.5 4 4.5 7v2H6v-2c0-3 3-5 4.5-7C9 10 6 8 6 5z', class: 'fillc' })],
};
const icon = (name, cls = 'ico') => svg('svg', { viewBox: '0 0 24 24', class: cls, 'aria-hidden': 'true', focusable: 'false' }, ICON[name]());
const TIE_ICON = { wash: 'drop', rain: 'grid', sand: 'glass' };

function setView(v) {
  if (!VIEWS.includes(v)) return;
  view = v;
  try { localStorage.setItem(VIEW_KEY, v); } catch { /* yok */ }
}

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// Sahne hareketi: yalnızca görünür, çalışan ve sekme önündeyken
function setMoving(scene, moving) {
  if (!scene) return;
  scene.root.classList.toggle('still', !moving || reduced());
}

// ---------- kronometre kartı ----------

export function init(opts) {
  getData = opts.getData;
  onAction = opts.onAction;
  const pick = document.getElementById('view-pick');
  pick.append(...VIEWS.map((v) => el('button', {
    type: 'button', role: 'radio', 'data-view-pick': v, 'aria-label': `Görünüm: ${VIEW_LABEL[v]}`,
  }, icon(v), el('span', { text: VIEW_LABEL[v] }))));
  pick.addEventListener('click', (e) => {
    const b = e.target.closest('[data-view-pick]');
    if (!b) return;
    setView(b.dataset.viewPick);
    refresh();
  });
  document.getElementById('focus-open').prepend(icon('expand'));
  document.getElementById('focus-open').addEventListener('click', () => open());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      Ambient.stop(true);
      for (const sc of Object.values(inlineScenes)) setMoving(sc, false);
      if (full) setMoving(full.scene, false);
    } else {
      refresh();
      if (full && lastData?.running && Ambient.isOn()) Ambient.play(full.kind);
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && full) close(); });
  Ambient.onChange(paintAmbient);
}

// Her saniye (ve durum değişince) çağrılır.
export function refresh() {
  const d = getData();
  lastData = d;
  const card = document.getElementById('timer-card');
  const active = !!d?.active;
  card.classList.toggle('has-view', active);
  document.getElementById('view-tools').hidden = !active;
  const kind = active && view !== 'ring' ? view : null;
  card.classList.toggle('scene-on', !!kind);
  card.dataset.scene = kind || '';
  document.querySelectorAll('#view-pick [data-view-pick]').forEach((b) => b.setAttribute('aria-checked', b.dataset.viewPick === view ? 'true' : 'false'));
  const box = document.getElementById('scene-box');
  if (kind !== inlineKind) {
    inlineKind = kind;
    if (kind) {
      if (!inlineScenes[kind]) inlineScenes[kind] = createScene(kind);
      box.replaceChildren(inlineScenes[kind].root);
      inlineScenes[kind].root.classList.remove('enter'); void box.offsetWidth; inlineScenes[kind].root.classList.add('enter');
    } else box.replaceChildren();
  }
  for (const [k, sc] of Object.entries(inlineScenes)) {
    if (k !== kind) setMoving(sc, false);
  }
  if (kind) {
    const sc = inlineScenes[kind];
    sc.update(d);
    setMoving(sc, d.running && !document.hidden && !full);
  }
  if (full) {
    if (!active) { close(); return; }
    paintFull(d);
  }
}

// ---------- tam ekran ----------

function open() {
  const d = getData();
  if (!d?.active || full) return;
  const kind = view !== 'ring' ? view : 'wash';
  if (view === 'ring') setView(kind);
  const root = el('div', { class: 'focus', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Odak modu', 'data-focus': '' });
  const closeBtn = el('button', { type: 'button', class: 'f-icon', 'aria-label': 'Odak modunu kapat', 'data-focus-close': '', onclick: () => close() }, icon('close'));
  const chip = el('span', { class: 'f-course' }, el('i'), el('span', { class: 'f-course-name' }));
  const ambBtn = el('button', { type: 'button', class: 'amb-btn', 'data-ambient': '', onclick: toggleAmbient },
    el('span', { class: 'eq', 'aria-hidden': 'true' }, el('i'), el('i'), el('i')), icon('speakerOff', 'ico off'), el('span', { class: 'amb-label' }));
  const vol = el('input', { type: 'range', min: 0, max: 100, step: 1, class: 'amb-vol', 'aria-label': 'Ortam sesi seviyesi', 'data-ambient-vol': '' });
  vol.value = String(Math.round(Ambient.volume() * 100));
  vol.addEventListener('input', () => Ambient.setVolume(Number(vol.value) / 100));
  const volWrap = el('label', { class: 'amb-vol-wrap' }, icon('speaker', 'ico spk'), vol);
  const stage = el('div', { class: 'f-stage' });
  const picks = el('div', { class: 'f-picks', role: 'radiogroup', 'aria-label': 'Sahne' }, Object.keys(SCENES).map((k) =>
    el('button', { type: 'button', role: 'radio', 'data-scene-pick': k, onclick: () => switchScene(k) }, icon(k), el('span', { text: SCENES[k].label }))));
  const clock = el('div', { class: 'f-clock', 'aria-live': 'off' });
  const sub = el('div', { class: 'f-sub' });
  const tie = el('div', { class: 'f-tie' });
  const actions = el('div', { class: 'f-actions' });
  actions.addEventListener('click', (e) => {
    const b = e.target.closest('[data-f-act]');
    if (!b) return;
    const act = b.dataset.fAct;
    if (act === 'pause') Ambient.stop();
    if (act === 'finish') { close(); onAction('finish'); return; }
    onAction(act);
    if (act === 'resume' && Ambient.isOn()) Ambient.play(full.kind);
  });
  root.append(
    el('div', { class: 'f-top' }, closeBtn, el('span', { class: 'f-title' }, el('i', { class: 'live' }), 'Odak modu'), ambBtn),
    el('div', { class: 'f-row2' }, chip, volWrap),
    stage, picks,
    el('div', { class: 'f-timer' }, clock, sub, tie),
    actions);
  document.body.append(root);
  document.documentElement.classList.add('focus-lock');
  full = { root, stage, chip, clock, sub, tie, actions, ambBtn, vol, volWrap, picks, kind: null, scene: null, mode: '' };
  switchScene(kind, true);
  for (const sc of Object.values(inlineScenes)) setMoving(sc, false);
  paintAmbient();
  if (Ambient.isOn() && d.running) Ambient.play(kind);
  closeBtn.focus({ preventScroll: true });
}

function switchScene(kind, first = false) {
  if (!full || !SCENES[kind]) return;
  if (full.kind === kind && !first) return;
  full.kind = kind;
  setView(kind);
  full.scene = createScene(kind);
  full.stage.replaceChildren(full.scene.root);
  full.scene.root.classList.add('enter');
  full.picks.querySelectorAll('[data-scene-pick]').forEach((b) => b.setAttribute('aria-checked', b.dataset.scenePick === kind ? 'true' : 'false'));
  full.tie.replaceChildren();
  if (Ambient.isPlaying()) Ambient.play(kind);
  paintAmbient();
  refresh();
}

function paintFull(d) {
  const f = full;
  f.root.classList.toggle('running', d.running);
  f.root.classList.toggle('paused', !d.running);
  f.chip.style.setProperty('--c', d.color);
  f.chip.querySelector('.f-course-name').textContent = d.courseName;
  if (f.clock.textContent !== d.clock) {
    f.clock.replaceChildren(...d.clock.split(':').flatMap((x, i) => (i ? [el('span', { class: 'colon', text: ':' }), x] : [x])));
  }
  f.sub.textContent = `Bugün ${d.todayText} / ${d.goalText}`;
  const pct = Math.round(d.progress * 100);
  const tieText = `${f.scene.tie} · hedefin `;
  const key = `${f.kind}|${pct}`;
  if (f.tie.dataset.k !== key) {
    f.tie.dataset.k = key;
    f.tie.replaceChildren(icon(TIE_ICON[f.kind]), el('span', {}, tieText, el('b', { text: `%${pct}` }), d.progress >= 1 ? ' · tamam!' : ''));
    f.tie.classList.toggle('done', d.progress >= 1);
  }
  f.scene.update(d);
  setMoving(f.scene, d.running && !document.hidden);
  const mode = d.running ? 'running' : 'paused';
  if (f.mode !== mode) {
    f.mode = mode;
    const btn = (cls, act, text, ic) => el('button', { type: 'button', class: `${cls} btn-ico`, 'data-f-act': act }, icon(ic, ''), text);
    f.actions.replaceChildren(d.running
      ? btn('secondary-btn', 'pause', 'Duraklat', 'pause')
      : btn('primary-btn', 'resume', 'Devam Et', 'play'),
    btn(d.running ? 'primary-btn' : 'secondary-btn', 'finish', 'Bitir ve Kaydet', 'check'));
  }
}

export function close() {
  if (!full) return;
  Ambient.stop();
  const f = full;
  full = null;
  document.documentElement.classList.remove('focus-lock');
  if (reduced()) f.root.remove();
  else {
    f.root.classList.add('leaving');
    setTimeout(() => f.root.remove(), 260);
  }
  refresh();
}

function toggleAmbient() {
  if (!full) return;
  if (Ambient.isPlaying()) { Ambient.setOn(false); return; }
  Ambient.setOn(true);
  if (lastData?.running) Ambient.play(full.kind);
  else paintAmbient();
}

function paintAmbient() {
  if (!full) return;
  const playing = Ambient.isPlaying();
  const on = Ambient.isOn();
  full.ambBtn.classList.toggle('on', playing);
  full.ambBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  full.ambBtn.setAttribute('aria-label', playing ? `Ortam sesi: ${SCENES[full.kind].sound} (kapatmak için dokun)` : 'Ortam sesini aç');
  full.ambBtn.querySelector('.amb-label').textContent = playing ? SCENES[full.kind].sound : on ? 'Ortam açık' : 'Ortam sesi';
  full.volWrap.hidden = !on;
  full.root.classList.toggle('amb-on', on);
  full.vol.value = String(Math.round(Ambient.volume() * 100));
}
