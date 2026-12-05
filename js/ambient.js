// Odak modu ortam sesleri — dosya yok, Web Audio ile sentezlenir.
// Çamaşır: alçak uğultu + ritmik çalkalanma; Yağmur: süzülmüş gürültü + plak cızırtısı + arada yumuşak lofi akorlar;
// Kum: ince tane tıkırtıları. Arayüz seslerinden (dersZamani.ses) bağımsız; tercih eşitlenmeyen dersZamani.ortam anahtarında.
// Varsayılan KAPALI: yalnızca kullanıcı odak modunda çal'a basınca açılır ve bu seçim hatırlanır.

export const AMBIENT_KEY = 'dersZamani.ortam';
const CEIL = 0.42;      // ses kaydırıcısı en üstteyken ana kazanç
const FADE_IN = 1.6;
const FADE_OUT = 0.6;

let pref = { on: false, vol: 0.5 };
try {
  const raw = JSON.parse(localStorage.getItem(AMBIENT_KEY) || 'null');
  if (raw && typeof raw === 'object') {
    pref.on = raw.on === true;
    if (Number.isFinite(raw.vol)) pref.vol = Math.min(1, Math.max(0, raw.vol));
  }
} catch { /* yok */ }

let ctx = null;
let out = null;         // ana kazanç (ses seviyesi + yumuşak açılış/kapanış)
let current = null;     // { scene, nodes: [], timers: [], bus }
const listeners = new Set();

function save() {
  try { localStorage.setItem(AMBIENT_KEY, JSON.stringify(pref)); } catch { /* yok */ }
}
function emit() { for (const f of listeners) { try { f(); } catch { /* yok */ } } }

export const isOn = () => pref.on;
export const volume = () => pref.vol;
export const isPlaying = () => !!current;
export const playingScene = () => current?.scene ?? null;
export function onChange(f) { listeners.add(f); return () => listeners.delete(f); }

export function setOn(on) {
  pref.on = !!on;
  save();
  if (!pref.on) stop();
  emit();
}

export function setVolume(v) {
  pref.vol = Math.min(1, Math.max(0, Number(v) || 0));
  save();
  if (ctx && out && current) {
    const t = ctx.currentTime;
    out.gain.cancelScheduledValues(t);
    out.gain.setTargetAtTime(level(), t, 0.08);
  }
  emit();
}

const level = () => Math.max(0.0001, pref.vol * pref.vol * CEIL); // algısal: kare eğri

// Bir kullanıcı hareketi içinde çağrılmalı (iOS).
function ensure() {
  const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (!AC) return false;
  try {
    if (!ctx) {
      ctx = new AC();
      out = ctx.createGain();
      out.gain.value = 0.0001;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 9000;
      out.connect(lp).connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return true;
  } catch { ctx = null; return false; }
}

// ---------- Ses kaynakları ----------

const buffers = {};
function noiseBuffer(kind) {
  if (buffers[kind]) return buffers[kind];
  const sr = ctx.sampleRate, len = Math.floor(sr * (kind === 'grains' ? 3.7 : kind === 'crackle' ? 5.3 : 4));
  const b = ctx.createBuffer(1, len, sr);
  const d = b.getChannelData(0);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  if (kind === 'pink') {
    // Paul Kellet pembe gürültü (yumuşak, "hışırtı")
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = rnd() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  } else if (kind === 'brown') {
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (rnd() * 2 - 1)) / 1.02; d[i] = last * 3.2; }
  } else if (kind === 'crackle') {
    // seyrek plak cızırtısı
    for (let i = 0; i < len; i++) d[i] = 0;
    const n = Math.floor(len / sr * 9);
    for (let k = 0; k < n; k++) {
      const p = Math.floor(rnd() * (len - 200)), a = (0.25 + rnd() * 0.75) * (rnd() < 0.5 ? -1 : 1);
      const L = 20 + Math.floor(rnd() * 90);
      for (let j = 0; j < L; j++) d[p + j] += a * Math.exp(-j / (L / 5)) * (rnd() * 2 - 1);
    }
  } else if (kind === 'grains') {
    // kum taneleri: sık, minik, sönümlenen tıkırtılar
    for (let i = 0; i < len; i++) d[i] = 0;
    const n = Math.floor(len / sr * 260);
    for (let k = 0; k < n; k++) {
      const p = Math.floor(rnd() * (len - 400)), a = 0.08 + rnd() * 0.32;
      const L = 30 + Math.floor(rnd() * 160);
      for (let j = 0; j < L; j++) d[p + j] += a * Math.exp(-j / (L / 4)) * (rnd() * 2 - 1);
    }
  }
  buffers[kind] = b;
  return b;
}

