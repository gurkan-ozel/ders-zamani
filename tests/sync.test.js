// Senkron testleri: üç yönlü birleştirme ve sahte Firebase ile iki cihaz senaryoları.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';
import { merge3, canon } from '../js/merge.js';
import { createSync, BASE_KEY } from '../js/sync.js';

const NOW = new Date(2026, 10, 10, 15, 0).getTime();
const clone = (s) => M.normalize(M.exportData(s), NOW).state;
const manual = (s, date, h, course = 'psyc100') => M.addManual(s, { courseId: course, date, hours: h, minutes: 0 }, NOW);

test('merge3: iki cihazda eklenen oturumlar birleşir, silinen silinmiş kalır', () => {
  const base = M.defaultState(NOW);
  const gone = manual(base, '2026-11-01', 1);
  const local = clone(base), remote = clone(base);
  manual(local, '2026-11-02', 2);
  manual(remote, '2026-11-03', 3);
  M.deleteSession(remote, gone.id);
  const m = merge3(base, local, remote, NOW);
  assert.equal(m.sessions.length, 2);
  assert.ok(!m.sessions.some((s) => s.id === gone.id));
});

test('merge3: ders silinince o derse ait, diğer cihazda eklenen oturum da gider', () => {
  const base = M.defaultState(NOW);
  const c = M.addCourse(base, 'ECON 201');
  const local = clone(base), remote = clone(base);
  M.deleteCourse(local, c.id);
  manual(remote, '2026-11-03', 1, c.id);
  const m = merge3(base, local, remote, NOW);
  assert.equal(m.courses.length, 1);
  assert.equal(m.sessions.length, 0);
});

test('merge3: ilk senkron, boş cihaz buluttakini olduğu gibi alır', () => {
  const remote = M.defaultState(NOW);
  M.deleteCourse(remote, M.addCourse(remote, "X").id);
  M.renameCourse(remote, 'psyc100', 'ECON 101');
  manual(remote, '2026-11-03', 1);
  const local = M.defaultState(NOW);
  assert.equal(canon(merge3(null, local, remote, NOW)), canon(remote));
});

test('merge3: ilk senkron, iki tarafta da kayıt varsa hiçbiri kaybolmaz', () => {
  const a = M.defaultState(NOW); manual(a, '2026-11-02', 2);
  const b = M.defaultState(NOW); manual(b, '2026-11-03', 3); M.addCourse(b, 'MATH 203');
  const m = merge3(null, a, b, NOW);
  assert.equal(m.sessions.length, 2);
  assert.equal(m.courses.length, 2);
});

// ---------- Sahte Firebase ----------

function fakeFirebase() {
  const db = new Map(); // uid -> { data, updateTime }
  const users = new Map(); // email -> { uid, password }
  let clock = 0;
  const json = (status, body) => ({ ok: status < 300, status, json: async () => body });
  const fetch = async (url, opts = {}) => {
    const u = new URL(url);
    if (u.host === 'identitytoolkit.googleapis.com') {
      const b = JSON.parse(opts.body);
      if (u.pathname.endsWith(':signUp')) {
        if (users.has(b.email)) return json(400, { error: { message: 'EMAIL_EXISTS' } });
        users.set(b.email, { uid: `u${users.size + 1}`, password: b.password });
      }
      const user = users.get(b.email);
      if (!user || user.password !== b.password) return json(400, { error: { message: 'INVALID_LOGIN_CREDENTIALS' } });
      return json(200, { localId: user.uid, email: b.email, idToken: `tok-${user.uid}`, refreshToken: 'r', expiresIn: '3600' });
    }
    if (u.host === 'firestore.googleapis.com') {
      const uid = decodeURIComponent(u.pathname.split('/').pop());
      if (opts.headers?.Authorization !== `Bearer tok-${uid}`) return json(403, { error: { status: 'PERMISSION_DENIED' } });
      const doc = db.get(uid);
      if (!opts.method || opts.method === 'GET') {
        if (!doc) return json(404, { error: { status: 'NOT_FOUND', message: `Document "projects/p/databases/(default)/documents/users/${uid}" not found.` } });
        return json(200, { fields: { data: { stringValue: doc.data } }, updateTime: doc.updateTime });
      }
      const ut = u.searchParams.get('currentDocument.updateTime');
      const mustNotExist = u.searchParams.get('currentDocument.exists') === 'false';
      if ((ut && (!doc || doc.updateTime !== ut)) || (mustNotExist && doc)) {
        return json(400, { error: { status: 'FAILED_PRECONDITION' } });
      }
      const body = JSON.parse(opts.body);
      db.set(uid, { data: body.fields.data.stringValue, updateTime: `t${++clock}` });
      return json(200, {});
    }
    throw new Error(`beklenmeyen istek ${url}`);
  };
  return { fetch, db };
}

