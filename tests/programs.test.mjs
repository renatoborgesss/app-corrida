import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPhases, totalOf, applyWorkouts, unsentWorkout } from '../core.js';
import { PROGRAMS, fromModel, validProgram, cleanProgram, progress } from '../programs.js';

let n = 0;
const newId = () => `i${++n}`;

test('modelos de programa são válidos e evoluem a cada semana, em tempo de corrida ou em trecho sem parar', () => {
  for (const m of PROGRAMS) {
    const p = fromModel(m, newId);
    assert.ok(validProgram(p), m.name);
    assert.ok(m.name.length <= 40);
    const runs = p.weeks.map((w) => w.items.flatMap((s) => buildPhases(s)).filter((b) => b.type === 'correr' || b.type === 'tiro').map((b) => b.dur));
    const total = runs.map((r) => r.reduce((x, y) => x + y, 0));
    const longest = runs.map((r) => Math.max(...r));
    total.slice(1).forEach((v, i) => assert.ok(v >= total[i] || longest[i + 1] > longest[i], `${m.name}, semana ${i + 2}`));
    for (const s of p.weeks.flatMap((w) => w.items)) assert.ok(totalOf(buildPhases(s)) <= 3600, s.name);
  }
});

test('o próximo treino é o primeiro não feito', () => {
  const p = fromModel(PROGRAMS[1], newId);
  const [a, b] = p.weeks[0].items;
  assert.equal(progress(p).next.item, a);
  p.done[a.id] = 5;
  const s = progress(p);
  assert.deepEqual([s.count, s.total, s.next.item, s.next.week, s.next.place], [1, 18, b, 1, 2]);
  p.weeks.flatMap((w) => w.items).forEach((x) => { p.done[x.id] = 5; });
  assert.equal(progress(p).next, null);
});

test('limpar tira marcas de treinos removidos e campos estranhos', () => {
  const p = { ...fromModel(PROGRAMS[0], newId), lixo: 1 };
  p.done = { [p.weeks[0].items[0].id]: 5, sumiu: 5 };
  const c = cleanProgram(p);
  assert.deepEqual(Object.keys(c.done), [p.weeks[0].items[0].id]);
  assert.equal(c.lixo, undefined);
});

test('programas seguem as mesmas regras de envio dos treinos', () => {
  const kind = { valid: validProgram, clean: cleanProgram };
  const p = fromModel(PROGRAMS[0], newId);
  const [mine] = applyWorkouts([{ ...p, at: 9, up: 'eu', dirty: true }], [{ ...p, name: 'Outro', pos: 1, at: 5 }], 'eu', newId, kind);
  assert.equal(mine.name, p.name);
  assert.equal(unsentWorkout(mine, 'eu'), true);
  assert.equal(applyWorkouts([], [{ ...p, pos: 1, at: 5, weeks: [] }], 'eu', newId, kind).length, 0);
});
