import test from 'node:test';
import assert from 'node:assert/strict';
import { GOALS, goalOf, ladder, minWeeks, createPlan, inOrder, noRest, addDays, daysBetween, weekday, stamp, sessionOn, nextAfter, score, history, safeItem, late, moveItem, skipItems, comeBack, changeDays, endDay, isActive, isFinished, editItem, resetItem, original, safeMeters, restAdvice, lighter, isMissed, resume, markTime } from '../plans.js';
import { validProgram, cleanProgram, progress } from '../programs.js';
import { metersIn, buildPhases, totalOf } from '../core.js';

let n = 0;
const newId = () => `s${++n}`;
const MON = '2026-12-28'; // uma segunda-feira
const ms = (day) => +new Date(`${day}T12:00:00`);
const make = (o = {}) => createPlan({ goal: '10k', weeks: 8, days: [2, 4, 0], long: 0, today: MON, ...o }, newId);
const flat = (p) => p.weeks.flatMap((w) => w.items);
const km = (p) => p.weeks.map((w) => w.items.map((i) => metersIn(i) / 1000));
const doUntil = (p, day) => { for (const i of flat(p)) if (i.day <= day) p.done[i.id] = ms(i.day); return p; };

/** Nenhum treino passa de 10% do maior dos 30 dias anteriores, menos o dia do objetivo. A semana de volta tem no máximo 75% do maior já feito. */
function checkRise(p, label, before = []) {
  const runs = [...before, { day: addDays(p.plan.start, -1), m: p.plan.base }];
  for (const i of flat(p)) {
    if (i.skip) continue;
    const m = metersIn(i);
    const back = flat(p).some((x) => x.kind === 'volta' && x.day <= i.day && daysBetween(x.day, i.day) <= 30);
    const most = Math.max(...runs.filter((r) => daysBetween(r.day, i.day) <= (back ? 72 : 30)).map((r) => r.m), 0);
    if (i.kind === 'volta') assert.ok(m <= Math.max(2000, 0.75 * 1.1 * Math.max(...runs.map((r) => r.m))), `${label}: volta com ${m}`);
    else if (m && i.kind !== 'final') assert.ok(m <= Math.max(2000, most * 1.1), `${label}: ${m} em ${i.day}, maior antes ${most}`);
    if (m) runs.push({ day: i.day, m });
  }
}

test('10 km em 8 semanas é a tabela do PRD', () => {
  assert.deepEqual(km(make()), [[3, 4, 5], [3, 4, 5.5], [3.5, 4.5, 6], [2, 3, 4], [3.5, 5, 6.5], [4, 5.5, 7], [4.5, 6, 7.5], [3.5, 3, 10]]);
});

test('todas as durações e quantidades de dias: válidas, sem saltos, com o objetivo no fim', () => {
  for (const g of GOALS) for (const [start, s] of g.starts.entries()) for (let weeks = s.min; weeks <= g.max; weeks++) for (const days of [[2, 4, 0], [1, 2, 4, 6]]) {
    const p = createPlan({ goal: g.id, start, weeks, days, long: days.at(-1), today: MON }, newId);
    const label = `${g.id} ${weeks} ${days.length}`;
    assert.ok(validProgram(p), label);
    assert.deepEqual(cleanProgram(p), p, label);
    assert.equal(p.weeks.length, weeks);
    assert.ok(p.weeks.every((w) => w.items.length === days.length));
    assert.equal(metersIn(flat(p).at(-1)), g.goal ?? 0);
    const dates = flat(p).map((i) => i.day);
    assert.deepEqual(dates, [...dates].sort(), label);
    assert.ok(dates.every((d) => days.includes(weekday(d))));
    if (!g.steps) {
      checkRise(p, label);
      for (const w of p.weeks) assert.equal(Math.max(...w.items.map(metersIn)), metersIn(w.items.at(-1)));
    }
  }
});

test('durações mínimas do PRD saem da própria escada', () => {
  assert.equal(minWeeks(goalOf('10k'), 5000), 8);
  assert.ok(minWeeks(goalOf('42k'), 14000) <= 16);
  assert.ok(minWeeks(goalOf('21k'), 10000) <= 12);
  assert.equal(ladder(goalOf('10k'), 8000, 2).length, 2);
});