function device(name) {
  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
  const d = { name, state: M.defaultState(NOW), storage };
  d.sync = createSync({
    storage, getState: () => d.state, applyState: (s) => { d.state = s; },
    config: { apiKey: 'k', projectId: 'p' },
  });
  return d;
}

test('iki cihaz: iPhone verisi buluta çıkar, Mac alır, değişiklikler iki yönde taşınır', async () => {
  const fb = fakeFirebase();
  globalThis.fetch = fb.fetch;
  const phone = device('iphone'), mac = device('mac');
  manual(phone.state, '2026-11-02', 2);
  manual(phone.state, '2026-11-03', 1);
  M.addCourse(phone.state, 'ECON 201');
  const phoneBefore = canon(phone.state);

  await phone.sync.signIn('a@b.c', 'secret1', true);
  assert.equal(phone.sync.status.state, 'ok', phone.sync.status.error);
  assert.equal(canon(phone.state), phoneBefore, 'iPhone verisi değişmemeli');

  await mac.sync.signIn('a@b.c', 'secret1');
  assert.equal(canon(mac.state), phoneBefore, 'Mac buluttakini almalı');

  // Mac'te ekle, iPhone'da sil
  manual(mac.state, '2026-11-04', 4);
  const del = phone.state.sessions[0].id;
  M.deleteSession(phone.state, del);
  await phone.sync.syncNow();
  await mac.sync.syncNow();
  await phone.sync.syncNow();
  assert.equal(canon(phone.state), canon(mac.state));
  assert.equal(phone.state.sessions.length, 2);
  assert.ok(!mac.state.sessions.some((s) => s.id === del));
  assert.ok(phone.storage.getItem(BASE_KEY));
});

test('çakışan yazma: arada başka cihaz yazdıysa yeniden okuyup birleştirir', async () => {
  const fb = fakeFirebase();
  const phone = device('iphone'), ipad = device('ipad');
  globalThis.fetch = fb.fetch;
  await phone.sync.signIn('x@y.z', 'secret1', true);
  await ipad.sync.signIn('x@y.z', 'secret1');
  manual(phone.state, '2026-11-02', 2);
  manual(ipad.state, '2026-11-05', 1);
  // iPad okuduktan hemen sonra iPhone yazsın
  let first = true;
  globalThis.fetch = async (url, opts) => {
    const r = await fb.fetch(url, opts);
    if (first && (!opts?.method) && url.includes('firestore')) { first = false; await phone.sync.syncNow(); }
    return r;
  };
  await ipad.sync.syncNow();
  globalThis.fetch = fb.fetch;
  await phone.sync.syncNow();
  assert.equal(ipad.state.sessions.length, 2);
  assert.equal(canon(phone.state), canon(ipad.state));
});

test('yanlış şifre anlaşılır hata verir, veriye dokunmaz', async () => {
  const fb = fakeFirebase();
  globalThis.fetch = fb.fetch;
  const a = device('a');
  await a.sync.signIn('q@w.e', 'secret1', true);
  const b = device('b');
  manual(b.state, '2026-11-02', 2);
  const before = canon(b.state);
  await assert.rejects(b.sync.signIn('q@w.e', 'yanlis'), /hatalı/);
  assert.equal(canon(b.state), before);
  assert.equal(b.sync.account, null);
});
