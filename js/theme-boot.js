// Tema önyükleyici (klasik betik, <head>'de CSS'ten önce çalışır → ilk boyamada yanlış tema parlaması olmaz).
// CSP satır içi betiğe izin vermez; bu yüzden ayrı dosya. Tercih yalnızca bu cihazda tutulur (eşitlenmez).
// Tercihler: system (işletim sistemini izler) · light · dark · cozy.  <html data-theme> çözülmüş temayı taşır.
(function (root) {
  'use strict';
  var KEY = 'dersZamani.tema';
  var PREFS = ['system', 'light', 'dark', 'cozy'];
  // Tarayıcı çubuğu (theme-color) her temanın sayfa zeminiyle aynı
  var COLORS = { light: '#f7f5f2', dark: '#272a35', cozy: '#fbf3e6' };

  function normalize(p) { return PREFS.indexOf(p) >= 0 ? p : 'system'; }
  function resolve(pref, prefersDark) {
    pref = normalize(pref);
    if (pref === 'system') return prefersDark ? 'dark' : 'light';
    return pref;
  }

  var api = { KEY: KEY, PREFS: PREFS, COLORS: COLORS, normalize: normalize, resolve: resolve };

  if (typeof document !== 'undefined' && root.document === document) {
    var mq = typeof root.matchMedia === 'function' ? root.matchMedia('(prefers-color-scheme: dark)') : null;
    var listeners = [];
    var read = function () {
      try { return normalize(root.localStorage.getItem(KEY)); } catch (e) { return 'system'; }
    };
    var apply = function () {
      var pref = read();
      var theme = resolve(pref, !!(mq && mq.matches));
      var html = document.documentElement;
      html.setAttribute('data-theme', theme);
      html.setAttribute('data-theme-pref', pref);
      var metas = document.querySelectorAll('meta[name="theme-color"]');
      for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', COLORS[theme]);
      for (var j = 0; j < listeners.length; j++) listeners[j](theme, pref);
      return theme;
    };
    api.get = read;
    api.current = function () { return document.documentElement.getAttribute('data-theme') || 'light'; };
    api.set = function (pref) {
      try { root.localStorage.setItem(KEY, normalize(pref)); } catch (e) { /* yer yok */ }
      return apply();
    };
    api.onChange = function (fn) { listeners.push(fn); };
    api.apply = apply;
    if (mq) {
      var onSys = function () { if (read() === 'system') apply(); };
      if (mq.addEventListener) mq.addEventListener('change', onSys); else if (mq.addListener) mq.addListener(onSys);
    }
    // Başka sekmede değişirse burada da uygula
    root.addEventListener('storage', function (e) { if (e.key === KEY) apply(); });
    apply();
  }
  root.DZTheme = api;
})(typeof window !== 'undefined' ? window : globalThis);
