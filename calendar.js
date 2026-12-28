// Calendário, sem tela: o que há em cada dia e a conta do mês. Dias são textos AAAA-MM-DD; meses, AAAA-MM.
import { isActive, isMissed, stamp } from './plans.js';

/**
 * Junta planos e corridas por dia: Map de dia para uma lista de { kind, item?, program?, at?, log?, of? }.
 * kind: `todo` falta, `done` feito, `missed` não feito, `extra` fora do plano.
 * Um treino do plano (`item`) fica no dia marcado. Se foi corrido em outro dia, a corrida entra também
 * no dia dela, com o dia marcado em `of` e sem `item`, para não contar duas vezes.
 */
export function byDay(programs, followed, logs, today) {
  const days = new Map();
  const add = (day, entry) => days.set(day, [...(days.get(day) ?? []), entry]);
  const runs = new Map(logs.map((l) => [l.start, l]));
  const planned = new Map(); // hora em que foi feito → dia marcado
  for (const program of programs) {
    if (!program.plan) continue;
    const open = program.id === followed && isActive(program);
    for (const item of program.weeks.flatMap((w) => w.items)) {
      const at = program.done[item.id];
      if (at) {
        planned.set(at, item.day);
        add(item.day, { kind: 'done', item, program, at, log: runs.get(at) });
      } else if (isMissed(program, item, today)) add(item.day, { kind: 'missed', item, program });
      else if (open && !item.skip && item.day >= today) add(item.day, { kind: 'todo', item, program });
    }
  }
  for (const log of logs) {
    const day = stamp(log.start);
    const of = planned.get(log.start);
    if (of !== day) add(day, { kind: of || log.tag === 'plano' ? 'done' : 'extra', log, ...(of && { of }) });
  }
  return days;
}

const ORDER = ['todo', 'missed', 'done'];
/** Símbolo do dia: o treino marcado nele vale mais que as corridas soltas. */
export function kindOf(entries = []) {
  const items = entries.filter((e) => e.item);
  const has = (list) => (kind) => list.some((e) => e.kind === kind);
  return ORDER.find(has(items)) ?? ['done', 'extra'].find(has(entries)) ?? '';
}

/** Treinos do plano no mês. As três partes somam o total; `extra` fica fora dele. */
export function countMonth(days, month) {
  const n = { done: 0, todo: 0, missed: 0, extra: 0 };
  for (const [day, entries] of days) {
    if (!day.startsWith(month)) continue;
    for (const e of entries) if (e.item || e.kind === 'extra') n[e.kind]++;
  }
  return { ...n, total: n.done + n.todo + n.missed };
}

/** Outro mês, a `by` meses de `month`. */
export function addMonths(month, by) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}
/** Primeiro e último mês com algo para ver. Vai pelo menos até o mês seguinte ao de hoje. */
export function monthRange(days, today) {
  const months = [today.slice(0, 7), addMonths(today, 1), ...[...days.keys()].map((d) => d.slice(0, 7))].sort();
  return [months[0], months.at(-1)];
}
