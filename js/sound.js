// Küçük, yumuşak arayüz sesleri — dosya yok, Web Audio ile sentezlenir.
// AudioContext yalnızca bir kullanıcı dokunuşunda oluşturulur/sürdürülür (iOS kuralı).
// Tercih eşitlenmeyen ayrı bir anahtarda: dersZamani.ses ('1' açık, '0' kapalı; varsayılan açık).

export const SOUND_KEY = 'dersZamani.ses';
const MASTER = 0.32; // genel ses seviyesi: kısık

let ctx = null;
let master = null;
let enabled = true;

try { enabled = localStorage.getItem(SOUND_KEY) !== '0'; } catch { /* yok */ }

export function isOn() { return enabled; }

export function setOn(on) {
  enabled = !!on;
  try { localStorage.setItem(SOUND_KEY, enabled ? '1' : '0'); } catch { /* yok */ }
  if (enabled) { unlock(); play('toggle'); }
}

// Bir kullanıcı hareketi içinde çağrılmalı.
export function unlock() {
  if (!enabled) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try {
    if (!ctx) {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = MASTER;
      // Hafif yumuşatma: tiz uçları törpüle
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 7000;
      master.connect(lp).connect(ctx.destination);
      // iOS'u uyandırmak için sessiz kısa tampon
      const b = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = b; src.connect(ctx.destination); src.start(0);
    }
    if (ctx.state === 'suspended') ctx.resume();
  } catch { ctx = null; }
}

// Tek nota: zarf (attack/decay) + isteğe bağlı üst harmonik ile çan benzeri tını.
function note(freq, t, { dur = 0.25, type = 'sine', gain = 0.5, attack = 0.008, bell = 0, glide = 0 } = {}) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (glide) o.frequency.exponentialRampToValueAtTime(freq * glide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
  if (bell) {
    const o2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(freq * 2.01, t);
    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.exponentialRampToValueAtTime(gain * bell, t + attack);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.6);
    o2.connect(g2).connect(master);
    o2.start(t);
    o2.stop(t + dur);
  }
}

const N = { C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880, B5: 987.77, C6: 1046.5, D6: 1174.66, E6: 1318.51, G6: 1567.98 };

const SOUNDS = {
  tap(t) { note(1400, t, { dur: 0.045, gain: 0.12, glide: 0.7 }); },
  toggle(t) { note(N.E5, t, { dur: 0.09, gain: 0.25, type: 'triangle' }); note(N.A5, t + 0.07, { dur: 0.14, gain: 0.25, type: 'triangle' }); },
  start(t) {
    note(N.C5, t, { dur: 0.16, type: 'triangle', gain: 0.35 });
    note(N.G5, t + 0.09, { dur: 0.28, type: 'triangle', gain: 0.35, bell: 0.2 });
  },
  pause(t) { note(N.G5, t, { dur: 0.12, type: 'triangle', gain: 0.25 }); note(N.D5, t + 0.08, { dur: 0.2, type: 'triangle', gain: 0.25 }); },
  // Oturum bitti: parlak üçlü çan
  finish(t) {
    [N.E5, N.G5, N.C6].forEach((f, i) => note(f, t + i * 0.085, { dur: 0.5, gain: 0.32, bell: 0.35 }));
  },
  count(t) { note(N.E6, t, { dur: 0.05, gain: 0.08, type: 'triangle' }); },
  // Seri: yükselen arpej + parlak akor
  fanfare(t) {
    const seq = [N.C5, N.E5, N.G5, N.C6, N.E6];
    seq.forEach((f, i) => note(f, t + i * 0.075, { dur: 0.22, type: 'triangle', gain: 0.34 }));
    const end = t + seq.length * 0.075 + 0.02;
    [N.C6, N.E6, N.G6].forEach((f) => note(f, end, { dur: 1.1, gain: 0.2, bell: 0.3 }));
    note(N.C5 / 2, end, { dur: 0.9, type: 'sine', gain: 0.25 });
  },
  // Hedef: iki vuruşlu çan
  ding(t) {
    note(N.G5, t, { dur: 0.35, gain: 0.3, bell: 0.4 });
    note(N.D6, t + 0.12, { dur: 0.9, gain: 0.32, bell: 0.45 });
  },
  pop(t) { note(600, t, { dur: 0.08, gain: 0.2, glide: 1.8 }); },
};

export function play(name) {
  if (!enabled) return;
  unlock();
  if (!ctx || !SOUNDS[name]) return;
  try { SOUNDS[name](ctx.currentTime + 0.01); } catch { /* ses kritik değil */ }
}

// Titreşim (yalnızca Android/Chrome; iOS'ta yok sayılır).
export function buzz(pattern) {
  try { if (navigator.vibrate) navigator.vibrate(pattern); } catch { /* yok */ }
}
