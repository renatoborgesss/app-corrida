import test from 'node:test';
import assert from 'node:assert/strict';
import { byDay, kindOf, countMonth, monthRange, addMonths } from '../calendar.js';
import { createPlan, moveItem, skipItems, resume } from '../plans.js';

let n = 0;
const at = (day, h = 12) => +new Date(`${day}T${String(h).padStart(2, '0')}:00:00`);
// 5 km em 8 semanas, terça, quinta e domingo, a partir de 29/12/2026. Janeiro de 2027 tem 13 treinos.
const make = () => ({ ...createPlan({ goal: '5k', start: 0, weeks: 8, days: [2, 4, 0], long: 0, today: '2026-12-28' }, () => `s${++n}`), id: 'p1' });
const on = (p, day) => p.weeks.flatMap((w) => w.items).find((i) => i.day === day);
const run = (day, o = {}) => ({ id: `r${++n}`, start: at(day, 7), name: 'Corrida', done: { correr: 1200 }, ...o });
const did = (p, days) => ({ ...p, done: { ...p.done, ...Object.fromEntries(days.map((d) => [on(p, d).id, at(d)])) } });
const WED = '2027-01-14';
const JAN = '2027-01';
const parts = ({ total, done, todo, missed, extra }) => [total, done, todo, missed, extra];

test('janeiro do PRD: 13 treinos, 4 feitos, 8 faltam, 1 não feito, 1 extra fora da conta', () => {
  const p = did(make(), ['2026-12-29', '2026-12-31', '2027-01-03', '2027-01-05', '2027-01-10', '2027-01-12']);
  const days = byDay([p], 'p1', [run('2027-01-08', { tag: 'extra' })], WED);
  assert.deepEqual(parts(countMonth(days, JAN)), [13, 4, 8, 1, 1]);
  assert.deepEqual(['2027-01-03', '2027-01-07', '2027-01-08', WED, '2027-01-15'].map((d) => kindOf(days.get(d))), ['done', 'missed', 'extra', 'todo', '']);
  assert.deepEqual(parts(countMonth(days, '2026-12')), [2, 2, 0, 0, 0]);
  assert.deepEqual(monthRange(days, WED), ['2026-12', '2027-02']);
});

test('corrida do plano no próprio dia aparece uma vez, ligada ao Registro', () => {
  const r = run('2027-01-05', { tag: 'plano' });
  const p = make();
  p.done = { [on(p, '2027-01-05').id]: r.start };
  const list = byDay([p], 'p1', [r], WED).get('2027-01-05');
  assert.equal(list.length, 1);
  assert.equal(list[0].log, r);
});

test('treino feito em outro dia conta só no dia marcado, e a corrida aparece no dia dela', () => {
  const r = run('2027-01-09', { tag: 'plano' });
  const p = make();
  p.done = { [on(p, '2027-01-07').id]: r.start };
  const days = byDay([p], 'p1', [r], WED);
  assert.equal(kindOf(days.get('2027-01-07')), 'done');
  assert.equal(kindOf(days.get('2027-01-09')), 'done');
  assert.equal(days.get('2027-01-09')[0].of, '2027-01-07');
  assert.equal(countMonth(days, JAN).done, 1);
  assert.equal(countMonth(days, JAN).total, 13);
});

test('feito em outro mês conta no mês em que estava marcado', () => {
  const r = run('2027-01-01', { tag: 'plano' });
  const p = make();
  p.done = { [on(p, '2026-12-31').id]: r.start };
  const days = byDay([p], 'p1', [r], WED);
  assert.equal(countMonth(days, '2026-12').done, 1);
  assert.equal(countMonth(days, JAN).done, 0);
});

test('plano e extra no mesmo dia: vale o símbolo do plano e os dois aparecem', () => {
  const days = byDay([make()], 'p1', [run('2027-01-07', { tag: 'extra' })], WED);
  assert.equal(kindOf(days.get('2027-01-07')), 'missed');
  assert.equal(days.get('2027-01-07').length, 2);
});

test('treino passado para outro dia sai do antigo; deixado de lado vira não feito', () => {
  let p = make();
  p = { ...p, ...moveItem(p, on(p, '2027-01-12').id, '2027-01-15') };
  p = { ...p, ...skipItems(p, [on(p, '2027-01-10').id]) };
  const days = byDay([p], 'p1', [], WED);
  assert.equal(days.has('2027-01-12'), false);
  assert.equal(kindOf(days.get('2027-01-15')), 'todo');
  assert.equal(kindOf(days.get('2027-01-10')), 'missed');
});

test('pausa: os próximos somem e os dias parados não viram não feitos, nem depois de retomar', () => {
  const p = did(make(), ['2026-12-29', '2026-12-31', '2027-01-03']);
  p.plan = { ...p.plan, paused: at('2027-01-06') };
  assert.deepEqual(parts(countMonth(byDay([p], 'p1', [], WED), JAN)), [2, 1, 0, 1, 0]); // dia 5 ficou para trás antes da pausa
  const back = { ...p, ...resume(p, WED) };
  assert.deepEqual(parts(countMonth(byDay([back], 'p1', [], WED), JAN)), [10, 1, 8, 1, 0]);
});

test('plano encerrado ou trocado: fica o que passou, sem treinos futuros', () => {
  const old = did(make(), ['2027-01-03']);
  old.plan = { ...old.plan, ended: at('2027-01-08') };
  const days = byDay([old], '', [], WED);
  assert.deepEqual(parts(countMonth(days, JAN)), [3, 1, 0, 2, 0]);
  assert.equal(countMonth(days, '2027-02').total, 0);
});

test('sem plano: corridas antigas, sem etiqueta, ficam fora da conta', () => {
  const days = byDay([], '', [run('2026-11-02'), run('2027-01-04')], WED);
  assert.deepEqual(parts(countMonth(days, JAN)), [0, 0, 0, 0, 1]);
  assert.deepEqual(monthRange(days, WED), ['2026-11', '2027-02']);
});

test('meses viram o ano', () => {
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2027-01', -1), '2026-12');
  assert.deepEqual(monthRange(new Map(), '2026-12-31'), ['2026-12', '2027-01']);
});