function loop(kind, rate = 1) {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuffer(kind);
  s.loop = true;
  s.playbackRate.value = rate;
  return s;
}
function filter(type, freq, Q = 0.7) {
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = Q;
  return f;
}
function gain(v) { const g = ctx.createGain(); g.gain.value = v; return g; }
function lfo(freq, depth, target, type = 'sine') {
  const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
  const g = gain(depth);
  o.connect(g).connect(target);
  return o;
}

const SCENES = {
  // Çamaşır makinesi: motor uğultusu + tamburla dönen yumuşak çalkalanma (~7 sn tur, tur başına 2 dalga)
  wash(bus, keep) {
    const hum = ctx.createOscillator(); hum.type = 'sine'; hum.frequency.value = 52;
    const hum2 = ctx.createOscillator(); hum2.type = 'triangle'; hum2.frequency.value = 104.6;
    const humG = gain(0.16), hum2G = gain(0.035);
    const humLp = filter('lowpass', 240);
    hum.connect(humG).connect(humLp); hum2.connect(hum2G).connect(humLp); humLp.connect(bus);
    const humWob = lfo(0.21, 0.04, humG.gain);
    const rumble = loop('brown'); const rG = gain(0.22);
    rumble.connect(filter('lowpass', 180)).connect(rG).connect(bus);
    // çalkalanma: süzülmüş gürültü, genliği ve süzgeci yavaşça dalgalanır
    const water = loop('pink', 0.9);
    const bp = filter('bandpass', 520, 0.9);
    const wG = gain(0.0);
    water.connect(bp).connect(wG).connect(bus);
    const amp = lfo(0.28, 0.32, wG.gain);
    const sweep = lfo(0.28, 260, bp.frequency);
    const base = ctx.createConstantSource ? ctx.createConstantSource() : null;
    if (base) { base.offset.value = 0.34; base.connect(wG.gain); }
    keep(hum, hum2, humWob, rumble, water, amp, sweep, base);
  },
  // Yağmurlu oda: kısık, dalgalanan yağmur (sağanak ↔ çisenti) + cama tek tük damlalar + cızırtı
  // + önde, düzenli çalan yumuşak lofi gitar arpeji (Fmaj7 – Em7 – Dm7 – Cmaj7, ~72 bpm).
  rain(bus, keep, every) {
    // Yağmur yoğunluğu sabit değil: iki yavaş, uyumsuz LFO toplamı 0'a yakın ile ~0.4 arasında gezinir
    const rainBus = gain(0.2);
    rainBus.connect(bus);
    const r1 = loop('pink'); const r1G = gain(1);
    r1.connect(filter('highpass', 420)).connect(filter('lowpass', 4200)).connect(r1G).connect(rainBus);
    const r2 = loop('pink', 1.37); const r2G = gain(0.18);
    r2.connect(filter('bandpass', 2400, 0.6)).connect(r2G).connect(rainBus);
    const swell1 = lfo(0.029, 0.11, rainBus.gain);
    const swell2 = lfo(0.071, 0.06, rainBus.gain, 'triangle');
    const cr = loop('crackle'); const crG = gain(0.09);
    cr.connect(filter('highpass', 1400)).connect(crG).connect(bus);
    keep(r1, r2, swell1, swell2, cr);

    // Cama vuran tek tük damlalar: kısa, rastgele aralıklı "tık"lar
    const dropBus = gain(0.12); dropBus.connect(bus);
    const drop = () => {
      if (!ctx || Math.random() > 0.35) return;
      const t = ctx.currentTime + Math.random() * 0.25;
      const o = ctx.createOscillator(); o.type = 'sine';
      const f = 1800 + Math.random() * 1600;
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.55, t + 0.06);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25 + Math.random() * 0.35, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      o.connect(g).connect(dropBus);
      o.start(t); o.stop(t + 0.12);
    };
    every(260, drop);

    // Lofi gitar: hızlı atak, doğal sönüm, süzgeci kapanan tel sesi; düzenli sekizlik arpej
    const CH = [[174.61, 220, 261.63, 329.63], [164.81, 196, 246.94, 293.66], [146.83, 174.61, 220, 261.63], [130.81, 164.81, 196, 246.94]];
    const gtr = gain(0.34);
    const warm = filter('lowpass', 2600);
    gtr.connect(warm).connect(bus);
    // hafif oda yansıması (kısa gecikme) daha "arkada çalan gitar" hissi verir
    const dly = ctx.createDelay(1); dly.delayTime.value = 0.23;
    const fb = gain(0.22); const wet = gain(0.18);
    warm.connect(dly); dly.connect(fb).connect(dly); dly.connect(wet).connect(bus);
    const pluck = (f, t, vel) => {
      const o1 = ctx.createOscillator(); o1.type = 'triangle'; o1.frequency.value = f;
      const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2; o2.detune.value = 3;
      const lp = filter('lowpass', 3200, 0.8);
      lp.frequency.setValueAtTime(3200, t);
      lp.frequency.exponentialRampToValueAtTime(700, t + 0.9);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vel, t + 0.006);
      g.gain.exponentialRampToValueAtTime(vel * 0.35, t + 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
      const h = gain(0.28);
      o1.connect(lp); o2.connect(h).connect(lp); lp.connect(g).connect(gtr);
      o1.start(t); o2.start(t); o1.stop(t + 2.3); o2.stop(t + 2.3);
    };
    const BEAT = 60 / 72;            // saniye
    const PATTERN = [0, 2, 1, 3, 2, 1, 3, 2]; // sekizlikler: akor tonları sırası
    let bar = 0;
    const playBar = () => {
      if (!ctx) return;
      const notes = CH[bar++ % CH.length];
      const t0 = ctx.currentTime + 0.06;
      // bas: ölçü başında kök sesin bir oktav altı
      pluck(notes[0] / 2, t0, 0.5);
      PATTERN.forEach((k, n) => {
        const swing = n % 2 ? 0.035 : 0;          // hafif lofi "swing"
        const vel = (n % 4 === 0 ? 0.42 : 0.3) * (0.9 + Math.random() * 0.2);
        pluck(notes[k] * (n >= 4 && k === 3 ? 2 : 1), t0 + n * BEAT / 2 + swing, vel);
      });
    };
    playBar();
    every(Math.round(BEAT * 4 * 1000), playBar);
  },
  // Kum: ince tane akışı + çok hafif hava
  sand(bus, keep) {
    const gr = loop('grains'); const gG = gain(0.5);
    gr.connect(filter('bandpass', 3400, 0.7)).connect(gG).connect(bus);
    const gr2 = loop('grains', 0.63); const g2G = gain(0.22);
    gr2.connect(filter('bandpass', 1700, 0.8)).connect(g2G).connect(bus);
    const flow = lfo(0.13, 0.12, gG.gain);
    const air = loop('pink', 0.8); const aG = gain(0.07);
    air.connect(filter('lowpass', 900)).connect(aG).connect(bus);
    keep(gr, gr2, flow, air);
  },
};

