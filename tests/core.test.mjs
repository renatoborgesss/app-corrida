import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPhases, buildCues, totalOf, phaseAt, fmt, addSpan, openEnded, monthSummary, mergeLogs, mergeWorkouts, pinnedFirst, copyName, MODELS, applyRemote } from '../core.js';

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

test('soma só o tempo feito, por tipo', () => {
  const p = buildPhases(w);
  assert.deepEqual(addSpan(p, 0, 810, {}), { aquecer: 60, correr: 240, caminhar: 120, tiro: 360, desaquecer: 30 });
  assert.deepEqual(addSpan(p, 170, 200, {}), { correr: 10, caminhar: 20 });
  assert.deepEqual(addSpan(p, 100, 100, {}), {});
});

const log = (id, y, m, d, h, done) => ({ id, start: +new Date(y, m, d, h), name: 'x', done, completed: true });

test('resume o mês sem misturar com os vizinhos', () => {
  const items = [log('a', 2026, 10, 30, 23, { correr: 60 }), log('b', 2026, 11, 1, 0, { correr: 100, caminhar: 50 }), log('c', 2026, 11, 31, 23, { tiro: 30 }), log('d', 2026, 11, 31, 7, { aquecer: 5 }), log('e', 2027, 0, 1, 0, { correr: 1 })];
  const s = monthSummary(items, 2026, 11);
  assert.deepEqual([s.count, s.total, s.running, s.days], [3, 185, 130, { 1: 1, 31: 2 }]);
  assert.deepEqual(s.items.map((i) => i.id), ['c', 'd', 'b']);
});

test('restaurar cópia não duplica nem aceita lixo', () => {
  const a = log('a', 2026, 11, 1, 8, { correr: 60 });
  const b = log('b', 2026, 11, 2, 8, { correr: 60 });
  assert.deepEqual(mergeLogs([a], [a, b, b, null, { id: 'z' }, { ...a, id: 'q', done: { correr: 'x' } }]).map((i) => i.id), ['a', 'b']);
  assert.throws(() => mergeLogs([], undefined));
});

test('junta aparelho e conta', () => {
  const it = (id, up) => ({ ...log(id, 2026, 11, 1, 8, { correr: 60 }), ...(up && { up }) });
  const bare = (id) => it(id);
  const out = applyRemote([it('novo'), it('ok', 'u'), it('apagado-la', 'u'), it('outra-conta', 'z'), it('importado')], [bare('ok'), bare('de-la'), bare('importado')], 'u');
  assert.deepEqual(out.map((i) => [i.id, i.up]), [['novo', undefined], ['ok', 'u'], ['outra-conta', 'z'], ['importado', 'u'], ['de-la', 'u']]);
});

test('cópia com dado que a conta recusaria não entra', () => {
  const ok = { id: 'a', start: 1000, name: 'x', done: { correr: 90 }, completed: true };
  for (const bad of [{ start: 1.5 }, { start: 9e15 }, { id: 5 }, { done: { constructor: 5 } }, { done: { correr: 1e9 } }, { done: [] }]) {
    assert.equal(mergeLogs([], [{ ...ok, ...bad }]).length, 0, JSON.stringify(bad));
  }
  const gps = { m: 1200, moving: 400, by: { correr: { m: 1200, s: 400 } } };
  assert.deepEqual(mergeLogs([], [{ ...ok, gps }])[0].gps, gps);
  assert.equal('gps' in mergeLogs([], [{ ...ok, gps: { m: -1, moving: 0, by: {} } }])[0], false);
});

test('restaura treinos montados sem trocar os que já existem', () => {
  const t = { id: 'a', name: 'A', warmup: 0, cooldown: 0, repeats: 2, blocks: [{ type: 'correr', dur: 60 }] };
  const r = mergeWorkouts([t], [{ ...t, name: 'outro' }, { ...t, id: 'b', extra: 1 }, { ...t, id: 'c', blocks: [] }, null]);
  assert.deepEqual(r, [t, { ...t, id: 'b' }]);
  assert.equal(mergeWorkouts([t], undefined).length, 1);
});

test('modelos são treinos válidos, com o tempo que o nome promete', () => {
  const ok = mergeWorkouts([], MODELS.map((m, i) => ({ ...m, id: `m${i}` })));
  assert.equal(ok.length, MODELS.length);
  const time = (n) => totalOf(buildPhases(MODELS.find((m) => m.name === n)));
  assert.equal(time('1 hora intervalada'), 3600);
  assert.equal(time('Primeiras corridas'), 1800);
});

test('cópia ganha nome livre e fixados vêm antes', () => {
  assert.equal(copyName('Tiros', ['Tiros']), 'Tiros 2');
  assert.equal(copyName('Tiros 2', ['Tiros', 'Tiros 2']), 'Tiros 3');
  assert.ok(copyName('x'.repeat(40), []).length <= 40);
  assert.deepEqual(pinnedFirst([{ id: 1 }, { id: 2, pin: true }, { id: 3 }]).map((w) => w.id), [2, 1, 3]);
});

test('tempo extra soma no tipo do último bloco', () => {
  const p = buildPhases({ warmup: 0, cooldown: 0, repeats: 1, blocks: [{ type: 'correr', dur: 60 }, { type: 'caminhar', dur: 30 }] });
  assert.deepEqual(addSpan(openEnded(p), 0, 150, {}), { correr: 60, caminhar: 90 });
  assert.equal(p.at(-1).end, 90);
});
