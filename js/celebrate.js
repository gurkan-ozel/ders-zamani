// Kutlamalar: hangi başarının (seri, haftalık hedef) "yeni" olduğunu bulan saf fonksiyonlar.
// DOM'a ve depoya dokunmaz; app.js atılan kutlamaların anahtarlarını ayrı (eşitlenmeyen)
// bir localStorage anahtarında tutar ki her olay yalnızca bir kez kutlansın.
//
// Anahtarlar:
//   streak:<bugünISO>                 bugünün seri hedefi tutturuldu
//   goal:<dersId>:<haftaBaşıISO>      dersin haftalık hedefi tutturuldu
//   daily:<dersId>:<bugünISO>         dersin günlük hedefi tutturuldu

import * as T from './time.js';
import { streak } from './insights.js';
import { DEFAULT_STREAK_MIN } from './model.js';

export const FIRED_KEY = 'dersZamani.kutlamalar';
export const MILESTONES = [3, 7, 14, 30, 50, 100];
export const KEEP_DAYS = 21;
const ORDER = { streak: 0, goal: 1, daily: 2 };

export function streakKey(now) {
  return `streak:${T.toISODate(now)}`;
}

export function dailyKey(courseId, now) {
  return `daily:${courseId}:${T.toISODate(now)}`;
}

export function goalKey(courseId, now) {
  return `goal:${courseId}:${T.toISODate(T.startOfWeek(now))}`;
}

// Şu an kazanılmış (bugüne / bu haftaya ait) başarılar.
export function earned(state, now) {
  const minMin = state.settings?.streakMin ?? DEFAULT_STREAK_MIN;
  const out = [];
  const st = streak(state.sessions, now, minMin);
  if (st.todayDone) {
    // Dünkü haliyle en iyi seri: rekor kırıldı mı?
    const yEnd = T.startOfDay(now) - 1;
    const prevBest = streak(state.sessions, yEnd, minMin).best;
    const count = st.current;
    out.push({
      key: streakKey(now), type: 'streak', count, best: st.best, prevBest,
      milestone: MILESTONES.includes(count) ? count : null,
      newBest: count > prevBest && prevBest >= 2,
    });
  }
  const week = T.rangeFor('week', now);
  const totals = T.totalsByCourse(state.sessions, week);
  for (const c of state.courses) {
    if (!c.goalMin) continue;
    const ms = totals.get(c.id) || 0;
    if (ms >= c.goalMin * T.MINUTE) {
      out.push({ key: goalKey(c.id, now), type: 'goal', courseId: c.id, goalMin: c.goalMin, total: ms });
    }
  }
  const today = T.totalsByCourse(state.sessions, T.rangeFor('today', now));
  for (const c of state.courses) {
    if (!c.dailyGoalMin) continue;
    const ms = today.get(c.id) || 0;
    if (ms >= c.dailyGoalMin * T.MINUTE) {
      out.push({ key: dailyKey(c.id, now), type: 'daily', courseId: c.id, goalMin: c.dailyGoalMin, total: ms });
    }
  }
  return out;
}

// Henüz kutlanmamış olanlar; seri önce gelir (en büyük an), sonra hedefler.
export function pending(list, fired) {
  const set = fired instanceof Set ? fired : new Set(fired || []);
  return list.filter((x) => !set.has(x.key))
    .sort((a, b) => ORDER[a.type] - ORDER[b.type]);
}

// Anahtardaki tarih (seri: gün, hedef: hafta başı).
function keyDate(key) {
  const m = /(\d{4}-\d{2}-\d{2})$/.exec(key);
  return m ? T.parseISODate(m[1]) : null;
}

// Eski anahtarları at (KEEP_DAYS günden eski); bozuk anahtarlar da atılır.
export function prune(keys, now, keepDays = KEEP_DAYS) {
  const limit = T.addDays(T.startOfDay(now), -keepDays);
  return [...new Set(keys)].filter((k) => {
    const d = keyDate(k);
    return d != null && d >= limit;
  });
}

// Depodaki metni oku; yoksa null (ilk çalıştırma), bozuksa boş liste.
export function parseFired(text) {
  if (text == null) return null;
  try {
    const v = JSON.parse(text);
    const keys = Array.isArray(v) ? v : v && Array.isArray(v.keys) ? v.keys : [];
    return keys.filter((k) => typeof k === 'string' && k.length < 200);
  } catch {
    return [];
  }
}

export function serializeFired(keys) {
  return JSON.stringify({ v: 1, keys });
}

// Seri sayısına göre başlık ve cesaret cümlesi. pick: 0..1 arası (çeşitlilik için).
const LINES = [
  'Ateş yanıyor! Yarın da gel, seri büyüsün.',
  'Bugünü de cebe koydun. Böyle devam!',
  'Disiplin kazanıyor. Harikasın!',
  'Küçük adımlar, büyük sonuçlar.',
  'Her gün biraz daha güçlüsün.',
];
const MILESTONE_LINES = {
  3: '3 gün üst üste! Alışkanlık filizleniyor.',
  7: 'Tam bir hafta! Bu artık bir alışkanlık.',
  14: 'İki hafta kesintisiz. Muhteşem gidiyorsun!',
  30: 'Bir ay boyunca her gün! Seni durdurmak zor.',
  50: '50 gün! Efsane modundasın.',
  100: '100 gün! Gerçek bir efsane.',
};
const MILESTONE_BADGES = { 3: '3 gün', 7: '1 hafta', 14: '2 hafta', 30: '1 ay', 50: '50 gün', 100: '100 gün' };

export function streakCopy(c, pick = 0) {
  let line;
  if (c.milestone) line = MILESTONE_LINES[c.milestone];
  else if (c.newBest) line = `Yeni rekor! Önceki en iyin ${c.prevBest} gündü.`;
  else if (c.count <= 1) line = 'Harika bir başlangıç! Yarın da gel, seri büyüsün.';
  else line = LINES[Math.floor(Math.min(0.999, Math.max(0, pick)) * LINES.length)];
  return {
    title: `${c.count} günlük seri!`,
    line,
    badge: c.milestone ? MILESTONE_BADGES[c.milestone] : c.newBest ? 'Yeni rekor' : null,
  };
}
