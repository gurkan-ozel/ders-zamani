// Odak sahneleri: çamaşır makinesi, yağmurlu oda, kum kavanozu.
// Düz SVG (createElementNS); hareket yalnızca CSS transform/opacity ile (styles.css → .scn).
// update(data) gerçek veriyle çağrılır: bugünün toplamı / günlük hedef, aktif dersin rengi, bugünün ders katmanları.

const NS = 'http://www.w3.org/2000/svg';
let uid = 0;

// s('rect', { x: 1, cls: 'a', cc: '#fff' }, parent) — cc: ders rengi (CSS değişkeni --cc; koyu temada açılır)
function s(tag, attrs = {}, parent, text) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null) continue;
    if (k === 'cls') n.setAttribute('class', v);
    else if (k === 'cc') n.style.setProperty('--cc', v);
    else if (k === 'delay') n.style.animationDelay = v;
    else if (k === 'dur') n.style.animationDuration = v;
    else if (k === 'dx') n.style.setProperty('--dx', v);
    else n.setAttribute(k, String(v));
  }
  if (text != null) n.textContent = text;
  if (parent) parent.appendChild(n);
  return n;
}

function rng(seed) {
  let x = seed;
  return () => (x = (x * 16807) % 2147483647) / 2147483647;
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const HM = (ms) => {
  const m = Math.floor(ms / 60000), h = Math.floor(m / 60), r = m % 60;
  return h ? (r ? `${h} sa ${r} dk` : `${h} sa`) : `${r} dk`;
};

// ============ 1 · Çamaşır makinesi ============
function wash() {
  const p = `wm${++uid}`;
  const root = s('svg', { viewBox: '0 0 361 420', cls: 'scn scn-wash', role: 'img', preserveAspectRatio: 'xMidYMid meet' });
  const defs = s('defs', {}, root);
  const rg = s('radialGradient', { id: `${p}-glass`, cx: '.4', cy: '.35', r: '.8' }, defs);
  s('stop', { offset: 0, 'stop-color': 'var(--glass-a)' }, rg); s('stop', { offset: 1, 'stop-color': 'var(--glass-b)' }, rg);
  const bg = s('linearGradient', { id: `${p}-body`, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
  s('stop', { offset: 0, 'stop-color': 'var(--wm-body)' }, bg); s('stop', { offset: 1, 'stop-color': 'var(--wm-body-2)' }, bg);
  const wb = s('linearGradient', { id: `${p}-bg`, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
  s('stop', { offset: 0, 'stop-color': 'var(--tint-1)' }, wb); s('stop', { offset: 1, 'stop-color': 'var(--surface)' }, wb);
  const pat = s('pattern', { id: `${p}-tiles`, width: 30, height: 30, patternUnits: 'userSpaceOnUse' }, defs);
  s('rect', { x: 1, y: 1, width: 28, height: 28, rx: 7, fill: 'var(--tile)' }, pat);
  const clip = s('clipPath', { id: `${p}-clip` }, defs); s('circle', { cx: 180.5, cy: 242, r: 88 }, clip);
  const flt = s('filter', { id: `${p}-soft`, x: '-20%', y: '-20%', width: '140%', height: '140%' }, defs);
  s('feDropShadow', { dx: 0, dy: 10, stdDeviation: 10, 'flood-color': '#342454', 'flood-opacity': '.16' }, flt);

  s('rect', { width: 361, height: 420, fill: `url(#${p}-bg)` }, root);
  s('rect', { width: 361, height: 392, fill: `url(#${p}-tiles)` }, root);
  s('rect', { y: 392, width: 361, height: 28, fill: 'var(--floor)' }, root);
  s('ellipse', { cls: 'wm-shadow', cx: 180.5, cy: 393, rx: 128, ry: 6, fill: '#24212d', opacity: '.10' }, root);
  // gölge sabit (filtre hareket etmez), gövde hafifçe sallanır
  s('rect', { x: 48, y: 24, width: 265, height: 360, rx: 46, fill: 'var(--wm-body)', filter: `url(#${p}-soft)` }, root);
  const bob = s('g', { cls: 'wm-bob' }, root);
  s('rect', { x: 76, y: 376, width: 30, height: 16, rx: 7, fill: 'var(--wm-bezel)' }, bob);
  s('rect', { x: 255, y: 376, width: 30, height: 16, rx: 7, fill: 'var(--wm-bezel)' }, bob);
  s('rect', { x: 48, y: 24, width: 265, height: 360, rx: 46, fill: `url(#${p}-body)` }, bob);
  s('rect', { x: 48.75, y: 24.75, width: 263.5, height: 358.5, rx: 45.25, fill: 'none', stroke: 'var(--line-strong)', 'stroke-width': 1.5 }, bob);
  // panel: ekran, ışık, yüz, düğme
  s('rect', { x: 72, y: 44, width: 96, height: 40, rx: 14, fill: 'var(--lcd)' }, bob);
  const lcd = s('text', { x: 120, y: 71, 'text-anchor': 'middle', cls: 'lcd' }, bob, '00:00');
  s('circle', { cls: 'led', cx: 186, cy: 64, r: 4, fill: 'var(--accent)' }, bob);
  s('ellipse', { cls: 'blink fb', cx: 216, cy: 60, rx: 3.6, ry: 5, fill: 'var(--face)' }, bob);
  s('ellipse', { cls: 'blink fb', cx: 240, cy: 60, rx: 3.6, ry: 5, fill: 'var(--face)' }, bob);
  const mouth = s('path', { d: 'M221 70 q7 6 14 0', fill: 'none', stroke: 'var(--face)', 'stroke-width': 2.6, 'stroke-linecap': 'round' }, bob);
  s('ellipse', { cx: 208, cy: 71, rx: 5, ry: 3, fill: 'var(--cheek)', opacity: '.55' }, bob);
  s('ellipse', { cx: 248, cy: 71, rx: 5, ry: 3, fill: 'var(--cheek)', opacity: '.55' }, bob);
  s('circle', { cx: 282, cy: 64, r: 17, fill: 'var(--wm-body-2)', stroke: 'var(--line-strong)', 'stroke-width': 1.5 }, bob);
  s('rect', { x: 280, y: 50, width: 4, height: 12, rx: 2, fill: 'var(--muted)' }, bob);
  s('rect', { x: 70, y: 102, width: 221, height: 3, rx: 1.5, fill: 'var(--line)' }, bob);
  // kapak + hedef halkası
  const C = 2 * Math.PI * 108;
  s('circle', { cx: 180.5, cy: 242, r: 120, fill: 'var(--wm-rim)' }, bob);
  s('circle', { cx: 180.5, cy: 242, r: 108, fill: 'none', stroke: 'var(--ring-track)', 'stroke-width': 11 }, bob);
  const ring = s('circle', { cls: 'wm-ring', cx: 180.5, cy: 242, r: 108, fill: 'none', 'stroke-width': 11, 'stroke-linecap': 'round', transform: 'rotate(-90 180.5 242)', 'stroke-dasharray': `0.01 ${C}` }, bob);
  s('circle', { cx: 180.5, cy: 242, r: 97, fill: 'var(--wm-bezel)' }, bob);
  s('circle', { cx: 180.5, cy: 242, r: 88, fill: `url(#${p}-glass)` }, bob);
  const inner = s('g', { 'clip-path': `url(#${p}-clip)` }, bob);
  const perf = s('g', { cls: 'perf' }, inner);
  for (let i = 0; i < 28; i++) { const a = i / 28 * Math.PI * 2; s('circle', { cx: 180.5 + Math.cos(a) * 80, cy: 242 + Math.sin(a) * 80, r: 2.4, fill: 'var(--perf)' }, perf); }
  for (let i = 0; i < 16; i++) { const a = (i + .5) / 16 * Math.PI * 2; s('circle', { cx: 180.5 + Math.cos(a) * 66, cy: 242 + Math.sin(a) * 66, r: 1.8, fill: 'var(--perf)' }, perf); }
  // su: dalgalar 0 seviyesinde çizilir, grup yükseltilir (yalnızca transform)
  const water = s('g', { cls: 'wm-water' }, inner);
  const wave = (y, amp) => { let d = `M60 ${y}`; for (let x = 60; x < 360; x += 60) d += ` q15 ${-amp} 30 0 t30 0`; return d + ' V520 H60z'; };
  s('path', { cls: 'wave-b', d: wave(332, 5), fill: 'var(--water)', opacity: '.22' }, water);
  s('path', { cls: 'wave-f', d: wave(338, 6), fill: 'var(--water)', opacity: '.30' }, water);
  const drum = s('g', { cls: 'drum' }, inner);
  const cloth = (x, y, cls, build) => { const g = s('g', { transform: `translate(${x} ${y})` }, drum); const w = s('g', { cls: `wob ${cls} fb` }, g); build(w); return w; };
  const shirt = [], sock = [], towel = [], ball = [];
  cloth(180.5, 186, '', (w) => {
    shirt.push(s('path', { cls: 'ccf', d: 'M-17 -10 l8 -6 h18 l8 6 l-5 8 h-4 v20 a3 3 0 0 1 -3 3 h-14 a3 3 0 0 1 -3 -3 v-20 h-4z' }, w));
    s('path', { d: 'M-5 -16 q5 5 10 0', fill: 'none', stroke: '#fff', 'stroke-opacity': '.6', 'stroke-width': 2, 'stroke-linecap': 'round' }, w);
  });
  cloth(232, 270, 'b', (w) => {
    sock.push(s('path', { cls: 'ccf', d: 'M-6 -16 h11 v14 l9 6 a5 5 0 0 1 -4 9 l-14 -6 a4 4 0 0 1 -2 -4z' }, w));
    s('rect', { x: -6, y: -16, width: 11, height: 4, rx: 2, fill: '#fff', opacity: '.55' }, w);
  });
  cloth(132, 274, 'c', (w) => {
    towel.push(s('rect', { cls: 'ccf', x: -17, y: -11, width: 34, height: 22, rx: 7 }, w));
    s('rect', { x: -17, y: -3, width: 34, height: 3, fill: '#fff', opacity: '.5' }, w);
    s('rect', { x: -17, y: 4, width: 34, height: 2, fill: '#fff', opacity: '.35' }, w);
  });
  cloth(206, 220, 'c', (w) => {
    ball.push(s('circle', { cls: 'ccf', r: 7 }, w));
    s('circle', { r: 3, fill: '#fff', opacity: '.5' }, w);
  });
  const bub = s('g', {}, inner);
  [[128, 4, 0], [150, 2.5, -.6], [171, 5, -1.5], [195, 3, -2.2], [214, 4.5, -.9], [236, 2.5, -2.7], [142, 3, -1.9], [224, 3.5, -.3], [186, 2, -2.9], [160, 3.5, -1.2]].forEach(([x, r, d]) => {
    s('circle', { cls: 'bub', cx: x, cy: 318, r, fill: 'var(--foam)', 'fill-opacity': '.35', stroke: 'var(--foam)', 'stroke-width': 1.4, delay: `${d}s`, dur: `${2.6 + r * 0.2}s` }, bub);
  });
  s('path', { d: 'M120 190 a78 78 0 0 1 52 -34', fill: 'none', stroke: '#fff', 'stroke-opacity': '.75', 'stroke-width': 7, 'stroke-linecap': 'round' }, bob);
  s('circle', { cx: 114, cy: 206, r: 4, fill: '#fff', opacity: '.7' }, bob);
  s('circle', { cx: 180.5, cy: 242, r: 88, fill: 'none', stroke: '#000', 'stroke-opacity': '.08', 'stroke-width': 3 }, bob);
  s('rect', { x: 291, y: 222, width: 12, height: 40, rx: 6, fill: 'var(--wm-bezel)' }, bob);

  let lastP = -1;
  return {
    root,
    tie: 'Su seviyesi',
    update(d) {
      const cols = d.colors;
      const set = (arr, c) => arr.forEach((n) => n.style.setProperty('--cc', c));
      set(shirt, d.color); set(sock, cols[1] || cols[0]); set(towel, cols[2] || cols[0]); set(ball, cols[3] || cols[1] || cols[0]);
      lcd.textContent = d.lcd;
      const pr = clamp01(d.progress);
      if (Math.abs(pr - lastP) > 0.0005) {
        lastP = pr;
        ring.setAttribute('stroke-dasharray', `${Math.max(0.01, C * pr)} ${C}`);
        water.style.transform = `translateY(${-pr * 150}px)`;
      }
      root.classList.toggle('done', d.progress >= 1);
      mouth.setAttribute('d', d.progress >= 1 ? 'M219 68 q9 10 18 0' : 'M221 70 q7 6 14 0');
      root.setAttribute('aria-label', `Dönen çamaşır makinesi; su seviyesi günlük hedefin yüzde ${Math.round(d.progress * 100)}'i`);
    },
  };
}

// ============ Gün döngüsü (yağmur sahnesi) ============
// Güneş 06:00'da doğar, 12:00'de tepe noktasında (türev 0), 18:00'de batar; gece ay aynı parabolü izler.
// night: 0 = gündüz, 1 = gece (doğuş/batış çevresinde ±30 dk yumuşak geçiş). dusk: alacakaranlık tonu.
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const SKY = { rise: 6, set: 18, x0: 56, x1: 305, horizon: 204, peak: 72 };
export function skyAt(date) {
  const h = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
  const { rise, set, x0, x1, horizon, peak } = SKY;
  const len = set - rise;
  const arc = (t) => ({ x: x0 + (x1 - x0) * t, y: horizon - (horizon - peak) * 4 * t * (1 - t) });
  const day = h >= rise && h < set;
  const t = day ? (h - rise) / len : ((h - set + 24) % 24) / (24 - len);
  const night = 1 - (smooth(rise - 0.5, rise + 0.5, h) - smooth(set - 0.5, set + 0.5, h));
  const dusk = Math.max(0, 1 - Math.abs(h - rise) / 1.2, 1 - Math.abs(h - set) / 1.2);
  return { h, day, t, night, dusk, sun: day ? arc(t) : null, moon: day ? null : arc(t) };
}

// ============ 2 · Yağmurlu oda ============
function rain() {
  const p = `lf${++uid}`;
  const R = rng(7);
  const root = s('svg', { viewBox: '0 0 361 420', cls: 'scn scn-rain', role: 'img', preserveAspectRatio: 'xMidYMid meet' });
  const defs = s('defs', {}, root);
  const lg = (id, a, b) => { const g = s('linearGradient', { id: `${p}-${id}`, x1: 0, y1: 0, x2: 0, y2: 1 }, defs); s('stop', { offset: 0, 'stop-color': a }, g); s('stop', { offset: 1, 'stop-color': b }, g); };
  lg('wall', 'var(--wall-a)', 'var(--wall-b)');
  lg('sky', 'var(--sky-a)', 'var(--sky-b)');
  const glow = s('radialGradient', { id: `${p}-glow` }, defs);
  s('stop', { offset: 0, 'stop-color': 'var(--glow)', 'stop-opacity': '.75' }, glow);
  s('stop', { offset: '.55', 'stop-color': 'var(--glow)', 'stop-opacity': '.22' }, glow);
  s('stop', { offset: 1, 'stop-color': 'var(--glow)', 'stop-opacity': 0 }, glow);
  const sun = s('radialGradient', { id: `${p}-sun` }, defs);
  s('stop', { offset: 0, 'stop-color': 'var(--sun)' }, sun);
  s('stop', { offset: '.6', 'stop-color': 'var(--sun)', 'stop-opacity': '.5' }, sun);
  s('stop', { offset: 1, 'stop-color': 'var(--sun)', 'stop-opacity': 0 }, sun);
  const moonG = s('radialGradient', { id: `${p}-moon` }, defs);
  s('stop', { offset: 0, 'stop-color': '#fff6d8', 'stop-opacity': '.55' }, moonG);
  s('stop', { offset: 1, 'stop-color': '#fff6d8', 'stop-opacity': 0 }, moonG);
  lg('night', '#0e1230', '#2b2552');
  const lampG = s('radialGradient', { id: `${p}-lamp` }, defs);
  s('stop', { offset: 0, 'stop-color': 'var(--glow)', 'stop-opacity': '.55' }, lampG);
  s('stop', { offset: '.5', 'stop-color': 'var(--glow)', 'stop-opacity': '.18' }, lampG);
  s('stop', { offset: 1, 'stop-color': 'var(--glow)', 'stop-opacity': 0 }, lampG);
  const win = s('clipPath', { id: `${p}-win` }, defs); s('rect', { x: 48, y: 38, width: 265, height: 196, rx: 16 }, win);
  const flt = s('filter', { id: `${p}-soft`, x: '-20%', y: '-20%', width: '140%', height: '140%' }, defs);
  s('feDropShadow', { dx: 0, dy: 6, stdDeviation: 6, 'flood-color': '#342454', 'flood-opacity': '.14' }, flt);

  s('rect', { width: 361, height: 420, fill: `url(#${p}-wall)` }, root);
  s('rect', { x: 38, y: 28, width: 285, height: 216, rx: 24, fill: 'var(--frame)', filter: `url(#${p}-soft)` }, root);
  const sky = s('g', { 'clip-path': `url(#${p}-win)` }, root);
  s('rect', { x: 48, y: 38, width: 265, height: 196, fill: `url(#${p}-sky)` }, sky);
  // gece gökyüzü + alacakaranlık (opaklıkları saate göre)
  const nightSky = s('rect', { cls: 'night-sky', x: 48, y: 38, width: 265, height: 196, fill: `url(#${p}-night)`, opacity: 0 }, sky);
  const duskSky = s('rect', { cls: 'dusk-sky', x: 48, y: 38, width: 265, height: 196, fill: '#ff9a6b', opacity: 0 }, sky);
  const stars = s('g', { cls: 'stars', opacity: 0 }, sky);
  const RSt = rng(23);
  for (let i = 0; i < 26; i++) s('circle', { cls: i % 3 ? 'star' : 'star tw2', cx: (52 + RSt() * 257).toFixed(1), cy: (42 + RSt() * 120).toFixed(1), r: (0.6 + RSt() * 0.9).toFixed(2), fill: '#fff', delay: `${-RSt() * 4}s` }, stars);
  const sunG = s('g', { cls: 'sun-g', opacity: 0 }, sky);
  s('circle', { r: 46, fill: `url(#${p}-sun)` }, sunG);
  s('circle', { r: 17, fill: 'var(--sun)' }, sunG);
  const moonEl = s('g', { cls: 'moon-g', opacity: 0 }, sky);
  s('circle', { r: 40, fill: `url(#${p}-moon)` }, moonEl);
  s('circle', { r: 14, fill: '#f6f1dc' }, moonEl);
  s('circle', { cx: -4, cy: -3, r: 3.2, fill: '#cfc8ae', opacity: '.55' }, moonEl);
  s('circle', { cx: 5, cy: 4, r: 2.2, fill: '#cfc8ae', opacity: '.5' }, moonEl);
  s('circle', { cx: 3, cy: -7, r: 1.4, fill: '#cfc8ae', opacity: '.45' }, moonEl);
  const far = s('g', { fill: 'var(--bld-far)' }, sky), near = s('g', { fill: 'var(--bld-near)' }, sky);
  const lights = s('g', {}, sky);
  [[44, 150, 30], [72, 128, 26], [96, 160, 34], [128, 118, 24], [150, 146, 32], [184, 132, 28], [210, 108, 22], [230, 150, 30], [258, 126, 30], [286, 140, 34]]
    .forEach(([x, y, w]) => s('rect', { x, y, width: w, height: 240 - y, rx: 4 }, far));
  const wins = [];
  [[40, 182, 44], [86, 166, 38], [126, 196, 30], [158, 174, 46], [206, 188, 34], [242, 160, 40], [284, 184, 36]].forEach(([x, y, w]) => {
    s('rect', { x, y, width: w, height: 240 - y, rx: 6 }, near);
    for (let wy = y + 10; wy < 226; wy += 13) for (let wx = x + 7; wx + 6 < x + w - 3; wx += 11) wins.push([wx, wy]);
  });
  // deterministik karışık sıra: hedefe yaklaştıkça sırayla yanar
  const order = wins.map((w, i) => [w, (Math.sin(i * 12.9898) * 43758.5453) % 1]).sort((a, b) => a[1] - b[1]).map((a) => a[0]);
  const winEls = order.map(([x, y], i) => s('rect', { x, y, width: 6, height: 8, rx: 1.5, cls: 'win', delay: `${-i * 0.37}s` }, lights));
  const rainG = (cls, n, len, w) => {
    const g = s('g', { cls, stroke: 'var(--rain)', 'stroke-width': w, 'stroke-linecap': 'round' }, sky);
    for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) { const x = 48 + R() * 265, y = 38 + R() * 204 + k * 204; s('line', { x1: x, y1: y, x2: x - 2, y2: y + len }, g); }
  };
  rainG('rain-b', 34, 9, 1.2); rainG('rain-a', 26, 14, 1.6);
  const drop = (cls, cx, cy, r) => { const g = s('g', { cls }, sky); s('circle', { cx, cy, r, fill: '#fff', opacity: '.7' }, g); s('path', { d: `M${cx} ${cy - r - 1} v-13`, stroke: '#fff', 'stroke-opacity': '.25', 'stroke-width': 2, 'stroke-linecap': 'round' }, g); };
  drop('drop', 96, 70, 3.2); drop('drop b', 214, 60, 2.6);
  s('rect', { x: 177.5, y: 38, width: 6, height: 196, rx: 3, fill: 'var(--frame)' }, root);
  s('rect', { x: 48, y: 38, width: 265, height: 196, rx: 16, fill: 'none', stroke: 'var(--frame-edge)', 'stroke-width': 2 }, root);
  // ışık zinciri (kuadratik eğri üzerinde noktalar)
  s('path', { d: 'M46 42 Q113 80 180.5 52 T315 42', fill: 'none', stroke: 'var(--muted)', 'stroke-opacity': '.55', 'stroke-width': 1.5 }, root);
  const bulbs = s('g', {}, root);
  const BC = ['#ffd27a', '#ff9fb0', '#9ee6d9', '#c7bcff'];
  const qb = (t, a, c, b) => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * c + t * t * b;
  for (let i = 0; i < 12; i++) {
    const u = (i + 0.5) / 12 * 2;
    const [x, y] = u < 1 ? [qb(u, 46, 113, 180.5), qb(u, 42, 80, 52)] : [qb(u - 1, 180.5, 248, 315), qb(u - 1, 52, 24, 42)];
    s('rect', { x: x - 1.5, y, width: 3, height: 3, fill: 'var(--muted)', opacity: '.6' }, bulbs);
    s('circle', { cx: x, cy: y + 7, r: 8.5, fill: BC[i % 4], cls: 'halo', delay: `${-i * 0.7}s` }, bulbs);
    s('ellipse', { cx: x, cy: y + 7, rx: 3.6, ry: 4.6, fill: BC[i % 4], cls: 'bulb', delay: `${-i * 0.7}s` }, bulbs);
  }
  s('rect', { x: 28, y: 240, width: 305, height: 14, rx: 7, fill: 'var(--frame)', filter: `url(#${p}-soft)` }, root);
  // saksı
  s('path', { cls: 'leaf', d: 'M66 236 q-22 -12 -20 -34 q18 6 20 34z', fill: '#3fa37a' }, root);
  s('path', { cls: 'leaf b', d: 'M66 236 q10 -26 30 -30 q-2 22 -30 30z', fill: '#2f8f69' }, root);
  s('path', { cls: 'leaf', d: 'M66 236 q-2 -30 8 -42 q8 20 -8 42z', fill: '#49b689' }, root);
  s('path', { d: 'M52 228 h28 l-3 14 a4 4 0 0 1 -4 3 h-14 a4 4 0 0 1 -4 -3z', fill: '#e8846b' }, root);
  const lampOn = [s('circle', { cls: 'glow', cx: 118, cy: 318, r: 120, fill: `url(#${p}-glow)` }, root)];
  // masa
  s('rect', { x: 0, y: 318, width: 361, height: 16, rx: 4, fill: 'var(--desk)' }, root);
  s('rect', { x: 0, y: 332, width: 361, height: 88, fill: 'var(--desk-front)' }, root);
  s('rect', { x: 0, y: 332, width: 361, height: 3, fill: '#000', opacity: '.06' }, root);
  s('rect', { x: 196, y: 352, width: 142, height: 48, rx: 12, fill: '#000', opacity: '.05' }, root);
  s('rect', { x: 250, y: 370, width: 34, height: 8, rx: 4, fill: '#000', opacity: '.12' }, root);
  s('rect', { x: 22, y: 352, width: 150, height: 48, rx: 12, fill: '#000', opacity: '.05' }, root);
  s('rect', { x: 80, y: 370, width: 34, height: 8, rx: 4, fill: '#000', opacity: '.12' }, root);
  // lamba
  s('ellipse', { cx: 64, cy: 318, rx: 24, ry: 6, fill: 'var(--lamp)' }, root);
  s('path', { d: 'M64 316 L86 262 L118 252', fill: 'none', stroke: 'var(--lamp)', 'stroke-width': 6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, root);
  s('circle', { cx: 86, cy: 262, r: 5, fill: 'var(--lamp)' }, root);
  s('path', { d: 'M104 236 l34 6 a6 6 0 0 1 4 9 l-12 18 a40 40 0 0 1 -40 -8z', fill: 'var(--lamp)' }, root);
  lampOn.push(s('ellipse', { cls: 'glow', cx: 112, cy: 264, rx: 18, ry: 6, transform: 'rotate(30 112 264)', fill: 'var(--glow)' }, root));
  // kitap (ayraç aktif dersin renginde)
  s('path', { d: 'M128 322 q28 -10 52 -2 v8 q-24 -8 -52 2z', fill: 'var(--page-c)' }, root);
  s('path', { d: 'M180 320 q24 -8 52 2 v8 q-28 -10 -52 -2z', fill: 'var(--page-c)', opacity: '.92' }, root);
  s('path', { d: 'M140 318 q16 -5 32 -2 M190 316 q16 -3 32 2', stroke: 'var(--muted)', 'stroke-opacity': '.35', 'stroke-width': 1.4, fill: 'none', 'stroke-linecap': 'round' }, root);
  const mark = s('rect', { cls: 'ccf', x: 150, y: 327, width: 64, height: 4, rx: 2, opacity: '.85' }, root);
  // kupa + buhar
  ['M244 288 q-6 -8 0 -16 t0 -16', 'M254 290 q6 -8 0 -16 t0 -16', 'M249 292 q-5 -7 0 -14 t0 -14'].forEach((d, i) =>
    s('path', { cls: `steam ${['', 'b', 'c'][i]}`, d, fill: 'none', stroke: 'var(--fg)', 'stroke-opacity': i === 2 ? '.22' : '.28', 'stroke-width': i === 2 ? 2.5 : 3, 'stroke-linecap': 'round' }, root));
  const mug = s('path', { cls: 'ccf', d: 'M232 292 h34 v22 a8 8 0 0 1 -8 8 h-18 a8 8 0 0 1 -8 -8z' }, root);
  const handle = s('path', { cls: 'ccs', d: 'M266 298 a8 8 0 0 1 0 16', fill: 'none', 'stroke-width': 5 }, root);
  s('rect', { x: 236, y: 296, width: 6, height: 16, rx: 3, fill: '#fff', opacity: '.35' }, root);
  // kedi (arkadan, pencereye bakıyor)
  s('path', { cls: 'tail', d: 'M314 314 q30 4 30 -22 q0 -14 -10 -18', fill: 'none', stroke: 'var(--cat)', 'stroke-width': 9, 'stroke-linecap': 'round' }, root);
  s('ellipse', { cx: 298, cy: 292, rx: 27, ry: 30, fill: 'var(--cat)' }, root);
  s('ellipse', { cx: 298, cy: 318, rx: 30, ry: 6, fill: 'var(--cat)' }, root);
  s('circle', { cx: 298, cy: 254, r: 19, fill: 'var(--cat)' }, root);
  s('path', { d: 'M283 247 l-2 -20 l15 11z', fill: 'var(--cat)' }, root);
  s('path', { cls: 'ear', d: 'M313 247 l2 -20 l-15 11z', fill: 'var(--cat)' }, root);
  // gece: oda loşlaşır (pencere hariç), masa lambası ışığı ve süsler karartmanın üstünde kalır
  s('path', { cls: 'room-dim', d: 'M0 0 H361 V420 H0z M64 38 H297 a16 16 0 0 1 16 16 V218 a16 16 0 0 1 -16 16 H64 a16 16 0 0 1 -16 -16 V54 a16 16 0 0 1 16 -16z', 'fill-rule': 'evenodd', fill: '#0b0d22' }, root);
  lampOn.push(s('ellipse', { cls: 'lamp-pool', cx: 128, cy: 300, rx: 150, ry: 96, fill: `url(#${p}-lamp)` }, root));
  root.appendChild(bulbs);

  let lastLit = -1, lastSky = '';
  const paintSky = (now) => {
    const k = skyAt(now);
    const key = `${now.getHours()}:${now.getMinutes()}`;
    if (key === lastSky) return k;
    lastSky = key;
    const f = (v) => v.toFixed(3);
    root.style.setProperty('--night', f(k.night));
    nightSky.setAttribute('opacity', f(k.night));
    duskSky.setAttribute('opacity', f(k.dusk * (0.42 - k.night * 0.22)));
    stars.setAttribute('opacity', f(smooth(0.35, 1, k.night)));
    const shade = `brightness(${f(1 - k.night * 0.42)})`;
    far.style.filter = shade; near.style.filter = shade;
    if (k.sun) sunG.setAttribute('transform', `translate(${k.sun.x.toFixed(1)} ${k.sun.y.toFixed(1)})`);
    if (k.moon) moonEl.setAttribute('transform', `translate(${k.moon.x.toFixed(1)} ${k.moon.y.toFixed(1)})`);
    sunG.setAttribute('opacity', k.sun ? 1 : 0);
    moonEl.setAttribute('opacity', k.moon ? 1 : 0);
    root.classList.toggle('night', !k.day);
    lampOn.forEach((n) => n.classList.toggle('on', !k.day));
    return k;
  };
  return {
    root,
    tie: 'Yanan pencere',
    sky: paintSky,
    update(d) {
      const k = paintSky(new Date(d.now ?? Date.now()));
      mark.style.setProperty('--cc', d.color);
      const mc = d.colors.find((c) => c !== d.color) || d.color;
      mug.style.setProperty('--cc', mc); handle.style.setProperty('--cc', mc);
      const lit = Math.round(winEls.length * clamp01(d.progress));
      if (lit !== lastLit) {
        lastLit = lit;
        winEls.forEach((w, i) => w.setAttribute('class', i < lit ? (i % 5 === 0 ? 'win on twinkle' : 'win on') : 'win'));
      }
      root.setAttribute('aria-label', `Yağmurlu pencere önünde çalışma masası (${k.day ? 'gündüz, güneş gökte' : 'gece, ay ve yıldızlar çıktı, masa lambası açık'}); ${winEls.length} pencereden ${lit} tanesi yandı`);
    },
  };
}

// ============ 3 · Kum kavanozu ============
const JAR = 'M136 128 h89 v10 q0 10 14 16 q34 14 34 46 v150 q0 32 -32 32 h-121 q-32 0 -32 -32 v-150 q0 -32 34 -46 q14 -6 14 -16z';
const TOP = 'M140 22 h81 a10 10 0 0 1 10 10 q0 26 -38 52 v8 h-25 v-8 q-38 -26 -38 -52 a10 10 0 0 1 10 -10z';
function sand() {
  const p = `jr${++uid}`;
  const root = s('svg', { viewBox: '0 0 361 420', cls: 'scn scn-sand', role: 'img', preserveAspectRatio: 'xMidYMid meet' });
  const defs = s('defs', {}, root);
  const bg = s('linearGradient', { id: `${p}-bg`, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
  s('stop', { offset: 0, 'stop-color': 'var(--jar-a)' }, bg); s('stop', { offset: 1, 'stop-color': 'var(--jar-b)' }, bg);
  const inClip = s('clipPath', { id: `${p}-in` }, defs); s('path', { d: JAR }, inClip);
  const topClip = s('clipPath', { id: `${p}-top` }, defs); s('path', { d: TOP }, topClip);
  const shine = s('linearGradient', { id: `${p}-shine`, x1: 0, x2: 1 }, defs);
  s('stop', { offset: 0, 'stop-color': '#fff', 'stop-opacity': 0 }, shine);
  s('stop', { offset: '.5', 'stop-color': 'var(--shine)' }, shine);
  s('stop', { offset: 1, 'stop-color': '#fff', 'stop-opacity': 0 }, shine);
  const flt = s('filter', { id: `${p}-soft`, x: '-20%', y: '-20%', width: '140%', height: '140%' }, defs);
  s('feDropShadow', { dx: 0, dy: 8, stdDeviation: 8, 'flood-color': '#342454', 'flood-opacity': '.14' }, flt);
  const streamClip = s('clipPath', { id: `${p}-stream` }, defs);
  const streamRect = s('rect', { x: 170, y: 96, width: 21, height: 124 }, streamClip);

  s('rect', { width: 361, height: 420, fill: `url(#${p}-bg)` }, root);
  const motes = s('g', {}, root);
  const R = rng(11);
  for (let i = 0; i < 6; i++) s('circle', { cls: 'mote', cx: 290 + R() * 60, cy: 220 + R() * 150, r: 1.2 + R() * 1.2, fill: 'var(--pencil)', delay: `${-R() * 9}s` }, motes);
  s('rect', { x: 0, y: 392, width: 361, height: 28, fill: 'var(--shelf)' }, root);
  s('ellipse', { cx: 180.5, cy: 394, rx: 112, ry: 6, fill: '#24212d', opacity: '.12' }, root);
  // üst hazne (aktif dersin kumu)
  s('path', { d: TOP, fill: 'var(--glass-fill)', stroke: 'var(--glass-stroke)', 'stroke-width': 2, filter: `url(#${p}-soft)` }, root);
  const topG = s('g', { 'clip-path': `url(#${p}-top)` }, root);
  const topSand = s('path', { cls: 'ccf', d: 'M130 52 q50 8 101 0 v60 h-101z' }, topG);
  s('path', { d: 'M174 52 q6.5 22 13 0', fill: 'var(--jar-a)', opacity: '.5' }, topG);
  s('rect', { x: 132, y: 14, width: 97, height: 12, rx: 6, fill: 'var(--pencil)' }, root);
  s('rect', { x: 132, y: 88, width: 97, height: 10, rx: 5, fill: 'var(--pencil)' }, root);
  // kavanoz içi
  const inner = s('g', { 'clip-path': `url(#${p}-in)` }, root);
  s('rect', { x: 0, y: 0, width: 361, height: 420, fill: 'var(--glass-fill)' }, inner);
  const strata = s('g', {}, inner);
  const heap = s('g', { cls: 'heap-g' }, inner);
  const splash = s('g', { cls: 'splash' }, inner);
  const goalLine = s('line', { x1: 100, y1: 178, x2: 262, y2: 178, stroke: 'var(--fg)', 'stroke-opacity': '.4', 'stroke-width': 2, 'stroke-dasharray': '2 6', 'stroke-linecap': 'round' }, inner);
  s('rect', { cls: 'shine', x: 140, y: 120, width: 34, height: 280, fill: `url(#${p}-shine)` }, inner);
  const streamWrap = s('g', { 'clip-path': `url(#${p}-stream)`, cls: 'stream-wrap' }, root);
  const stream = s('g', { cls: 'stream' }, streamWrap);
  const streamBar = s('rect', { cls: 'ccf', x: 179, y: 90, width: 3, height: 140, rx: 1.5, opacity: '.45' }, stream);
  const grains = [];
  const RS = rng(5);
  for (let gy = 90; gy < 232; gy += 9) grains.push(s('circle', { cls: 'ccf', cx: 180.5 + (RS() - 0.5) * 3, cy: gy, r: 2.1 }, stream));
  s('path', { d: JAR, fill: 'none', stroke: 'var(--glass-stroke)', 'stroke-width': 2.5 }, root);
  s('path', { d: 'M100 210 v120', stroke: '#fff', 'stroke-opacity': '.7', 'stroke-width': 6, 'stroke-linecap': 'round' }, root);
  s('path', { d: 'M104 186 q6 -14 22 -22', fill: 'none', stroke: '#fff', 'stroke-opacity': '.6', 'stroke-width': 5, 'stroke-linecap': 'round' }, root);
  s('rect', { x: 130, y: 118, width: 101, height: 14, rx: 7, fill: 'var(--glass-fill)', stroke: 'var(--glass-stroke)', 'stroke-width': 2 }, root);
  // hedef etiketi
  const goalTag = s('g', {}, root);
  s('rect', { x: 278, y: -12, width: 74, height: 24, rx: 12, fill: 'var(--surface)', stroke: 'var(--line-strong)' }, goalTag);
  const goalText = s('text', { x: 315, y: 4.5, 'text-anchor': 'middle', cls: 'tag-goal' }, goalTag, 'Hedef');
  // askı etiket (tarih)
  const swing = s('g', { cls: 'swing' }, root);
  s('path', { d: 'M140 122 l-22 30', stroke: 'var(--muted)', 'stroke-opacity': '.6', 'stroke-width': 1.5 }, swing);
  s('rect', { x: 70, y: 148, width: 70, height: 30, rx: 10, fill: 'var(--tag)', transform: 'rotate(-8 105 163)' }, swing);
  const dateText = s('text', { x: 105, y: 168, 'text-anchor': 'middle', cls: 'tag-date', transform: 'rotate(-8 105 163)' }, swing, '');
  const labels = s('g', { cls: 'jar-labels' }, root);

  let sig = '';
  const BASE = 382;
  return {
    root,
    tie: 'Kum seviyesi',
    update(d) {
      topSand.style.setProperty('--cc', d.color);
      streamBar.style.setProperty('--cc', d.color);
      grains.forEach((g) => g.style.setProperty('--cc', d.color));
      dateText.textContent = d.dateTag;
      const goal = Math.max(60000, d.goal);
      const total = d.layers.reduce((a, l) => a + l.ms, 0);
      // 200 px = günlük hedef; hedef aşılınca ölçek küçülür, kavanoz taşmaz
      const per = Math.min(200 / goal, 214 / Math.max(1, total));
      const key = `${Math.round(per * 1e7)}|${d.layers.map((l) => `${l.color}:${Math.floor(l.ms / 60000)}`).join(',')}|${d.running}`;
      if (key === sig) return;
      sig = key;
      strata.replaceChildren(); labels.replaceChildren(); heap.replaceChildren(); splash.replaceChildren();
      const wavy = (yt, ph) => { let path = `M60 ${yt}`; for (let x = 60; x <= 300; x += 20) path += ` L${x} ${(yt + Math.sin(x / 23 + ph) * 3.2).toFixed(1)}`; return path; };
      let y = BASE;
      const RL = rng(3);
      d.layers.forEach((l, i) => {
        const h = l.ms * per;
        if (h < 0.4) return;
        const top = y - h;
        s('path', { cls: 'ccf', cc: l.color, d: `${wavy(top, i * 1.7)} V${y + 6} H60z` }, strata);
        const dots = Math.min(160, Math.round(h * 1.1));
        for (let k = 0; k < dots; k++) s('circle', { cx: (86 + RL() * 190).toFixed(1), cy: (top + 4 + RL() * Math.max(1, h - 2)).toFixed(1), r: (0.9 + RL() * 0.8).toFixed(2), fill: RL() > 0.5 ? '#fff' : '#000', 'fill-opacity': '.14' }, strata);
        if (h >= 13) s('text', { x: 80, y: ((top + y) / 2 + 4).toFixed(1), 'text-anchor': 'end' }, labels, l.name);
        y = top;
      });
      const surf = Math.min(y, BASE);
      const gy = BASE - goal * per;
      goalLine.setAttribute('y1', gy); goalLine.setAttribute('y2', gy);
      goalTag.setAttribute('transform', `translate(0 ${gy})`);
      goalText.textContent = `Hedef ${HM(goal)}`;
      root.classList.toggle('done', total >= goal);
      if (d.running) {
        s('path', { cls: 'ccf heap-pulse', cc: d.color, d: `M146 ${surf + 4} Q180.5 ${surf - 16} 215 ${surf + 4}z` }, heap);
        [[-1, 0], [1, -0.5], [-1, -0.75], [1, -0.25], [-1, -1.1]].forEach(([sg, dl], i) =>
          s('circle', { cls: 'ccf roll', cc: d.color, cx: 180.5, cy: surf - 8, r: 2, dx: `${sg * (20 + i * 3)}px`, delay: `${dl}s` }, splash));
        [[-1, 0], [1, -0.3], [1, -0.6]].forEach(([sg, dl], i) =>
          s('circle', { cls: 'ccf hop', cc: d.color, cx: 180.5, cy: surf - 10, r: 1.7, dx: `${sg * (8 + i * 3)}px`, delay: `${dl}s` }, splash));
      }
      streamRect.setAttribute('height', Math.max(0, surf - 96 - 4));
      root.setAttribute('aria-label', `Kum kavanozu: ${d.layers.map((l) => `${l.name} ${HM(l.ms)}`).join(', ') || 'henüz boş'}; hedefin yüzde ${Math.round((total / goal) * 100)}'i dolu`);
    },
  };
}

export const SCENES = {
  wash: { label: 'Çamaşır', sound: 'Çamaşırhane', make: wash },
  rain: { label: 'Yağmur', sound: 'Yağmur', make: rain },
  sand: { label: 'Kum', sound: 'Kum', make: sand },
};

export function createScene(kind) {
  const def = SCENES[kind];
  if (!def) return null;
  const sc = def.make();
  sc.kind = kind;
  return sc;
}
