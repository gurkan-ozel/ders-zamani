// Tema önyükleyicisinin saf mantığı (js/theme-boot.js klasik betik; tarayıcı dışında yalnızca API'yi tanımlar).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../js/theme-boot.js', import.meta.url), 'utf8');
const ctx = {};
vm.runInNewContext(src, { window: ctx });
const T = ctx.DZTheme;

test('tema tercihi: bilinmeyen/boş değer Sistem sayılır', () => {
  assert.equal(T.KEY, 'dersZamani.tema');
  assert.equal(T.normalize(null), 'system');
  assert.equal(T.normalize('pembe'), 'system');
  for (const p of ['system', 'light', 'dark', 'cozy']) assert.equal(T.normalize(p), p);
});

test('tema çözümü: Sistem işletim sistemini izler, diğerleri sabittir', () => {
  assert.equal(T.resolve('system', false), 'light');
  assert.equal(T.resolve('system', true), 'dark');
  assert.equal(T.resolve(undefined, true), 'dark');
  assert.equal(T.resolve('light', true), 'light');
  assert.equal(T.resolve('dark', false), 'dark');
  assert.equal(T.resolve('cozy', true), 'cozy');
});

test('her tema için tarayıcı çubuğu rengi tanımlı', () => {
  for (const t of ['light', 'dark', 'cozy']) assert.match(T.COLORS[t], /^#[0-9a-f]{6}$/);
});
