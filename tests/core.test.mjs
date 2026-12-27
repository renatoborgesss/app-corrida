import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPhases, buildCues, totalOf, phaseAt, fmt } from '../core.js';

const w = { warmup: 60, cooldown: 30, repeats: 2, blocks: [{ type: 'correr', dur: 120 }, { type: 'caminhar', dur: 60 }, { type: 'tiro', dur: 180 }] };

test('monta as etapas na ordem e soma o tempo', () => {
  const p = buildPhases(w);
  assert.deepEqual(p.map((x) => x.type), ['aquecer', 'correr', 'caminhar', 'tiro', 'correr', 'caminhar', 'tiro', 'desaquecer']);
  assert.equal(totalOf(p), 60 + 2 * 360 + 30);
  p.slice(1).forEach((x, i) => assert.equal(x.start, p[i].end));
});

test('sem aquecimento nem desaquecimento', () => {
  assert.equal(buildPhases({ ...w, warmup: 0, cooldown: 0, repeats: 1 }).length, 3);
});

test('avisa cada troca, a contagem 3 s antes e o fim', () => {
  const p = buildPhases(w);
  const c = buildCues(p);
  for (const x of p) {
    assert.deepEqual(c.filter((q) => q.name === x.type && q.t >= x.start && q.t < x.end).map((q) => q.t), [x.start, x.start + 1.6]);
    assert.ok(c.some((q) => q.t === x.start - 3 && q.name === 'contagem'));
  }
  assert.deepEqual(c.at(-1), { t: 810, name: 'fim' });
  c.slice(1).forEach((q, i) => assert.ok(q.t >= c[i].t));
});

test('bloco curto não recebe contagem por cima do aviso', () => {
  const c = buildCues(buildPhases({ warmup: 0, cooldown: 0, repeats: 1, blocks: [{ type: 'tiro', dur: 5 }, { type: 'caminhar', dur: 20 }] }));
  assert.deepEqual(c.map((q) => q.t), [-3, 0, 1.6, 5, 6.6, 22, 25]);
});

test('troca de etapa exatamente no limite', () => {
  const p = buildPhases(w);
  assert.equal(phaseAt(p, 59.99), 0);
  assert.equal(phaseAt(p, 60), 1);
  assert.equal(phaseAt(p, 810), -1);
});

test('formata tempo', () => {
  assert.equal(fmt(65), '1:05');
  assert.equal(fmt(3661), '1:01:01');
});
