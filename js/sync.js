// Bulut senkronu: Firebase Authentication (e-posta/şifre) + Cloud Firestore, REST API ile.
// SDK yüklenmez; uygulama çevrimdışı da aynen çalışır, bağlantı gelince eşitler.
// Her kullanıcının tüm verisi users/{uid} belgesinde tek bir JSON metni olarak durur.
// Yazmalar belgenin updateTime'ına koşullu yapılır: arada başka cihaz yazdıysa yeniden okunup birleştirilir.

import * as M from './model.js';
import { merge3, canon } from './merge.js';
import { FIREBASE } from './firebase-config.js';

export const AUTH_KEY = 'dersZamani.hesap';
export const BASE_KEY = 'dersZamani.senkronTaban';

const AUTH_URL = 'https://identitytoolkit.googleapis.com/v1/accounts';
const TOKEN_URL = 'https://securetoken.googleapis.com/v1/token';

export class SyncError extends Error {
  constructor(message, { signOut = false } = {}) { super(message); this.signOut = signOut; }
}

const AUTH_MESSAGES = {
  EMAIL_EXISTS: 'Bu e-postayla zaten bir hesap var. "Giriş yap"ı deneyin.',
  EMAIL_NOT_FOUND: 'E-posta veya şifre hatalı.',
  INVALID_PASSWORD: 'E-posta veya şifre hatalı.',
  INVALID_LOGIN_CREDENTIALS: 'E-posta veya şifre hatalı.',
  INVALID_EMAIL: 'E-posta adresi geçersiz.',
  MISSING_PASSWORD: 'Şifre girin.',
  WEAK_PASSWORD: 'Şifre en az 6 karakter olmalı.',
  TOO_MANY_ATTEMPTS_TRY_LATER: 'Çok fazla deneme yapıldı. Biraz sonra tekrar deneyin.',
  USER_DISABLED: 'Bu hesap devre dışı.',
  OPERATION_NOT_ALLOWED: 'Firebase\'de e-posta/şifre girişi açık değil (Authentication → Sign-in method).',
  CONFIGURATION_NOT_FOUND: 'Firebase\'de Authentication henüz başlatılmamış.',
  ADMIN_ONLY_OPERATION: 'Yeni hesap açma kapatılmış.',
};

function authMessage(code) {
  const key = String(code || '').split(' ')[0].split(':')[0];
  return AUTH_MESSAGES[key] || `Giriş yapılamadı (${code || 'bilinmeyen hata'}).`;
}

async function request(url, opts) {
  let res;
  try {
    res = await fetch(url, { ...opts, referrerPolicy: 'no-referrer', cache: 'no-store' });
  } catch {
    throw new SyncError('Bağlantı yok. İnternet gelince otomatik eşitlenecek.');
  }
  let body = null;
  try { body = await res.json(); } catch { /* boş gövde */ }
  return { res, body };
}

function readJSON(storage, key) {
  try {
    const t = storage.getItem(key);
    return t ? JSON.parse(t) : null;
  } catch { return null; }
}

