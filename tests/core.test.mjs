import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPhases, buildCues, totalOf, phaseAt, fmt, addSpan, openEnded, monthSummary, mergeLogs, mergeWorkouts, pinnedFirst, copyName, MODELS, applyWorkouts, unsentWorkout, applyRemote, PACE, OPEN, distanceCues, validWorkout, cleanWorkout, usualPace, ranMeters, switchAccount } from '../core.js';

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

const plan = (id, more = {}) => ({ id, name: id, warmup: 0, cooldown: 0, repeats: 1, blocks: [{ type: 'correr', dur: 60 }], ...more });
const inCloud = (id, more = {}) => plan(id, { pos: 1, at: 100, ...more });
const join = (local, remote) => applyWorkouts(local, remote, 'eu', () => 'novo');

test('treinos montados antes da conta vão para ela, sem repetir', () => {
  const out = join([plan('a'), plan('b')], [inCloud('b')]);
  assert.deepEqual(out.map((w) => [w.id, unsentWorkout(w, 'eu')]), [['a', true], ['b', false]]);
});

test('mesmo treino com conteúdo diferente antes da conta: ficam os dois', () => {
  const out = join([plan('a', { repeats: 5 })], [inCloud('a')]);
  assert.deepEqual(out.map((w) => [w.name, w.repeats, unsentWorkout(w, 'eu')]), [['a', 1, false], ['a 2', 5, true]]);
});

test('vale a mudança mais recente de um treino montado', () => {
  const mine = (at) => [plan('a', { repeats: 5, at, up: 'eu', dirty: true })];
  assert.equal(join(mine(200), [inCloud('a')])[0].repeats, 5);
  assert.equal(join(mine(50), [inCloud('a')])[0].repeats, 1);
});

test('treino montado excluído em outro aparelho sai daqui, exceto se mudou aqui', () => {
  assert.deepEqual(join([plan('a', { at: 1, up: 'eu' })], []), []);
  assert.equal(join([plan('a', { at: 1, up: 'eu', dirty: true })], []).length, 1);
});

test('exemplos do app dão lugar aos treinos da conta e só sobem se ela estiver vazia', () => {
  assert.deepEqual(join([plan('x', { sample: true })], [inCloud('a')]).map((w) => w.id), ['a']);
  assert.equal(unsentWorkout(join([plan('x', { sample: true })], [])[0], 'eu'), true);
});

test('treino de outra conta não é enviado, e o inválido da conta é ignorado', () => {
  const out = join([plan('a', { at: 1, up: 'outra', dirty: true })], [inCloud('b', { repeats: 0 })]);
  assert.deepEqual(out.map((w) => [w.id, unsentWorkout(w, 'eu')]), [['a', false]]);
});

const km3 = { id: 'abcdefgh', name: '3 km', warmup: 300, cooldown: 300, repeats: 1, blocks: [{ type: 'correr', m: 3000 }] };

test('treino por distância: aberto, estimado ou com o tempo que levou', () => {
  assert.equal(totalOf(buildPhases(km3)), 600 + 3 * PACE);
  assert.equal(totalOf(buildPhases(km3, { pace: 400 })), 1800);
  assert.equal(buildPhases(km3, { open: true })[1].dur, OPEN);
  const p = buildPhases({ ...km3, took: 1300 }, { open: true });
  assert.equal(p[1].m, 3000);
  assert.equal(p[2].start, 1600);
});

test('ao completar a distância avisa duas vezes e não conta 3 segundos antes', () => {
  const p = buildPhases({ ...km3, took: 1300 });
  const near = (cues) => cues.filter((c) => c.t > 1500 && c.t < 1700).map((c) => c.name);
  assert.deepEqual(near(buildCues(p)), ['distancia', 'distancia']);
  assert.deepEqual(near(buildCues(p, true)), ['contagem', 'desaquecer', 'desaquecer']);
});

test('avisos de distância: cada km, metade e últimos 500 m', () => {
  assert.deepEqual(distanceCues(3000).map((c) => `${c.name}@${c.at}`), ['km1@1000', 'metade@1500', 'km2@2000', 'falta500@2500']);
  assert.deepEqual(distanceCues(500), []);
  assert.equal(distanceCues(42200).filter((c) => c.name.startsWith('km')).length, 42);
});

