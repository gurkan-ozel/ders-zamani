// İstatistik grafikleri (Bugün / Hafta / Ay / Dönem). Düz SVG, kütüphane yok, innerHTML yok.
// Veri hesapları charts-data.js'te (saf, test edilir); burada yalnızca çizim ve ipucu balonları.

import * as T from './time.js';
import * as D from './charts-data.js';
import { el } from './fx.js';

const NS = 'http://www.w3.org/2000/svg';
const DAY = 24 * T.HOUR;
let gid = 0;

function s(tag, attrs = {}, parent, text) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'cls') n.setAttribute('class', v);
    else if (k === 'cc') n.style.setProperty('--cc', v);
    else if (k === 'i') n.style.setProperty('--i', String(v));
    else n.setAttribute(k, typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v));
  }
  if (text != null) n.textContent = text;
  if (parent) parent.appendChild(n);
  return n;
}

const fmt = (ms) => T.formatDuration(ms);
const hours1 = (ms) => (ms / T.HOUR).toFixed(1).replace('.', ',');
const GUN = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
const GUN_K = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'];
const AY_K = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const hhmm = (t) => T.formatTime(t);

// Üstü yuvarlak çubuk
function barPath(x, y, w, h, r = 4) {
  r = Math.max(0, Math.min(r, w / 2, h));
  return `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}z`;
}