test('nenhum treino passa de 3h30, menos o dia do objetivo', () => {
  const p = make({ goal: '42k', weeks: 16, pace: 600 });
  for (const i of flat(p)) if (i.kind !== 'final') assert.ok(metersIn(i) * 0.6 <= 12600, i.name);
});

test('o longo fecha a semana e dias seguidos são percebidos', () => {
  assert.deepEqual(inOrder([0, 2, 4], 0), [2, 4, 0]);
  assert.deepEqual(inOrder([0, 2, 4], 2), [4, 0, 2]);
  assert.equal(noRest([2, 4, 0]), false);
  assert.equal(noRest([0, 1, 4]), true);
  const p = make({ long: 2 });
  assert.equal(weekday(p.weeks[0].items.at(-1).day), 2);
  assert.equal(p.weeks[0].items[0].day, '2026-12-31');
});

test('treino do dia, próximo e porcentagem', () => {
  const p = make();
  assert.equal(sessionOn(p, MON), null);
  assert.equal(nextAfter(p, MON).item.day, '2026-12-29');
  assert.equal(metersIn(sessionOn(p, '2026-12-29').item), 3000);
  assert.deepEqual(score(p, '2026-12-29'), { count: 0, due: 0, pct: null });
  p.done[flat(p)[0].id] = ms('2026-12-29');
  assert.equal(sessionOn(p, '2026-12-29'), null);
  assert.deepEqual(score(p, '2027-01-04'), { count: 1, due: 3, pct: 33 });
});

test('perdeu um dia: oferece os dias livres da semana, sem somar treinos', () => {
  const p = doUntil(make(), '2026-12-29');
  const l = late(p, [], '2027-01-01'); // faltou quinta, 31/12
  assert.equal(l.kind, 'move');
  assert.equal(l.item.day, '2026-12-31');
  assert.deepEqual(l.free, ['2027-01-01', '2027-01-02', '2027-01-04']); // domingo já tem treino
  const moved = { ...p, ...moveItem(p, l.item.id, '2027-01-02') };
  assert.equal(late(moved, [], '2027-01-01'), null);
  assert.equal(sessionOn(moved, '2027-01-02').item.id, l.item.id);
  const skipped = { ...p, ...skipItems(p, [l.item.id]) };
  assert.equal(late(skipped, [], '2027-01-01'), null);
  assert.equal(progress(skipped).next.item.day, '2027-01-03');
});

test('faixas de dias parados', () => {
  const p = doUntil(make(), '2027-01-05');
  const at = (idle) => late(p, [], addDays('2027-01-05', idle));
  assert.equal(at(6).kind, 'move');
  assert.deepEqual([at(7).kind, at(7).factor], ['back', 0.7]);
  assert.equal(at(13).factor, 0.7);
  assert.deepEqual([at(14).factor, at(14).again], [0.5, 1]);
  assert.equal(at(28).kind, 'back');
  assert.equal(at(29).kind, 'restart');
  assert.equal(late({ ...p, plan: { ...p.plan, paused: 5 } }, [], '2027-03-01'), null);
  // Correu fora do plano: não está parado.
  assert.notEqual(late(p, [{ start: ms('2027-01-13'), done: {} }], '2027-01-14').kind, 'back');
});

test('volta de 9 dias: semana com 70% e nova data final', () => {
  const p = doUntil(make(), '2027-01-05'); // parou depois do 1º treino da semana 2
  const q = { ...p, ...comeBack(p, late(p, [], '2027-01-14'), [], '2027-01-14', newId) };
  assert.ok(validProgram(q));
  const back = q.weeks.find((w) => w.items[0].kind === 'volta').items;
  assert.ok(back.every((i) => i.kind === 'volta' && i.day >= '2027-01-14'));
  assert.equal(metersIn(back.at(-1)), 3500); // 70% de 5,5 km, em meio quilômetro
  assert.equal(late(q, [], '2027-01-14'), null);
  assert.ok(endDay(q) > endDay(p));
  assert.equal(Object.keys(cleanProgram(q).done).length, 4);
  assert.equal(metersIn(flat(q).at(-1)), 10000);
});

