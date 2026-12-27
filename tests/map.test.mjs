import test from 'node:test';
import assert from 'node:assert/strict';
import { layout, gpx } from '../map.js';

const points = [[0, -23.55, -46.63, 0], [60, -23.552, -46.632, 0], [90, -23.553, -46.633, 1], [150, -23.555, -46.631, 1]];

test('a rota cabe na área, com os trechos separados e o norte para cima', () => {
  const { segments, tiles, side } = layout(points, 320, 240);
  assert.deepEqual(segments.map((s) => s.length), [2, 2]);
  for (const [x, y] of segments.flat()) assert.ok(x >= 27 && x <= 293 && y >= 27 && y <= 213);
  assert.ok(segments[0][0][1] < segments[1][1][1]);
  assert.ok(tiles.length <= 12);
  assert.ok(Math.min(...tiles.map((t) => t.x)) <= 0 && Math.max(...tiles.map((t) => t.x + side)) >= 320);
  assert.ok(Math.min(...tiles.map((t) => t.y)) <= 0 && Math.max(...tiles.map((t) => t.y + side)) >= 240);
});

test('o quadro do mapa é o do lugar certo', () => {
  // Quadro calculado pela fórmula da documentação do OpenStreetMap.
  const { tiles, segments, side } = layout([[0, -23.55, -46.63, 0]], 100, 100);
  const [x, y] = segments[0][0];
  const hit = tiles.find((t) => x >= t.x && x < t.x + side && y >= t.y && y < t.y + side);
  const n = 2 ** 17;
  const rad = -23.55 * Math.PI / 180;
  assert.equal(hit.url, `https://tile.openstreetmap.org/17/${Math.floor((-46.63 + 180) / 360 * n)}/${Math.floor((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2 * n)}.png`);
});

test('GPX com trechos, hora em UTC e nome seguro', () => {
  const text = gpx('Tiro <1> & "2"', Date.UTC(2026, 11, 27, 20) / 1000, points);
  assert.equal(text.match(/<trkseg>/g).length, 2);
  assert.match(text, /<trkpt lat="-23.552" lon="-46.632"><time>2026-12-27T20:01:00Z<\/time>/);
  assert.match(text, /<name>Tiro &#60;1&#62; &#38; &#34;2&#34;<\/name>/);
});