function newSvg(parent, w, h, label, animate) {
  const root = s('svg', { cls: 'chart' + (animate ? ' anim' : ''), width: w, height: h, viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': label }, parent);
  return root;
}

function gradient(root, color, a = 0.24) {
  const id = `cg${++gid}`;
  const g = s('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 }, s('defs', {}, root));
  s('stop', { offset: 0, 'stop-color': color, 'stop-opacity': a }, g);
  s('stop', { offset: 1, 'stop-color': color, 'stop-opacity': 0 }, g);
  return `url(#${id})`;
}

function yAxis(root, ax, sy, L, R, W) {
  for (const v of ax.ticks) {
    s('line', { cls: 'grid', x1: L, x2: W - R, y1: sy(v), y2: sy(v) }, root);
    s('text', { cls: 'ax', x: L - 6, y: sy(v) + 3.5, 'text-anchor': 'end' }, root, D.axisLabel(v));
  }
}

// ---------- ipucu balonu ----------
function tipper(wrap) {
  const tip = el('div', { class: 'chart-tip', role: 'status', 'aria-live': 'polite' });
  tip.hidden = true;
  wrap.append(tip);
  let owner = null;
  const hide = () => { tip.hidden = true; owner?.classList.remove('hot'); owner = null; };
  wrap.addEventListener('click', (e) => { if (!e.target.closest('.hit')) hide(); });
  wrap.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
  const show = (node, x, y, build) => {
    owner?.classList.remove('hot');
    owner = node; node.classList.add('hot');
    tip.replaceChildren(...build());
    tip.hidden = false;
    const ww = wrap.clientWidth, tw = tip.offsetWidth, th = tip.offsetHeight;
    let left = x - tw / 2;
    left = Math.max(0, Math.min(ww - tw, left));
    let top = y - th - 10;
    if (top < 0) top = y + 14;
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  };
  // hit: dokunma/fare alanı (görünmez dikdörtgen)
  return (root, attrs, x, y, build) => {
    const r = s('rect', { ...attrs, cls: 'hit', fill: 'transparent' }, root);
    r.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') show(r, x, y, build); });
    r.addEventListener('click', () => show(r, x, y, build));
    return r;
  };
}

const tipRow = (color, name, val) => el('div', { class: 'tip-row' }, el('i', { vars: { '--cc': color } }), el('span', { text: name }), el('b', { text: val }));

function legend(items) {
  return el('div', { class: 'legend' }, items.map((it) => el('span', { class: it.kind || '' },
    el('i', { class: it.cls || '', vars: it.color ? { '--cc': it.color } : null }),
    el('span', { text: it.name }), it.val ? el('em', { text: it.val }) : null)));
}

function hero(box, { lab, val, delta, tone }) {
  box.append(el('div', { class: 'hero' },
    el('div', { class: 'hero-main' }, el('p', { class: 'hero-lab', id: 'period-range', text: lab }), el('div', { class: 'hero-val', text: val })),
    delta ? el('span', { class: 'delta' + (tone ? ` ${tone}` : ''), text: delta }) : null));
}
const ctitle = (title, sub) => el('div', { class: 'ctitle' }, el('b', { text: title }), sub ? el('span', { text: sub }) : null);

// =============== BUGÜN ===============
function today(box, extra, o) {
  const day = T.startOfDay(o.now);
  const segs = D.daySegments(o.sessions, day);
  // x0h: gün başından (03:00) itibaren saat; eksen etiketleri gerçek saati gösterir
  const x0h = Math.min(4, segs.length ? Math.floor((segs[0].start - day) / T.HOUR) : 4);
  const from = day + x0h * T.HOUR, to = T.addDays(day, 1);
  const { points, total } = D.dayCumulative(segs.map((g) => ({ ...g, start: Math.max(g.start, from) })), from, Math.min(o.now, to));
  const eta = D.goalEta(total, o.goal, o.now, o.running);
  const pct = Math.round((total / o.goal) * 100);
  hero(box, {
    lab: T.formatDateLong(o.now).replace(/ \d{4},/, ','),
    val: fmt(total),
    delta: eta.done ? `Hedef tamam · %${pct}` : `%${pct} · ${fmt(eta.remaining)} kaldı`,
    tone: eta.done ? 'good' : '',
  });
  box.append(ctitle('Gün akışı', `Hedef ${fmt(o.goal)}`));
  const wrap = el('div', { class: 'chart-wrap' });
  box.append(wrap);
  const W = o.width, H = 210, L = 34, R = 10, Tp = 18, B = 52;
  const ax = D.niceAxis(Math.max(o.goal * 1.12, total * 1.05), { minMax: 30 * T.MINUTE });
  const sx = (t) => L + ((t - from) / (to - from)) * (W - L - R);
  const sy = (v) => Tp + (1 - v / ax.top) * (H - Tp - B);
  const root = newSvg(wrap, W, H, `Bugünün birikimi: ${fmt(total)}, hedef ${fmt(o.goal)}`, o.animate);
  const hit = tipper(wrap);
  yAxis(root, ax, sy, L, R, W);
  s('line', { cls: 'goal', x1: L, x2: W - R, y1: sy(o.goal), y2: sy(o.goal) }, root);
  const nowX = sx(Math.min(o.now, to));
  if (points.length > 1) {
    const d = 'M' + points.map((p) => `${sx(p.t).toFixed(1)} ${sy(p.v).toFixed(1)}`).join('L');
    s('path', { cls: 'area', d: `${d}L${sx(points[points.length - 1].t).toFixed(1)} ${sy(0)}L${sx(from)} ${sy(0)}z`, fill: gradient(root, 'var(--accent)', 0.22) }, root);
    const lines = s('g', { cls: 'draw-g' }, root);
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      if (b.t === a.t && b.v === a.v) continue;
      const rising = b.v > a.v;
      s('line', { cls: rising ? 'seg-up ccs' : 'seg-flat', cc: rising ? o.colorOf(b.courseId) : null, x1: sx(a.t), y1: sy(a.v), x2: sx(b.t), y2: sy(b.v), i }, lines);
    }
  }
  // tahmin: şimdiden hedefe (çalışırken)
  const etaShown = !!(eta.eta && eta.eta < to);
  if (etaShown) {
    const ex = sx(eta.eta), ey = sy(o.goal);
    s('line', { cls: 'proj ccs', cc: o.activeColor, x1: nowX, y1: sy(total), x2: ex, y2: ey }, root);
    s('circle', { cls: 'ring-dot ccs', cc: o.activeColor, cx: ex, cy: ey, r: 4 }, root);
    const right = ex > W - 96;
    s('text', { cls: 'lbl', x: right ? ex - 8 : ex + 8, y: ey - 8, 'text-anchor': right ? 'end' : 'start' }, root, `${hhmm(eta.eta)}’de hedef`);
  }
  if (o.now < to && o.now >= from) {
    s('line', { cls: 'now', x1: nowX, x2: nowX, y1: Tp - 6, y2: H - B + 30 }, root);
    s('circle', { cls: 'now-dot ccf', cc: o.running ? o.activeColor : 'var(--accent)', cx: nowX, cy: sy(total), r: 6 }, root);
    const left = nowX > L + 50;
    const crowded = etaShown && sx(eta.eta) - nowX < 90;
    s('text', { cls: 'lbl', x: left ? nowX - 10 : nowX + 10, y: crowded ? sy(total) + 18 : sy(total) - 10, 'text-anchor': left ? 'end' : 'start' }, root, 'Şimdi');
  }
  // 07–24 zaman şeridi
  const ly = H - B + 14;
  s('rect', { cls: 'strip', x: L, y: ly, width: W - L - R, height: 16, rx: 8 }, root);
  segs.forEach((g, i) => {
    const x = sx(Math.max(g.start, from)), w = Math.max(6, sx(g.end) - x);
    s('rect', { cls: 'ccf strip-seg', cc: o.colorOf(g.courseId), x, y: ly, width: w, height: 16, rx: 5, i }, root);
    hit(root, { x: x - 3, y: ly - 6, width: w + 6, height: 28 }, x + w / 2, ly, () => [
      el('b', { text: o.nameOf(g.courseId) }), el('div', { class: 'num', text: `${hhmm(g.start)}–${hhmm(g.end)} · ${fmt(g.end - g.start)}` })]);
  });
  for (let h = Math.ceil(x0h / 3) * 3; h < 24; h += 3) {
    const hh = (h + T.DAY_START_H) % 24;
    s('text', { cls: 'ax', x: sx(day + h * T.HOUR), y: H - 6, 'text-anchor': 'middle' }, root, `${String(hh).padStart(2, '0')}:00`);
  }
  // oturum listesi
  const list = o.todaySessions;
  extra.append(ctitle('Oturumlar', list.length ? `${list.length} oturum` : ''));
  if (!list.length) extra.append(el('p', { class: 'empty', text: 'Bugün henüz oturum yok.' }));
  else extra.append(el('div', { class: 'sess' }, list.map((x) => el('div', { class: 'sess-row' },
    el('i', { vars: { '--cc': o.colorOf(x.courseId) } }),
    el('span', { class: 'sess-name', text: o.nameOf(x.courseId) }),
    x.live ? el('span', { class: 'live-tag', text: 'sürüyor' }) : null,
    el('span', { class: 'sess-num', text: `${hhmm(x.start)}–${x.live ? 'şimdi' : hhmm(x.end)} · ${fmt(x.ms)}` })))));
}

// =============== HAFTA ===============
function week(box, extra, o) {
  const days = D.weekStacks(o.sessions, o.now);
  const total = days.reduce((a, d) => a + d.total, 0);
  const cmp = D.weekCompare(o.sessions, o.now);
  const past = days.filter((d) => !d.future);
  const hitDays = past.filter((d) => d.total >= o.goal).length;
  hero(box, {
    lab: T.formatRangeShort({ start: days[0].day, end: T.addDays(days[6].day, 1) }),
    val: fmt(total),
    delta: cmp.pct == null ? null : `${cmp.pct >= 0 ? '▲' : '▼'} %${Math.abs(cmp.pct)} geçen hafta`,
    tone: cmp.pct != null && cmp.pct < 0 ? 'down' : '',
  });
  box.append(ctitle('Günlük çalışma', `ort. ${fmt(total / Math.max(1, past.length))} · ${hitDays}/${past.length} gün hedef`));
  const wrap = el('div', { class: 'chart-wrap' });
  box.append(wrap);
  const W = o.width, H = 232, L = 34, R = 6, Tp = 30, B = 24;
  const ax = D.niceAxis(Math.max(o.goal * 1.15, ...days.map((d) => d.total * 1.08)));
  const sy = (v) => Tp + (1 - v / ax.top) * (H - Tp - B);
  const step = (W - L - R) / 7, bw = Math.min(30, step * 0.58);
  const root = newSvg(wrap, W, H, `Bu hafta günlük çalışma; toplam ${fmt(total)}`, o.animate);
  const hit = tipper(wrap);
  yAxis(root, ax, sy, L, R, W);
  const order = o.courses.map((c) => c.id);
  days.forEach((d, i) => {
    const x = L + step * i + (step - bw) / 2, cx = x + bw / 2;
    if (d.future) {
      s('rect', { cls: 'ghost', x: x + 0.75, y: sy(o.goal) + 0.75, width: bw - 1.5, height: Math.max(0, sy(0) - sy(o.goal) - 1.5), rx: 7 }, root);
    } else if (d.total > 0) {
      const g = s('g', { cls: 'grow', i }, root);
      let acc = 0;
      const keys = order.filter((k) => (d.totals.get(k) || 0) > 0);
      for (const k of [...d.totals.keys()]) if (!keys.includes(k)) keys.push(k);
      keys.forEach((k, j) => {
        const v = d.totals.get(k);
        const y0 = sy(acc), y1 = sy(acc + v), gap = j ? 1.5 : 0, h = Math.max(0.5, y0 - y1 - gap);
        const top = j === keys.length - 1;
        s('path', { cls: 'ccf', cc: o.colorOf(k), d: top ? barPath(x, y1, bw, h, 7) : `M${x} ${y1}h${bw}v${h}h${-bw}z` }, g);
        acc += v;
      });
      s('text', { cls: 'val', x: cx, y: sy(d.total) - 7, 'text-anchor': 'middle' }, root, hours1(d.total));
      if (d.total >= o.goal) {
        const c = s('g', { cls: 'check', transform: `translate(${cx} ${sy(d.total) - 26})` }, root);
        s('circle', { r: 7.5 }, c);
        s('path', { d: 'M-3.2 0l2.2 2.3l4.2-4.4' }, c);
      }
    } else {
      s('circle', { cls: 'zero', cx, cy: sy(0) - 3, r: 2 }, root);
    }
    s('text', { cls: d.today ? 'lbl today' : 'ax', x: L + step * i + step / 2, y: H - 6, 'text-anchor': 'middle' }, root, d.today ? 'Bugün' : GUN_K[i]);
    if (!d.future) {
      hit(root, { x: L + step * i, y: Tp - 20, width: step, height: H - Tp + 20 }, cx, Math.min(sy(d.total), sy(0) - 30), () => [
        el('b', { text: `${GUN[i]} · ${T.formatDayMonth(d.day)}` }),
        el('div', { class: 'tip-total', text: fmt(d.total) }),
        ...[...d.totals.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => tipRow(o.colorOf(k), o.nameOf(k), fmt(v)))]);
    }
  });
  s('line', { cls: 'goal', x1: L, x2: W - R, y1: sy(o.goal), y2: sy(o.goal) }, root);
  s('line', { cls: 'base', x1: L, x2: W - R, y1: sy(0), y2: sy(0) }, root);
  const wt = new Map();
  for (const d of days) for (const [k, v] of d.totals) wt.set(k, (wt.get(k) || 0) + v);
  box.append(legend([
    ...o.courses.filter((c) => wt.get(c.id)).map((c) => ({ color: o.colorOf(c.id), name: c.name, val: fmt(wt.get(c.id)) })),
    { kind: 'dash', name: `Hedef ${fmt(o.goal)}` }]));
}

// =============== AY ===============
function month(box, extra, o) {
  const m = D.monthDaily(o.sessions, o.now);
  const sum = D.monthSummary(m, o.goal);
  hero(box, {
    lab: T.formatMonthYear(m.start),
    val: fmt(sum.total),
    delta: `${sum.activeDays}/${sum.elapsedDays} gün aktif`,
  });
  box.append(ctitle('Günlük', sum.best ? `en iyi: ${T.formatDayMonth(sum.best.day).replace(/ (\S{3})\S*/, ' $1')} · ${fmt(sum.best.total)}` : ''));
  const wrap = el('div', { class: 'chart-wrap' });
  box.append(wrap);
  const n = m.days.length;
  const W = o.width, H = 178, L = 34, R = 6, Tp = 12, B = 22;
  const ax = D.niceAxis(Math.max(o.goal * 1.15, ...m.days.map((d) => d.total * 1.05)));
  const sy = (v) => Tp + (1 - v / ax.top) * (H - Tp - B);
  const step = (W - L - R) / n, bw = Math.max(2, step - (step > 9 ? 3 : 2));
  const xs = (i) => L + step * i + step / 2;
  const root = newSvg(wrap, W, H, `${T.formatMonthYear(m.start)} günlük çalışma; toplam ${fmt(sum.total)}`, o.animate);
  const hit = tipper(wrap);
  yAxis(root, ax, sy, L, R, W);
  m.days.forEach((d, i) => {
    const x = L + step * i + (step - bw) / 2;
    if (d.future) return;
    if (d.total < T.MINUTE) s('circle', { cls: 'zero', cx: x + bw / 2, cy: sy(0) - 3, r: 1.8 }, root);
    else s('path', { cls: 'grow ' + (d.total >= o.goal ? 'bar-hit' : 'bar-under'), d: barPath(x, sy(d.total), bw, sy(0) - sy(d.total), 3), i: i * 0.4 }, root);
    hit(root, { x: L + step * i, y: Tp, width: step, height: H - Tp }, xs(i), Math.min(sy(d.total), sy(0) - 20), () => [
      el('b', { text: T.formatDayMonth(d.day) }), el('div', { class: 'tip-total', text: fmt(d.total) })]);
  });
  const past = m.days.filter((d) => !d.future);
  if (past.length > 1) {
    const ma = D.movingAverage(past.map((d) => d.total), 7);
    s('path', { cls: 'avg draw', pathLength: 1, d: 'M' + ma.map((v, i) => `${xs(i).toFixed(1)} ${sy(v).toFixed(1)}`).join('L') }, root);
  }
  s('line', { cls: 'goal', x1: L, x2: W - R, y1: sy(o.goal), y2: sy(o.goal) }, root);
  s('line', { cls: 'base', x1: L, x2: W - R, y1: sy(0), y2: sy(0) }, root);
  [1, 8, 15, 22, 29].filter((d) => d <= n).forEach((d) => s('text', { cls: 'ax', x: xs(d - 1), y: H - 5, 'text-anchor': 'middle' }, root, d));
  box.append(legend([
    { cls: 'sw-hit', name: 'Hedef tuttu' }, { cls: 'sw-under', name: 'Altında' },
    { kind: 'line', cls: 'sw-avg', name: '7 gün ort.' }, { kind: 'dash', name: fmt(o.goal) }]));

  // aylık birikim (ayrı kart)
  const ahead = sum.diff >= 0;
  extra.append(el('div', { class: 'ctitle' }, el('b', { text: 'Aylık birikim' }),
    el('span', {}, el('b', { class: ahead ? 'good' : 'warn', text: `${ahead ? '+' : '−'}${hours1(Math.abs(sum.diff))} sa` }), ` ${fmt(sum.target)} temposunun ${ahead ? 'önünde' : 'gerisinde'}`)));
  const w2 = el('div', { class: 'chart-wrap' });
  extra.append(w2);
  const H2 = 124, T2 = 14, B2 = 20;
  const ax2 = D.niceAxis(Math.max(sum.target, sum.total) * 1.05, { ticks: 3 });
  const sy2 = (v) => T2 + (1 - v / ax2.top) * (H2 - T2 - B2);
  const r2 = newSvg(w2, W, H2, `Aylık birikim ${fmt(sum.total)}, tempo hedefi ${fmt(sum.target)}`, o.animate);
  yAxis(r2, ax2, sy2, L, R, W);
  s('line', { cls: 'pace', x1: xs(0), y1: sy2(sum.target / n), x2: xs(n - 1), y2: sy2(sum.target) }, r2);
  if (sum.cum.length) {
    const line = sum.cum.map((v, i) => `${xs(i).toFixed(1)} ${sy2(v).toFixed(1)}`).join('L');
    s('path', { cls: 'area', d: `M${xs(0)} ${sy2(0)}L${line}L${xs(sum.cum.length - 1)} ${sy2(0)}z`, fill: gradient(r2, 'var(--accent)', 0.25) }, r2);
    s('path', { cls: 'cum draw', pathLength: 1, d: 'M' + line }, r2);
    const li = sum.cum.length - 1;
    s('circle', { cls: 'now-dot', cx: xs(li), cy: sy2(sum.cum[li]), r: 5 }, r2);
    const right = xs(li) > W / 2;
    s('text', { cls: 'lbl', x: right ? xs(li) - 9 : xs(li) + 9, y: sy2(sum.cum[li]) - 9, 'text-anchor': right ? 'end' : 'start' }, r2, `${hours1(sum.total)} sa`);
  }
  s('line', { cls: 'base', x1: L, x2: W - R, y1: sy2(0), y2: sy2(0) }, r2);
  [1, 8, 15, 22, 29].filter((d) => d <= n).forEach((d) => s('text', { cls: 'ax', x: xs(d - 1), y: H2 - 5, 'text-anchor': 'middle' }, r2, d));
  extra.append(legend([{ kind: 'line', cls: 'sw-cum', name: 'Birikim' }, { kind: 'dash', name: `Günde ${fmt(o.goal)} temposu` }]));
}

// =============== DÖNEM ===============
function semester(box, extra, o) {
  const range = o.semRange;
  const ser = D.semesterSeries(o.sessions, range, o.now, o.goal);
  if (!ser) {
    hero(box, { lab: o.semName, val: '0 dk' });
    box.append(el('p', { class: 'empty', text: 'Dönem tarihleri ayarlanmadı. Ayarlar → Dönem.' }));
    return;
  }
  const weeks = Math.ceil(ser.n / 7);
  const wk = Math.min(weeks, Math.floor(ser.elapsed / 7) + 1);
  const ahead = ser.diff >= 0;
  hero(box, {
    lab: ser.ended ? `${o.semName} · tamamlandı` : ser.notStarted ? `${o.semName} · başlamadı` : `${o.semName} · ${wk}. hafta / ${weeks}`,
    val: fmt(ser.total),
    delta: ser.notStarted ? null : `${ahead ? '▲' : '▼'} ${Math.abs(ser.diff) >= 10 * T.HOUR ? `${Math.round(Math.abs(ser.diff) / T.HOUR)} sa` : fmt(Math.abs(ser.diff))} ${ahead ? 'önde' : 'geride'}`,
    tone: ahead ? '' : 'down',
  });
  box.append(ctitle('Dönem birikimi', `hedef ${fmt(ser.target)}`));
  const wrap = el('div', { class: 'chart-wrap' });
  box.append(wrap);
  const W = o.width, H = 204, L = 40, R = 12, Tp = 22, B = 22;
  const top = Math.max(ser.target, ser.total, ser.projection || 0) * 1.06;
  const ax = D.niceAxis(top);
  const sx = (d) => L + (d / ser.n) * (W - L - R);
  const sy = (v) => Tp + (1 - v / ax.top) * (H - Tp - B);
  const root = newSvg(wrap, W, H, `Dönem birikimi ${fmt(ser.total)}; hedef temposu ${fmt(ser.target)}`, o.animate);
  const hit = tipper(wrap);
  // sınav haftaları
  for (const b of D.examBands(o.exams, range)) {
    const x0 = sx((b.start - range.start) / DAY), x1 = sx((b.end - range.start) / DAY);
    s('rect', { cls: 'band', x: x0, y: Tp - 4, width: Math.max(4, x1 - x0), height: sy(0) - Tp + 4, rx: 6 }, root);
    const label = b.titles.length === 1 ? b.titles[0] : 'Sınavlar';
    s('text', { cls: 'band-lbl', x: (x0 + x1) / 2, y: Tp + 8, 'text-anchor': 'middle' }, root, label.length > 10 ? label.slice(0, 9) + '…' : label);
  }
  yAxis(root, ax, sy, L, R, W);
  s('line', { cls: 'pace', x1: sx(0), y1: sy(0), x2: sx(ser.n), y2: sy(ser.target) }, root);
  const pts = [[0, 0], ...ser.cum.map((v, i) => [i + 1, v])];
  const nowD = ser.ended ? ser.n : Math.min(ser.n, ser.elapsed);
  if (pts.length > 1) pts[pts.length - 1][0] = Math.max(pts[pts.length - 2][0], Math.min(pts[pts.length - 1][0], nowD));
  if (pts.length > 1) {
    const line = pts.map(([d, v]) => `${sx(d).toFixed(1)} ${sy(v).toFixed(1)}`).join('L');
    s('path', { cls: 'area', d: `M${line}L${sx(pts[pts.length - 1][0]).toFixed(1)} ${sy(0)}L${sx(0)} ${sy(0)}z`, fill: gradient(root, 'var(--accent)', 0.3) }, root);
    const [ld, lv] = pts[pts.length - 1];
    if (!ser.ended && ser.projection != null) {
      s('line', { cls: 'proj-acc', x1: sx(ld), y1: sy(lv), x2: sx(ser.n), y2: sy(ser.projection) }, root);
      s('circle', { cls: 'ring-dot acc', cx: sx(ser.n), cy: sy(ser.projection), r: 4 }, root);
      s('text', { cls: 'lbl', x: sx(ser.n), y: sy(ser.projection) - 10, 'text-anchor': 'end' }, root, `Tahmin ~${Math.round(ser.projection / T.HOUR)} sa`);
    }
    s('path', { cls: 'cum draw', pathLength: 1, d: 'M' + line }, root);
    s('circle', { cls: 'now-dot', cx: sx(ld), cy: sy(lv), r: 6 }, root);
    const left = sx(ld) > L + 90;
    s('text', { cls: 'lbl', x: left ? sx(ld) - 10 : sx(ld) + 10, y: sy(lv) - 9, 'text-anchor': left ? 'end' : 'start' }, root, `${ser.ended ? 'Toplam' : 'Şimdi'} ${hours1(lv)}`);
  }
  s('line', { cls: 'base', x1: L, x2: W - R, y1: sy(0), y2: sy(0) }, root);
  // ay etiketleri
  const first = new Date(range.start);
  let mStart = new Date(first.getFullYear(), first.getMonth(), 1).getTime();
  let lastX = -99;
  while (mStart < range.end) {
    const d = Math.max(0, (mStart - range.start) / DAY);
    const x = sx(d);
    if (x - lastX > 36) {
      s('text', { cls: 'ax', x, y: H - 5, 'text-anchor': d === 0 ? 'start' : 'middle' }, root, AY_K[new Date(mStart).getMonth()]);
      lastX = x;
    }
    mStart = T.addMonths(mStart, 1);
  }
  // haftalık ipuçları
  for (let w = 0; w < weeks; w++) {
    const d0 = w * 7, d1 = Math.min(ser.n, d0 + 7);
    if (d0 >= ser.daily.length) break;
    const wv = ser.daily.slice(d0, d1).reduce((a, b) => a + b, 0);
    const cumv = ser.cum[Math.min(ser.cum.length, d1) - 1];
    const ws = T.addDays(range.start, d0);
    hit(root, { x: sx(d0), y: Tp, width: sx(d1) - sx(d0), height: sy(0) - Tp }, sx((d0 + d1) / 2), sy(cumv) - 4, () => [
      el('b', { text: `${w + 1}. hafta · ${T.formatDayMonth(ws)}` }),
      el('div', { class: 'tip-total', text: fmt(wv) }),
      el('div', { class: 'num', text: `toplam ${fmt(cumv)}` })]);
  }
  const items = [{ kind: 'line', cls: 'sw-cum', name: 'Gerçekleşen' }, { kind: 'dash', name: `Günde ${fmt(o.goal)} temposu` }];
  if (D.examBands(o.exams, range).length) items.push({ cls: 'sw-band', name: 'Sınav haftası' });
  box.append(legend(items));
}

const RENDER = { today, week, month, semester };

// Ana giriş: box = grafik kartı, extra = ek kart (boşsa gizlenir)
export function renderPeriod(box, extra, o) {
  box.replaceChildren();
  extra.replaceChildren();
  o.width = Math.max(260, Math.floor(box.clientWidth || 329));
  RENDER[o.period](box, extra, o);
  extra.hidden = !extra.childNodes.length;
}

// Dönem ders payı halkası
export function donut(box, rows, total, { colorOf, animate, side = [] }) {
  box.replaceChildren();
  if (!rows.length) return;
  const ring = el('div', { class: 'donut-ring' });
  box.append(ring, el('div', { class: 'donut-side' }, side));
  box = ring;
  const Dm = 112, r = 44, sw = 15;
  const root = newSvg(box, Dm, Dm, `Ders payları: ${rows.map((x) => `${x.name} yüzde ${x.pct}`).join(', ')}`, animate);
  s('circle', { cx: Dm / 2, cy: Dm / 2, r, fill: 'none', stroke: 'var(--surface-2)', 'stroke-width': sw }, root);
  let a0 = -Math.PI / 2;
  const gapA = rows.length > 1 ? 2.5 / r : 0;
  const pt = (a) => `${(Dm / 2 + Math.cos(a) * r).toFixed(2)} ${(Dm / 2 + Math.sin(a) * r).toFixed(2)}`;
  rows.forEach((x, i) => {
    const a1 = a0 + (x.ms / total) * Math.PI * 2;
    const s0 = a0 + gapA / 2, s1 = Math.max(s0 + 0.001, a1 - gapA / 2);
    if (rows.length === 1) s('circle', { cls: 'arc ccs', cc: colorOf(x.courseId), cx: Dm / 2, cy: Dm / 2, r, fill: 'none', 'stroke-width': sw, i }, root);
    else s('path', { cls: 'arc ccs', cc: colorOf(x.courseId), d: `M${pt(s0)}A${r} ${r} 0 ${s1 - s0 > Math.PI ? 1 : 0} 1 ${pt(s1)}`, fill: 'none', 'stroke-width': sw, i }, root);
    a0 = a1;
  });
  s('text', { cls: 'donut-n', x: Dm / 2, y: Dm / 2 + 3, 'text-anchor': 'middle' }, root, String(Math.round(total / T.HOUR)));
  s('text', { cls: 'ax', x: Dm / 2, y: Dm / 2 + 18, 'text-anchor': 'middle' }, root, 'saat');
}