test('volta em qualquer ponto de qualquer plano respeita os 10% e chega ao objetivo', () => {
  for (const g of GOALS) for (const days of [[2, 4, 0], [1, 3, 5, 0]]) {
    const total = days.length * g.starts[0].min;
    for (let stop = 0; stop < total; stop++) for (const idle of [7, 13, 14, 28]) {
      const p = createPlan({ goal: g.id, weeks: g.starts[0].min, days, long: 0, today: MON }, newId);
      flat(p).slice(0, stop).forEach((i) => { p.done[i.id] = ms(i.day); });
      const last = stop ? flat(p)[stop - 1].day : addDays(p.plan.start, -1);
      const today = addDays(last, idle);
      const l = late(p, [], today);
      const label = `${g.id} parou em ${stop}/${total} por ${idle} dias`;
      if (!l) continue;
      assert.equal(l.kind, 'back', label);
      const q = { ...p, ...comeBack(p, l, [], today, newId) };
      assert.ok(validProgram(q), label);
      assert.equal(late(q, [], today), null, label);
      assert.ok(flat(p).filter((i) => p.done[i.id]).every((i) => flat(q).some((x) => x.id === i.id)), label);
      const ahead = flat(q).filter((i) => !i.skip).map((i) => i.day);
      assert.deepEqual(ahead, [...ahead].sort(), label);
      if (g.goal) assert.equal(metersIn(flat(q).at(-1)), g.goal, label);
      if (!g.steps) {
        checkRise(q, label);
        const top = Math.max(...flat(q).filter((i) => !i.skip && i.kind !== 'final').map(metersIn));
        assert.ok(top >= Math.min(g.enough, 28000), `${label}: maior ${top}`);
      }
    }
  }
});

test('treino do dia encurta quando a pessoa não vem fazendo os longos', () => {
  const p = make();
  const long = p.weeks[6].items.at(-1); // 7,5 km
  const logs = [{ start: ms(addDays(long.day, -5)), gps: { m: 4400, by: { correr: { m: 4000, s: 1800 }, aquecer: { m: 400, s: 300 } } } }];
  const s = safeItem(p, long, logs, long.day);
  assert.equal(metersIn(s), 4000); // 4 km mais 10%, em meio quilômetro
  assert.equal(s.id, long.id);
  const goal = flat(p).at(-1);
  assert.equal(safeItem(p, goal, logs, goal.day), goal);
});

test('o histórico não conta o mesmo treino duas vezes', () => {
  const p = make();
  const [first] = flat(p);
  p.done[first.id] = ms(first.day);
  assert.equal(history(p, []).length, 2);
  const run = history(p, [{ start: ms(first.day), gps: { m: 2500, by: { correr: { m: 2500, s: 900 } } } }]);
  assert.deepEqual(run.map((r) => r.m), [2500, 5000]);
});

test('mudar os dias mantém a semana em andamento e as distâncias', () => {
  const p = doUntil(make(), '2027-01-05');
  const q = { ...p, ...changeDays(p, [1, 3, 6], 6, '2027-01-06', newId) };
  assert.ok(validProgram(q));
  assert.deepEqual(q.weeks.slice(0, 2), p.weeks.slice(0, 2));
  assert.deepEqual(km(q), km(p));
  assert.ok(q.weeks.slice(2).every((w) => w.items.every((i) => [1, 3, 6].includes(weekday(i.day)) && i.day > '2027-01-10')));
  const four = { ...p, ...changeDays(p, [1, 3, 5, 0], 0, '2027-01-06', newId) };
  assert.deepEqual(four.weeks.slice(2).map((w) => metersIn(w.items.at(-1))), p.weeks.slice(2).map((w) => metersIn(w.items.at(-1))));
  const five = make({ goal: '5k', weeks: 10 });
  const r = { ...five, ...changeDays(five, [1, 3, 5, 0], 0, MON, newId) };
  assert.ok(validProgram(r));
  assert.equal(r.weeks.at(-1).items.filter((i) => metersIn(i)).length, 1);
});

test('concluído, pausado e encerrado', () => {
  const p = make();
  assert.ok(isActive(p));
  assert.equal(isActive({ ...p, plan: { ...p.plan, paused: 1 } }), false);
  doUntil(p, endDay(p));
  assert.ok(isFinished(p));
  assert.equal(isActive(p), false);
});

test('plano com campos errados é recusado', () => {
  const p = make();
  for (const bad of [{ goal: '100k' }, { days: [1, 2] }, { days: [1, 1, 2] }, { long: 5 }, { start: 'ontem' }, { base: 1.5 }]) assert.equal(validProgram({ ...p, plan: { ...p.plan, ...bad } }), false, JSON.stringify(bad));
  const q = structuredClone(p);
  delete q.weeks[0].items[0].day;
  assert.equal(validProgram(q), false);
});