test('valida e limpa treinos por distância', () => {
  assert.ok(validWorkout(km3));
  assert.deepEqual(cleanWorkout({ ...km3, took: 9, program: 'x' }), km3);
  for (const bad of [{ repeats: 2 }, { blocks: [{ type: 'correr', m: 100 }] }, { blocks: [{ type: 'correr', m: 3000 }, { type: 'correr', dur: 60 }] }]) assert.ok(!validWorkout({ ...km3, ...bad }));
});

test('ritmo de costume: só corrida, dos últimos 30 dias', () => {
  const now = Date.now();
  const log = (ago, m, s) => ({ start: now - ago * 864e5, gps: { m, moving: s, by: { correr: { m, s }, aquecer: { m: 400, s: 300 } } } });
  assert.equal(usualPace([], now), PACE);
  assert.equal(usualPace([log(2, 3000, 1200), log(40, 3000, 3000)], now), 400);
  assert.equal(ranMeters(log(2, 3000, 1200)), 3000);
});

test('treino extra e anotado: etiqueta, distância e total do mês', () => {
  const start = +new Date(2026, 11, 28, 12);
  const raw = [
    { id: 'a', start, name: 'Esteira', done: { correr: 1800 }, completed: true, tag: 'extra', manual: true, m: 5000 },
    { id: 'b', start: start + 1, name: 'Plano', done: { correr: 600 }, completed: true, tag: 'plano' },
    { id: 'c', start: start + 2, name: 'Antigo', done: { correr: 600 }, completed: true },
    { id: 'd', start: start + 3, name: 'Ruim', done: { correr: 600 }, completed: true, tag: 'x', manual: 'sim', m: -4 },
  ];
  const logs = mergeLogs([], raw);
  assert.deepEqual(logs.find((l) => l.id === 'a'), raw[0]);
  const bad = logs.find((l) => l.id === 'd');
  assert.ok(!('tag' in bad) && !('manual' in bad) && !('m' in bad));
  const s = monthSummary(logs, 2026, 11);
  assert.deepEqual([s.count, s.distance, s.tags], [4, 5000, { plano: 1, extra: 1 }]);
  assert.equal(ranMeters(raw[0]), 5000);
  assert.equal(ranMeters({ ...raw[0], done: { caminhar: 1800 } }), 0);
});

test('etiqueta muda entre aparelhos sem passar por cima da que falta subir', () => {
  const log = { id: 'a', start: 1, name: 'x', done: { correr: 600 }, completed: true, up: 'u', tag: 'extra' };
  const remote = [{ ...log, tag: 'plano' }];
  assert.equal(applyRemote([log], remote, 'u')[0].tag, 'plano');
  assert.equal(applyRemote([{ ...log, dirty: true }], remote, 'u')[0].tag, 'extra');
});

test('troca de conta: guarda o que é da outra, sem perder nada, e devolve quando ela volta', () => {
  const a = {
    logs: [{ id: 'l1', up: 'A' }, { id: 'l2', by: 'A' }],
    workouts: [{ id: 'teste', name: 'da A', up: 'A', dirty: true }],
    programs: [{ id: 'p', up: 'A' }],
    prefs: { gps: false, at: 50, program: 'p', by: 'A' },
    pending: { program: 'p', session: 's' },
  };
  const toB = switchAccount(a, {}, 'B');
  assert.deepEqual(toB.here, { logs: [], workouts: [], programs: [], prefs: { gps: true, at: 0 }, pending: null });
  const b = { ...toB.here, logs: [{ id: 'l3', by: 'B' }], workouts: [{ id: 'teste', name: 'da B', up: 'B' }], prefs: { gps: true, at: 90, up: 'B' } };
  const back = switchAccount(b, toB.kept, 'A');
  assert.deepEqual(back.here, a);
  assert.deepEqual(back.kept.B, { logs: b.logs, workouts: b.workouts, prefs: b.prefs });
});

test('troca de conta: o que não tem dona fica com quem entra, e repetir não duplica', () => {
  const here = { logs: [{ id: 'x' }, { id: 'y', up: 'A' }], workouts: [], programs: [], prefs: { gps: false, at: 7 }, pending: null };
  const one = switchAccount(here, {}, 'B');
  assert.deepEqual([one.here.logs, one.here.prefs], [[{ id: 'x' }], here.prefs]);
  assert.deepEqual(switchAccount(here, one.kept, 'B').kept, one.kept);
});
