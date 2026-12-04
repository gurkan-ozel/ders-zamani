// Görsel efektler: alev maskotu (SVG), konfeti, sayı sayma/yuvarlama, kutlama ekranı.
// Yalnızca DOM API'leri; kullanıcı verisi textContent ile yazılır. Animasyonlar transform/opacity.

import * as Sound from './sound.js';

const SVG = 'http://www.w3.org/2000/svg';

export const reducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function el(tag, props = {}, ...children) {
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

export function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) node.setAttribute(k, String(v));
  for (const c of children.flat()) if (c) node.append(c);
  return node;
}

// ---------- Alev maskotu ----------
// Sönük (gri, uykulu) ya da yanan (turuncu, gülümseyen). Sınıflar: .flame, .lit
export function flame({ size = 28, lit = false, face = true } = {}) {
  const s = svg('svg', { viewBox: '0 0 64 80', width: size, height: Math.round(size * 1.25), class: 'flame' + (lit ? ' lit' : ''), 'aria-hidden': 'true', focusable: 'false' },
    svg('g', { class: 'fl-sway' },
      svg('path', { class: 'fl-outer', d: 'M33 3C35 14 44 20 50 30C56 40 57 54 51 63C46 72 39 77 32 77C21 77 11 70 9 57C7 45 13 36 19 28C20 35 23 39 27 40C24 29 26 14 33 3Z' }),
      svg('path', { class: 'fl-shine', d: 'M18 40C14 47 14 56 18 62C15 56 15 48 18 40Z' }),
      svg('g', { class: 'fl-flick' },
        svg('path', { class: 'fl-inner', d: 'M32 31C36 40 45 45 45 57C45 67 39 73 32 73C24 73 19 67 19 59C19 51 24 47 27 42C28 48 30 50 32 50C31 44 30 37 32 31Z' }),
        svg('path', { class: 'fl-core', d: 'M32 53C35 58 39 60 39 65C39 69 36 71 32 71C28 71 25 69 25 65C25 61 29 58 32 53Z' })),
      face ? svg('g', { class: 'fl-face' },
        svg('ellipse', { class: 'fl-eye', cx: 27, cy: 59, rx: 2.4, ry: 3 }),
        svg('ellipse', { class: 'fl-eye', cx: 37, cy: 59, rx: 2.4, ry: 3 }),
        svg('path', { class: 'fl-sleep', d: 'M24.5 59.5q2.5 2 5 0M34.5 59.5q2.5 2 5 0' }),
        svg('path', { class: 'fl-smile', d: 'M29 64.5q3 3 6 0' })) : null));
  return s;
}

// ---------- Sayı sayma ----------
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

export function countUp(node, to, { from = 0, dur = 700, format = (v) => String(Math.round(v)), onStep } = {}) {
  if (reducedMotion() || to === from) { node.textContent = format(to); return Promise.resolve(); }
  return new Promise((resolve) => {
    const t0 = performance.now();
    let last = null;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      const v = from + (to - from) * easeOut(k);
      const txt = format(v);
      if (txt !== last) { node.textContent = txt; last = txt; if (onStep && k < 1) onStep(); }
      if (k < 1) requestAnimationFrame(step);
      else { node.textContent = format(to); resolve(); }
    };
    requestAnimationFrame(step);
  });
}