// Sahnenin sesini başlat (bir dokunuş içinde çağrılmalı). Zaten çalıyorsa sahne değiştirir.
export function play(scene) {
  if (!SCENES[scene]) return false;
  if (current && current.scene === scene) return true;
  if (!ensure()) return false;
  if (current) stop(true);
  try {
    const bus = ctx.createGain();
    bus.gain.value = 1;
    bus.connect(out);
    const nodes = [], timers = [];
    const keep = (...n) => { for (const x of n) if (x) { nodes.push(x); try { x.start(); } catch { /* yok */ } } };
    const every = (ms, f) => timers.push(setInterval(f, ms));
    SCENES[scene](bus, keep, every);
    current = { scene, nodes, timers, bus };
    const t = ctx.currentTime;
    out.gain.cancelScheduledValues(t);
    out.gain.setValueAtTime(Math.max(0.0001, out.gain.value), t);
    out.gain.exponentialRampToValueAtTime(level(), t + FADE_IN);
    emit();
    return true;
  } catch {
    current = null;
    return false;
  }
}

// Yavaşça kıs ve kaynakları kapat.
export function stop(immediate = false) {
  if (!current) return;
  const c = current;
  current = null;
  c.timers.forEach(clearInterval);
  const end = () => {
    for (const n of c.nodes) { try { n.stop(); } catch { /* yok */ } try { n.disconnect(); } catch { /* yok */ } }
    try { c.bus.disconnect(); } catch { /* yok */ }
  };
  if (ctx && !immediate) {
    const t = ctx.currentTime;
    c.bus.gain.cancelScheduledValues(t);
    c.bus.gain.setValueAtTime(c.bus.gain.value, t);
    c.bus.gain.linearRampToValueAtTime(0, t + FADE_OUT);
    setTimeout(end, FADE_OUT * 1000 + 80);
  } else end();
  if (ctx && out && !current) {
    const t = ctx.currentTime;
    out.gain.cancelScheduledValues(t);
    out.gain.setTargetAtTime(0.0001, t + (immediate ? 0 : FADE_OUT), 0.05);
  }
  emit();
}

// Test/yardımcı: ses bağlamı durumu
export function debugState() {
  return { ctx: ctx ? ctx.state : null, playing: current?.scene ?? null, on: pref.on, vol: pref.vol };
}