test('datas atravessam o ano e o horário de verão', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(daysBetween('2027-02-27', '2027-03-01'), 2);
  assert.equal(stamp(new Date(2027, 0, 5, 23, 59)), '2027-01-05');
});

test('5 km por tempo cresce e cabe em 1 hora', () => {
  const p = make({ goal: '5k', weeks: 10 });
  const longest = p.weeks.map((w) => w.items[0].blocks[0].dur);
  longest.slice(1).forEach((v, i) => assert.ok(v >= longest[i]));
  for (const i of flat(p)) assert.ok(totalOf(buildPhases(i)) <= 3600);
});

test('muitas paradas não passam do limite de semanas nem invalidam o plano', () => {
  let p = createPlan({ goal: '42k', weeks: 24, days: [2, 4, 0], long: 0, today: '2027-01-04' }, newId);
  for (let i = 0; i < 40; i++) {
    const { item } = p.weeks.flatMap((w) => w.items).filter((x) => !p.done[x.id] && !x.skip).map((x) => ({ item: x }))[0];
    p = { ...p, done: { ...p.done, [item.id]: +new Date(`${item.day}T12:00`) } };
    const today = addDays(item.day, 16);
    const l = late(p, [], today);
    const next = l?.kind === 'back' && comeBack(p, l, [], today, newId);
    if (next === null) return; // longe demais: o app pede para refazer
    if (next) p = { ...p, ...next };
    assert.ok(validProgram(p), `parada ${i}: ${p.weeks.length} semanas`);
  }
});

const run5 = (i) => ({ ...i, blocks: i.blocks.map((b, k) => (k ? b : { ...b, dur: 300 })) });
const save = (p, id, w) => ({ ...p, ...editItem(p, id, w) });

test('editar vale só para aquele dia, ajusta o nome e guarda o original', () => {
  const p = make({ goal: '5k', start: 1, weeks: 10 });
  const [a, b] = flat(p);
  const q = save(p, a.id, run5(a));
  assert.equal(flat(q)[0].name, 'Correr 5 min, 8 vezes');
  assert.equal(flat(q)[0].day, a.day);
  assert.deepEqual(flat(q).slice(1), flat(p).slice(1));
  assert.ok(validProgram(q));
  const kept = flat(cleanProgram(JSON.parse(JSON.stringify(q))))[0];
  assert.equal(kept.orig.blocks[0].dur, 60);
  assert.equal(kept.blocks[0].dur, 300);
  assert.equal(flat(save(q, b.id, { ...b, name: 'Meu' }))[1].name, 'Meu');
  assert.deepEqual(flat({ ...q, ...resetItem(q, a.id) }), flat(p));
  assert.deepEqual(flat(save(q, a.id, { ...flat(q)[0], blocks: a.blocks })), flat(p), 'editar de volta também desfaz');
  assert.deepEqual(flat(save(p, a.id, a)), flat(p), 'salvar sem mudar não marca');
});

test('editar um treino em km não é encurtado e muda o nome', () => {
  const p = make();
  const long = flat(p)[2];
  const q = save(p, long.id, { ...long, blocks: [{ type: 'correr', m: 9000 }] });
  const item = flat(q)[2];
  assert.equal(item.name, '9 km, longo');
  assert.equal(metersIn(safeItem(q, item, [], long.day)), 9000);
  assert.equal(safeMeters(q, [], long.day), 5500);
});

test('mudar dias leva as edições e não espalha para a semana', () => {
  for (const goal of ['5k', '10k', '42k']) {
    const p = make({ goal, start: goal === '5k' ? 1 : 0, weeks: 16 });
    const edited = [flat(p)[4], flat(p)[5]]; // semana 2: o do meio e o longo
    const change = (i) => ({ ...i, warmup: 600 });
    const q = edited.reduce((x, i) => save(x, i.id, change(i)), p);
    for (const days of [[1, 3, 6], [1, 3, 5, 6]]) {
      const r = { ...q, ...changeDays(q, days, 6, MON, newId) };
      const plain = { ...p, ...changeDays(p, days, 6, MON, newId) };
      assert.deepEqual(flat(r).map((i, k) => (i.orig ? k : -1)).filter((k) => k >= 0), days.length === 3 ? [4, 5] : [5, 7], `${goal} ${days}`);
      assert.deepEqual(flat(r).map((i) => shapeOf(original(i))), flat(plain).map(shapeOf));
      assert.ok(validProgram(r));
    }
  }
});
const shapeOf = ({ blocks, repeats, warmup, day }) => ({ blocks, repeats, warmup, day });