export function createSync({ storage, getState, applyState, onStatus = () => {}, config = FIREBASE }) {
  const syncConfigured = Boolean(config.apiKey && config.projectId);
  let account = readJSON(storage, AUTH_KEY); // { uid, email, idToken, refreshToken, expiresAt }
  let running = null;
  let again = false;
  let timer = null;
  let status = { state: 'idle', lastSync: null, error: null };

  const setStatus = (patch) => { status = { ...status, ...patch }; onStatus(status); };
  const saveAccount = () => {
    if (account) storage.setItem(AUTH_KEY, JSON.stringify(account));
    else storage.removeItem(AUTH_KEY);
  };

  function adoptAuth(data) {
    const uid = data.localId || data.user_id;
    const prev = account;
    account = {
      uid,
      email: data.email || prev?.email || '',
      idToken: data.idToken || data.id_token,
      refreshToken: data.refreshToken || data.refresh_token,
      expiresAt: Date.now() + (Number(data.expiresIn || data.expires_in) || 3600) * 1000,
    };
    saveAccount();
  }

  async function authCall(action, payload) {
    if (!syncConfigured) throw new SyncError('Bulut senkronu kurulmamış.');
    const { res, body } = await request(`${AUTH_URL}:${action}?key=${encodeURIComponent(config.apiKey)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    });
    if (!res.ok) throw new SyncError(authMessage(body?.error?.message));
    return body;
  }

  async function token() {
    if (!account) throw new SyncError('Giriş yapılmamış.', { signOut: true });
    if (account.idToken && account.expiresAt - 60_000 > Date.now()) return account.idToken;
    const { res, body } = await request(`${TOKEN_URL}?key=${encodeURIComponent(config.apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: account.refreshToken }).toString(),
    });
    if (!res.ok) {
      const code = body?.error?.message || '';
      if (res.status === 400 || res.status === 403) {
        throw new SyncError('Oturum süresi doldu; tekrar giriş yapın. Verileriniz bu cihazda duruyor.', { signOut: true });
      }
      throw new SyncError(`Oturum yenilenemedi (${code || res.status}).`);
    }
    adoptAuth(body);
    return account.idToken;
  }

  const docUrl = () => `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(config.projectId)}`
    + `/databases/(default)/documents/users/${encodeURIComponent(account.uid)}`;

  function firestoreError(res, body) {
    const msg = body?.error?.message || '';
    if (res.status === 403) return new SyncError('Bulut erişimi reddedildi. Firestore kurallarını kontrol edin.');
    if (res.status === 404 && /database.*does not exist/i.test(msg)) return new SyncError('Firestore veritabanı henüz oluşturulmamış.');
    if (res.status === 401) return new SyncError('Oturum geçersiz; tekrar giriş yapın.', { signOut: true });
    return new SyncError(`Bulut hatası (${res.status}${msg ? `: ${msg}` : ''}).`);
  }

  async function getRemote() {
    const { res, body } = await request(docUrl(), { headers: { Authorization: `Bearer ${await token()}` } });
    // Belge yoksa (ilk giriş) mesaj "Document \"projects/…/databases/(default)/…\" not found" olur;
    // veritabanı yoksa "The database (default) does not exist…".
    if (res.status === 404 && body?.error?.status === 'NOT_FOUND' && !/does not exist/i.test(body.error.message || '')) {
      return { state: null, updateTime: null };
    }
    if (!res.ok) throw firestoreError(res, body);
    const text = body?.fields?.data?.stringValue;
    if (typeof text !== 'string') return { state: null, updateTime: body.updateTime };
    // Buluttaki kayıt bozuksa üzerine yazmayız
    const { state } = M.parseBackupText(text);
    return { state, updateTime: body.updateTime };
  }

  // true: yazıldı, false: arada başka cihaz yazdı (yeniden dene)
  async function putRemote(state, updateTime) {
    const pre = updateTime
      ? `currentDocument.updateTime=${encodeURIComponent(updateTime)}`
      : 'currentDocument.exists=false';
    const data = JSON.stringify(M.exportData(state));
    const { res, body } = await request(`${docUrl()}?${pre}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: {
        data: { stringValue: data },
        updatedAt: { timestampValue: new Date().toISOString() },
      } }),
    });
    if (res.ok) return true;
    const st = body?.error?.status;
    if (st === 'FAILED_PRECONDITION' || st === 'ALREADY_EXISTS' || st === 'ABORTED') return false;
    throw firestoreError(res, body);
  }

  function loadBase() {
    const b = readJSON(storage, BASE_KEY);
    if (!b || b.uid !== account.uid || typeof b.data !== 'string') return null;
    try { return M.parseBackupText(b.data).state; } catch { return null; }
  }

  function saveBase(state) {
    storage.setItem(BASE_KEY, JSON.stringify({ uid: account.uid, data: JSON.stringify(M.exportData(state)) }));
  }

  async function runOnce() {
    for (let attempt = 0; attempt < 5; attempt++) {
      const snapshot = getState();
      const snapCanon = canon(snapshot);
      const remote = await getRemote();
      const merged = merge3(loadBase(), snapshot, remote.state);
      const mergedCanon = canon(merged);
      if (mergedCanon !== canon(remote.state)) {
        if (!(await putRemote(merged, remote.updateTime))) continue;
      }
      saveBase(merged);
      const current = getState();
      if (canon(current) === snapCanon) {
        if (mergedCanon !== snapCanon) applyState(merged);
      } else {
        // Senkron sürerken bu cihazda yapılan değişiklikleri koru, sonra tekrar gönder
        applyState(merge3(snapshot, current, merged));
        again = true;
      }
      return;
    }
    throw new SyncError('Bulut meşgul; biraz sonra tekrar denenecek.');
  }

  async function syncNow() {
    if (!syncConfigured || !account) return;
    if (running) { again = true; return running; }
    running = (async () => {
      setStatus({ state: 'syncing', error: null });
      try {
        do {
          again = false;
          await runOnce();
        } while (again);
        setStatus({ state: 'ok', lastSync: Date.now(), error: null });
      } catch (e) {
        if (e instanceof SyncError && e.signOut) { account = null; saveAccount(); }
        setStatus({ state: 'error', error: e instanceof M.DataError
          ? 'Buluttaki veri okunamadı; üzerine yazılmadı.' : (e.message || String(e)) });
      } finally {
        running = null;
      }
    })();
    return running;
  }

  function schedule(delay = 1500) {
    if (!syncConfigured || !account) return;
    clearTimeout(timer);
    timer = setTimeout(syncNow, delay);
  }

  async function signIn(email, password, create = false) {
    const data = await authCall(create ? 'signUp' : 'signInWithPassword',
      { email: email.trim(), password, returnSecureToken: true });
    adoptAuth({ ...data, email: data.email || email.trim() });
    await syncNow();
    return status;
  }

  async function resetPassword(email) {
    await authCall('sendOobCode', { requestType: 'PASSWORD_RESET', email: email.trim() });
  }

  function signOut() {
    clearTimeout(timer);
    account = null;
    saveAccount();
    try { storage.removeItem(BASE_KEY); } catch { /* yok */ }
    setStatus({ state: 'idle', lastSync: null, error: null });
  }

  return {
    get configured() { return syncConfigured; },
    get account() { return account ? { email: account.email, uid: account.uid } : null; },
    get status() { return status; },
    signIn, resetPassword, signOut, syncNow, schedule,
  };
}
