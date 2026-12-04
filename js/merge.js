// Cihazlar arası senkron için üç yönlü birleştirme. DOM'a ve ağa dokunmaz.
// base: iki tarafın en son ortak bildiği durum (son başarılı senkron), yoksa null.
// local: bu cihazdaki durum. remote: buluttaki durum, yoksa null.
// Kural: bir tarafta değişen alan o taraftan alınır; iki tarafta da yeni eklenenler birleşir;
// bir tarafta silinen ders/oturum silinmiş sayılır.

import { normalize, exportData } from './model.js';

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = sortKeys(v[k]);
    return out;
  }
  return v;
}

// Durumun karşılaştırılabilir metni (exportedAt hariç).
export function canon(state) {
  if (!state) return 'null';
  const { courses, sessions, active, semester, exams, semesters, settings } = exportData(state, 0);
  return JSON.stringify(sortKeys({ courses, sessions, active, semester, exams, semesters, settings }));
}

const same = (a, b) => JSON.stringify(sortKeys(a ?? null)) === JSON.stringify(sortKeys(b ?? null));

function mergeList(base, local, remote) {
  const B = new Map(base.map((x) => [x.id, x]));
  const L = new Map(local.map((x) => [x.id, x]));
  const R = new Map(remote.map((x) => [x.id, x]));
  const ids = [...new Set([...L.keys(), ...R.keys(), ...B.keys()])];
  const out = [];
  for (const id of ids) {
    const b = B.get(id), l = L.get(id), r = R.get(id);
    if (b) {
      if (!l || !r) continue; // bir tarafta silinmiş
      out.push(same(l, b) ? r : l);
    } else {
      out.push(l ?? r);
    }
  }
  return out;
}

function hasWork(s) {
  return s.sessions.length > 0 || s.active != null;
}

export function merge3(base, local, remote, now = Date.now()) {
  if (!remote) return local;
  if (!base) {
    // İlk senkron: bu cihazda kayıt yoksa buluttakini olduğu gibi al (varsayılan ders geri gelmesin).
    if (!hasWork(local)) return remote;
    base = { courses: [], sessions: [], active: null, semester: null };
  }
  const pick = (k) => (same(local[k], base[k]) ? remote[k] : local[k]);
  const raw = {
    courses: mergeList(base.courses, local.courses, remote.courses),
    sessions: mergeList(base.sessions, local.sessions, remote.sessions),
    active: same(local.active, base.active) ? remote.active : local.active,
    semester: pick('semester'),
    exams: mergeList(base.exams || [], local.exams || [], remote.exams || []),
    semesters: mergeList(base.semesters || [], local.semesters || [], remote.semesters || []),
    settings: pick('settings'),
  };
  if (raw.courses.length === 0) return local;
  // normalize: silinen derse ait oturumları ve aktif kronometreyi temizler, sıralar
  return normalize(raw, now).state;
}