test('voltar de uma parada mantém as edições futuras e não usa a edição como base', () => {
  for (const [goal, start] of [['5k', 1], ['10k', 0], ['42k', 0]]) {
    for (const idle of [9, 20]) {
      const p = doUntil(make({ goal, start, weeks: 16 }), addDays(MON, 8));
      const target = flat(p)[20];
      const q = save(p, target.id, { ...target, warmup: 777 });
      const today = addDays(flat(p).filter((i) => p.done[i.id]).at(-1).day, idle);
      const r = { ...q, ...comeBack(q, late(q, [], today), [], today, newId) };
      const plain = { ...p, ...comeBack(p, late(p, [], today), [], today, newId) };
      assert.equal(flat(r).filter((i) => i.warmup === 777).length, 1, `${goal} ${idle}`);
      assert.deepEqual(flat(r).map((i) => shapeOf(original(i))), flat(plain).map(shapeOf));
    }
  }
});

test('extra longo na véspera sugere descanso; curto, do plano ou longe do treino, não', () => {
  const p = make();
  const item = p.weeks[0].items[0]; // terça, 29/12
  const extra = (o = {}) => ({ id: 'x', start: ms(MON), tag: 'extra', done: { correr: 3600 }, ...o });
  const r = restAdvice(p, [extra()], MON);
  assert.deepEqual([r.item.id, r.free], [item.id, '2026-12-30']);
  assert.equal(restAdvice(p, [extra()], item.day).item.id, item.id);
  assert.equal(restAdvice(p, [extra({ done: { correr: 1200 } })], MON), null);
  assert.equal(restAdvice(p, [extra({ tag: 'plano' })], MON), null);
  assert.equal(restAdvice(p, [extra({ start: ms('2026-12-27') })], MON), null);
  assert.equal(restAdvice({ ...p, ...skipItems(p, [item.id]) }, [extra()], MON), null);
  assert.equal(metersIn(lighter(item)), 1500);
  assert.ok(validProgram({ ...p, ...editItem(p, item.id, lighter(item)) }));
  const timed = { ...item, repeats: 1, blocks: [{ type: 'correr', dur: 300 }, { type: 'caminhar', dur: 60 }] };
  assert.deepEqual(lighter(timed).blocks.map((b) => b.dur), [180, 60]);
});

test('não feito: só depois do dia, e marcar, remarcar ou pausar desfaz', () => {
  const p = make();
  const [a, b] = p.weeks[0].items; // 29 e 31/12
  assert.deepEqual(['2026-12-29', '2026-12-30', '2027-02-01'].map((d) => isMissed(p, a, d)), [false, true, true]);
  assert.ok(isMissed({ ...p, ...skipItems(p, [a.id]) }, { ...a, skip: true }, '2026-12-30'));
  assert.deepEqual(score(p, '2026-12-30'), { count: 0, due: 1, pct: 0 });
  const at = markTime(a, ms('2027-01-05'));
  assert.equal(stamp(at), a.day);
  const done = { ...p, done: { [a.id]: at } };
  assert.ok(!isMissed(done, a, '2026-12-30'));
  assert.equal(late(done, [], '2026-12-30'), null);
  assert.equal(score(done, '2026-12-30').pct, 100);
  assert.equal(markTime(a, ms(a.day)), ms(a.day));
  const moved = { ...p, ...moveItem(p, a.id, '2026-12-30') };
  assert.ok(!isMissed(moved, moved.weeks[0].items.find((i) => i.id === a.id), '2026-12-30'));
  const paused = { ...p, plan: { ...p.plan, paused: ms('2026-12-30') } };
  assert.deepEqual([a, b].map((i) => isMissed(paused, i, '2027-01-01')), [true, false]);
  const back = { ...paused, ...resume(paused, '2027-01-01') };
  assert.ok(!back.plan.paused && validProgram(back));
  assert.deepEqual(cleanProgram(back), back);
  assert.deepEqual(back.weeks[0].items.map((i) => isMissed(back, i, '2027-01-08')), [true, false, true]);
});
