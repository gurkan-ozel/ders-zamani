// Yağmur sahnesi gün döngüsü: güneş 06–18 parabolü, gece ay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { skyAt, SKY } from '../js/scenes.js';

const at = (h, m = 0) => new Date(2026, 11, 5, h, m);

test('güneş 06:00 solda doğar, 12:00 tepede, 18:00 sağda batar', () => {
  const r = skyAt(at(6)), n = skyAt(at(12)), s = skyAt(at(17, 59));
  assert.equal(r.day, true); assert.equal(r.sun.x, SKY.x0); assert.equal(r.sun.y, SKY.horizon);
  assert.equal(n.sun.x, (SKY.x0 + SKY.x1) / 2); assert.equal(n.sun.y, SKY.peak);
  assert.ok(s.sun.x > SKY.x1 - 1 && s.sun.y > SKY.horizon - 2);
  // simetri: 09 ve 15 aynı yükseklikte
  assert.ok(Math.abs(skyAt(at(9)).sun.y - skyAt(at(15)).sun.y) < 1e-9);
  assert.equal(n.moon, null); assert.equal(n.night, 0);
});

test('18:00 sonrası ay ve gece; gece yarısı ay tepede', () => {
  const e = skyAt(at(18)), m = skyAt(at(0)), l = skyAt(at(5, 30));
  assert.equal(e.day, false); assert.equal(e.sun, null); assert.equal(e.moon.x, SKY.x0);
  assert.equal(m.moon.y, SKY.peak); assert.equal(m.night, 1);
  assert.ok(l.moon.x > 290 && l.night > 0.99);
  assert.ok(skyAt(at(18, 15)).night > 0.5 && skyAt(at(17, 45)).night < 0.5);
  assert.ok(skyAt(at(18)).dusk === 1 && skyAt(at(12)).dusk === 0);
});