// Sayaç gibi yuvarlanan sayı: eskisi yukarı kayar, yenisi alttan yaylanarak gelir.
export function rollNumber(from, to, delay = 0) {
  const oldN = el('span', { class: 'roll-n', text: String(from) });
  const newN = el('span', { class: 'roll-n', text: String(to) });
  const box = el('span', { class: 'roll', 'aria-hidden': 'true' }, oldN, newN);
  if (reducedMotion() || from === to) { oldN.remove(); return box; }
  newN.style.opacity = '0';
  setTimeout(() => {
    oldN.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: 'translateY(-70%) scale(.8)', opacity: 0 }],
      { duration: 380, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' });
    newN.animate([{ transform: 'translateY(80%) scale(.7)', opacity: 0 }, { transform: 'translateY(-8%) scale(1.12)', opacity: 1, offset: 0.6 }, { transform: 'none', opacity: 1 }],
      { duration: 620, delay: 140, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
  }, delay);
  return box;
}

// ---------- Konfeti (canvas, kütüphanesiz) ----------
export function confetti(host, { x = 0.5, y = 0.4, colors = ['#ffbd1a', '#0d9c8b', '#ff6589', '#6a58e6'], count = 110, power = 1, spread = Math.PI * 2, angle = -Math.PI / 2, duration = 2600 } = {}) {
  if (reducedMotion()) return;
  const canvas = el('canvas', { class: 'confetti', 'aria-hidden': 'true' });
  host.append(canvas);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = host.clientWidth || innerWidth, H = host.clientHeight || innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const g = canvas.getContext('2d');
  if (!g) { canvas.remove(); return; }
  g.scale(dpr, dpr);
  const ox = W * x, oy = H * y;
  const parts = Array.from({ length: count }, () => {
    const a = angle + (Math.random() - 0.5) * spread;
    const v = (6 + Math.random() * 9) * power;
    return {
      x: ox, y: oy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2,
      w: 6 + Math.random() * 6, h: 8 + Math.random() * 8,
      r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.35,
      tilt: Math.random() * Math.PI, vt: 0.08 + Math.random() * 0.12,
      c: colors[Math.floor(Math.random() * colors.length)],
      shape: Math.random() < 0.3 ? 1 : Math.random() < 0.5 ? 2 : 0,
    };
  });
  const t0 = performance.now();
  let prev = t0;
  const frame = (t) => {
    const dt = Math.min(2.5, (t - prev) / 16.67);
    prev = t;
    const life = (t - t0) / duration;
    g.clearRect(0, 0, W, H);
    for (const p of parts) {
      p.vx *= Math.pow(0.985, dt); p.vy = p.vy * Math.pow(0.985, dt) + 0.32 * dt;
      p.x += p.vx * dt + Math.sin(p.tilt) * 0.6; p.y += p.vy * dt;
      p.r += p.vr * dt; p.tilt += p.vt * dt;
      g.save();
      g.globalAlpha = life > 0.7 ? Math.max(0, 1 - (life - 0.7) / 0.3) : 1;
      g.translate(p.x, p.y);
      g.rotate(p.r);
      g.fillStyle = p.c;
      const sy = Math.cos(p.tilt);
      if (p.shape === 1) { g.beginPath(); g.ellipse(0, 0, p.w / 2, (p.w / 2) * Math.abs(sy) + 0.5, 0, 0, Math.PI * 2); g.fill(); }
      else if (p.shape === 2) { g.fillRect(-p.w / 4, -p.h, p.w / 2, p.h * 2 * Math.abs(sy) + 1); }
      else g.fillRect(-p.w / 2, -p.h / 2 * Math.abs(sy), p.w, p.h * Math.abs(sy) + 1);
      g.restore();
    }
    if (life < 1 && canvas.isConnected) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
}

// ---------- Kutlama ekranı ----------
// spec: { kind: 'streak'|'goal', hero: Node, count?: {from,to}, title, line, badge?, extra?: Node,
//         colors: [], sound: 'fanfare'|'ding', accent?: '#hex' }
export function celebrate(spec) {
  return new Promise((resolve) => {
    const rm = reducedMotion();
    const btn = el('button', { type: 'button', class: 'primary-btn cel-btn', 'data-celebrate-close': '', text: 'Devam' });
    const titleId = 'cel-title-' + Math.random().toString(36).slice(2, 7);
    const body = el('div', { class: 'cel-body' },
      el('div', { class: 'cel-hero' }, el('span', { class: 'cel-ring' }), el('span', { class: 'cel-ring r2' }), spec.hero),
      spec.count ? el('div', { class: 'cel-count' }, rollNumber(spec.count.from, spec.count.to, rm ? 0 : 420)) : null,
      el('h2', { class: 'cel-title', id: titleId, text: spec.title }),
      spec.badge ? el('span', { class: 'cel-badge', text: spec.badge }) : null,
      el('p', { class: 'cel-line', text: spec.line }),
      spec.extra || null);
    const root = el('div', {
      class: `celebrate kind-${spec.kind}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, 'data-celebrate': spec.kind,
      vars: spec.accent ? { '--cel': spec.accent } : {},
    },
    el('div', { class: 'cel-bg' }),
    body,
    el('div', { class: 'cel-actions' }, btn));
    let done = false;
    const close = () => {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey);
      Sound.play('tap');
      if (rm) { root.remove(); resolve(); return; }
      root.classList.add('out');
      setTimeout(() => { root.remove(); resolve(); }, 260);
    };
    const onKey = (e) => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); close(); } };
    root.addEventListener('click', (e) => {
      // Açılıştan hemen sonraki kazara dokunuşları yok say
      if (performance.now() - opened < 450 && e.target !== btn) return;
      close();
    });
    document.addEventListener('keydown', onKey);
    document.body.append(root);
    const opened = performance.now();
    setTimeout(() => { try { btn.focus({ preventScroll: true }); } catch { /* yok */ } }, rm ? 0 : 900);
    Sound.play(spec.sound || 'fanfare');
    Sound.buzz(spec.kind === 'streak' ? [18, 60, 28, 60, 40] : [20, 50, 30]);
    if (!rm) {
      setTimeout(() => {
        const r = spec.hero.getBoundingClientRect();
        const y = (r.top + r.height / 2) / innerHeight;
        confetti(root, { y, colors: spec.colors, count: spec.big ? 170 : 120, power: spec.big ? 1.25 : 1 });
        if (spec.big) {
          setTimeout(() => {
            confetti(root, { x: 0.02, y: 0.85, angle: -Math.PI / 3, spread: 0.9, colors: spec.colors, count: 70, power: 1.4 });
            confetti(root, { x: 0.98, y: 0.85, angle: -2 * Math.PI / 3, spread: 0.9, colors: spec.colors, count: 70, power: 1.4 });
          }, 350);
        }
      }, 380);
    }
  });
}
