import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack, meters, fmtKm, fmtPace, cleanPoints, packPoints, unpackPoints } from '../gps.js';

const LAT = -23.55;
const LON = -46.63;
const north = (m) => LAT + m / 111194.93;
const at = (t, m, acc = 8) => ({ t, lat: north(m), lon: LON, acc });
/** Corre `sec` segundos a `speed` m/s, uma posição por segundo. */
const go = (tr, t, m, sec, speed, type = 'correr') => {
  for (let i = 1; i <= sec; i++) tr.add(at(t + i, m + i * speed), type);
};

test('mede a distância entre dois pontos conhecidos', () => {
  assert.ok(Math.abs(meters({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }) - 111195) < 1);
});

test('1 km a 6:00 por km', () => {
  const tr = createTrack();
  tr.add(at(0, 0), 'correr');
  go(tr, 0, 0, 360, 1000 / 360);
  assert.ok(Math.abs(tr.distance - 1000) < 6);
  assert.ok(Math.abs(tr.pace(360) - 360) < 15);
  const s = tr.summary();
  assert.ok(Math.abs(s.moving / (s.m / 1000) - 360) < 3);
});

test('volta de 400 m com ruído de 3 m fica dentro de 3%', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const tr = createTrack();
  const R = 400 / (2 * Math.PI);
  let ex = 0;
  let ey = 0;
  for (let t = 0; t <= 800; t++) { // 5 voltas a 2,5 m/s
    const a = (t * 2.5) / R;
    ex = ex * 0.95 + rnd() * 1.9; // o erro do GPS varia devagar
    ey = ey * 0.95 + rnd() * 1.9;
    tr.add({ t, lat: LAT + (R * Math.sin(a) + ey) / 111195, lon: LON + (R * Math.cos(a) + ex) / (111195 * Math.cos(LAT * Math.PI / 180)), acc: 6 }, 'correr');
  }
  assert.ok(Math.abs(tr.distance - 2000) / 2000 < 0.03, `mediu ${tr.distance}`);
});

test('parado não soma distância e o ritmo some', () => {
  const tr = createTrack();
  tr.add(at(0, 0), 'correr');
  go(tr, 0, 0, 60, 3);
  const before = tr.distance;
  for (let i = 1; i <= 60; i++) tr.add(at(60 + i, 180 + (i % 3)), 'correr');
  assert.ok(tr.distance - before < 5);
  assert.equal(tr.pace(120), null);
  assert.ok(tr.summary().moving <= 61);
});

test('descarta posição imprecisa, salto e hora repetida', () => {
  const tr = createTrack();
  assert.equal(tr.add(at(0, 0, 80), 'correr'), false);
  assert.equal(tr.add(at(1, 0), 'correr'), true);
  assert.equal(tr.add(at(1, 5), 'correr'), false);
  assert.equal(tr.add(at(2, 500), 'correr'), false);
  assert.equal(tr.add({ ...at(3, 5), lat: NaN }, 'correr'), false);
  assert.equal(tr.distance, 0);
  assert.equal(tr.summary(), null);
});

test('buraco de sinal e pausa abrem trecho novo, sem inventar distância', () => {
  const tr = createTrack();
  tr.add(at(0, 0), 'correr');
  go(tr, 0, 0, 30, 3);
  go(tr, 60, 180, 30, 3); // 30 s sem sinal
  assert.equal(tr.pace(200), null);
  tr.cut();
  go(tr, 200, 900, 10, 3);
  assert.ok(tr.distance < 90 + 87 + 27 + 1, `mediu ${tr.distance}`);
  assert.deepEqual([...new Set(tr.save().points.map((p) => p[3]))], [0, 1, 2]);
});

test('separa por tipo e continua depois de reabrir', () => {
  const tr = createTrack();
  tr.add(at(0, 0), 'correr');
  go(tr, 0, 0, 100, 3);
  go(tr, 100, 300, 100, 1.5, 'caminhar');
  const again = createTrack(JSON.parse(JSON.stringify(tr.save())));
  assert.equal(again.distance, tr.distance);
  go(again, 205, 460, 50, 3);
  const { by } = again.summary();
  assert.ok(Math.abs(by.correr.m - 447) < 8);
  assert.ok(Math.abs(by.caminhar.m - 150) < 8);
  assert.equal(again.save().points.at(-1)[3], 1);
});

test('escreve distância e ritmo', () => {
  assert.equal(fmtKm(5234), '5,23');
  assert.equal(fmtPace(359.6), '6:00');
  assert.equal(fmtPace(null), '–');
  assert.equal(fmtPace(Infinity), '–');
});

test('recusa rota estragada', () => {
  assert.deepEqual(cleanPoints([[0, 1, 2, 0]]), [[0, 1, 2, 0]]);
  for (const bad of [null, [[0, 91, 0, 0]], [['0', 1, 2, 0]], [[0, 1, 2]], [[0, 1, 2, 0.5]]]) assert.equal(cleanPoints(bad), null);
});

test('rota vai e volta da conta sem mudar', () => {
  const points = [[0, -23.550123, -46.630456, 0], [5, -23.550001, -46.6305, 0], [40, 10.5, 179.999999, 1]];
  assert.deepEqual(unpackPoints(packPoints(points)), points);
  for (const bad of ['', 'x', '1,2', '1,2,3,4,5', '0,99000000,0,0', null]) assert.equal(unpackPoints(bad), null);
});

test('rota enorme cabe em um documento da conta', () => {
  const points = Array.from({ length: 120000 }, (_, i) => [i, -23.5 - i / 1e5, -46.6 + i / 1e5, 0]);
  const text = packPoints(points);
  assert.ok(text.length <= 900000);
  assert.ok(unpackPoints(text).length >= 30000);
});
