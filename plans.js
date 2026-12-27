// Planos por objetivo, sem tela: escolhem as distâncias, marcam os dias e refazem o plano depois de uma parada.
// Um plano é um programa (programs.js) com o mapa `plan` e, em cada treino, `day`, `kind`, `skip` se foi deixado de lado
// e `orig`, o treino que o plano previa, se a pessoa editou.
import { PACE, fmt, kmText, metersIn, ranMeters } from './core.js';
import { PLAN_WEEKS, PROGRAMS, content } from './programs.js';

const LONGEST_SEC = 12600; // 3h30: nenhum treino passa disso, menos o dia do objetivo
const half = (m) => Math.floor(m / 500 + 1e-6) * 500; // para baixo, em passos de 0,5 km
const steps = (list) => list.map(([n, run, walk]) => ({ repeats: n, blocks: [{ type: 'correr', dur: run * 60 }, { type: 'caminhar', dur: walk * 60 }] }));

/**
 * Objetivos, do mais leve ao mais longo.
 * Por distância: `first` (treino longo da 1ª semana), `peak` (o maior antes do dia), `enough` (o mínimo aceito), `taper` (semanas finais) e `goal`.
 * Por tempo: `steps`, uma semana por item. `starts` são os pontos de partida; `from` pula semanas.
 */
export const GOALS = [
  {
    id: 'comecar', name: 'Começar a se mexer', about: 'Caminhada com trotes curtos', max: 6,
    starts: [{ text: 'Consigo caminhar 20 minutos', min: 4 }],
    steps: steps([[6, 0.5, 2], [8, 0.5, 2], [7, 0.75, 2], [8, 1, 2]]),
  },
  {
    id: '5k', name: '5 km', about: 'Do primeiro trote até completar 5 km', max: 16, goal: 5000,
    starts: [{ text: 'Já corro 5 minutos sem parar', min: 6, from: 4 }, { text: 'Consigo caminhar 30 minutos', min: 10 }],
    steps: PROGRAMS[0].weeks.map(([s]) => ({ repeats: s.repeats, blocks: s.blocks })),
  },
  { id: '10k', name: '10 km', about: 'Para quem já completa 5 km', max: 16, starts: [{ text: 'Já completo 5 km, mesmo com caminhada', min: 8 }], first: 5000, peak: 8000, enough: 7500, taper: 1, goal: 10000 },
  { id: '21k', name: 'Meia maratona', about: 'Para quem já completa 10 km', max: 16, starts: [{ text: 'Já completo 10 km', min: 12 }], first: 10000, peak: 16000, enough: 16000, taper: 1, goal: 21100 },
  { id: '42k', name: 'Maratona', about: 'Para quem já completa 21 km', max: 24, starts: [{ text: 'Já completo 21 km', min: 16 }], first: 14000, peak: 29000, enough: 29000, taper: 3, goal: 42200 },
];
export const goalOf = (id) => GOALS.find((g) => g.id === id);
const step1 = (id, by) => GOALS[GOALS.findIndex((g) => g.id === id) + by] ?? null;
export const goalBefore = (id) => step1(id, -1);
export const goalAfter = (id) => step1(id, 1);

/* ---------- Dias ----------  Datas são textos AAAA-MM-DD no fuso do aparelho. */
export const stamp = (at) => { const d = new Date(at); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
const utc = (day) => Date.parse(`${day}T00:00:00Z`);
export const addDays = (day, n) => new Date(utc(day) + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
export const weekday = (day) => new Date(utc(day)).getUTCDay();

/** Dias da semana em ordem de treino: o longo fecha a semana. */
export const inOrder = (days, long) => [...days].sort((a, b) => ((a - long + 6) % 7) - ((b - long + 6) % 7));
/** Os dias têm dois seguidos? O domingo encosta na segunda. */
export const noRest = (days) => days.some((d) => days.includes((d + 1) % 7));
/** Primeiro dia da próxima semana de treino, a partir de `day`. */
const nextWeek = (day, days, long) => addDays(day, (inOrder(days, long)[0] - weekday(day) + 7) % 7);

/* ---------- Distâncias ---------- */
/** Treino longo de cada uma das `n` semanas, começando em `first` metros. A última é o dia do objetivo. */
export function ladder(goal, first, n) {
  const last = n - goal.taper;
  const need = [Math.min(first, goal.peak)];
  while (need.at(-1) < goal.peak) {
    const up = Math.min(goal.peak, half(need.at(-1) * 1.1));
    need.push(up > need.at(-1) ? up : need.at(-1) + 500); // abaixo de 5 km, 10% é menos que meio quilômetro
  }
  const work = Array.from({ length: Math.max(0, last) }, (_, i) => i + 1).filter((w) => w % 4 || w === last);
  const at = (i) => need[work.length > need.length ? Math.floor((i * need.length) / work.length) : i];
  const top = at(work.length - 1) ?? need[0];
  let k = 0;
  return Array.from({ length: n }, (_, i) => {
    const w = i + 1;
    if (w === n) return { m: goal.goal, kind: 'final', top };
    if (w > last) return { m: half(top * (w === last + 1 ? 0.65 : 0.4)), kind: 'longo' };
    return work.includes(w) ? { m: at(k++), kind: 'longo' } : { m: half(at(k - 1) * 0.7), kind: 'longo' };
  });
}

/** Menor número de semanas para sair de `first` metros e chegar ao objetivo sem saltos. */
export function minWeeks(goal, first) {
  let n = goal.taper + 1;
  while (Math.max(...ladder(goal, first, n).slice(0, -1).map((w) => w.m)) < Math.min(goal.enough, goal.peak)) n++;
  return n;
}

const secText = (s) => (s < 60 ? `${s} s` : s % 30 ? fmt(s) : `${(s / 60).toLocaleString('pt-BR')} min`);
const NAMES = {
  leve: (km) => `${km}, leve`, medio: (km) => `${km}, médio`, longo: (km) => `${km}, longo`,
  volta: (km) => `${km}, volta leve`, final: (km) => `Dia do objetivo: ${km}`,
};
const byMeters = (m, kind) => ({ name: NAMES[kind](kmText(m)), warmup: 300, blocks: [{ type: 'correr', m }], repeats: 1, cooldown: 300, kind });
function timeName({ repeats, blocks: [run] }, kind) {
  const name = repeats > 1 ? `Correr ${secText(run.dur)}, ${repeats} vezes` : `Correr ${secText(run.dur)}`;
  return kind === 'volta' ? `${name}, volta leve` : name;
}
function byTime({ repeats, blocks }, kind) {
  return { name: timeName({ repeats, blocks }, kind), warmup: 300, blocks: structuredClone(blocks), repeats, cooldown: 300, kind };
}

/**
 * Treinos de uma semana com `count` dias.
 * Por distância: { m, kind, top }. Por tempo: { step, kind, goal? }, e `goal` são os metros do último dia do plano.
 */
function sessions(week, count, pace) {
  if (week.step) {
    const list = Array.from({ length: count }, () => byTime(week.step, week.kind ?? 'leve'));
    if (week.goal) list[count - 1] = byMeters(week.goal, 'final');
    return list;
  }
  const { m, kind, top } = week;
  const fit = (x) => Math.max(2000, Math.min(half(x), half((LONGEST_SEC / pace) * 1000)));
  if (kind === 'final') {
    return [byMeters(fit(Math.min(4000, top * 0.5)), 'leve'), byMeters(fit(Math.min(3000, top * 0.4)), 'leve'), ...(count > 3 ? [byMeters(2000, 'leve')] : []), byMeters(m, 'final')];
  }
  const name = (k) => (kind === 'volta' ? 'volta' : k);
  const easy = byMeters(fit(Math.min(8000, m * 0.6)), name('leve'));
  return [easy, byMeters(fit(Math.min(13000, m * 0.8)), name('medio')), ...(count > 3 ? [structuredClone(easy)] : []), byMeters(fit(m), name('longo'))];
}

/** Põe data e código em cada treino. A primeira semana começa em `from` ou logo depois. */
function onDays(weeks, { days, long }, from, pace, newId) {
  const start = nextWeek(from, days, long);
  const order = inOrder(days, long);
  return weeks.map((w, i) => ({
    items: sessions(w, days.length, pace).map((s, k) => ({ id: newId(), ...s, day: addDays(start, i * 7 + ((order[k] - order[0] + 7) % 7)) })),
  }));
}

/** Semanas de um plano novo, ainda sem data. */
function outline(goal, start, weeks, first) {
  if (!goal.steps) return ladder(goal, first, weeks);
  const list = goal.steps.slice(start.from ?? 0);
  return Array.from({ length: weeks }, (_, i) => ({
    step: list[Math.floor((i * list.length) / weeks)], ...(goal.goal && i === weeks - 1 && { goal: goal.goal }),
  }));
}

/** Plano novo. `first`: metros que a pessoa já corre, só ao recomeçar. */
export function createPlan({ goal: id, start = 0, weeks, days, long, today, first, pace = PACE }, newId) {
  const goal = goalOf(id);
  const base = goal.steps ? 0 : first ?? goal.first;
  const list = onDays(outline(goal, goal.starts[start], weeks, base), { days, long }, today, pace, newId);
  return { id: newId(), name: `Plano ${goal.name}`, done: {}, weeks: list, plan: { goal: id, days: [...days].sort(), long, start: list[0].items[0].day, base } };
}

/* ---------- Andamento ---------- */
const flat = (p) => p.weeks.flatMap((w, week) => w.items.map((item) => ({ item, week })));
const isOpen = (p) => ({ item }) => !p.done[item.id] && !item.skip;
export const isFinished = (p) => !flat(p).some(isOpen(p));
/** Em uso: nem pausado, nem encerrado, nem concluído. */
export const isActive = (p) => !p.plan.ended && !p.plan.paused && !isFinished(p);
export const endDay = (p) => flat(p).at(-1).item.day;
/** Treino marcado para um dia e ainda não feito. */
export const sessionOn = (p, day) => flat(p).find((s) => s.item.day === day && isOpen(p)(s)) ?? null;
/** Próximo treino depois de `day`. */
export const nextAfter = (p, day) => flat(p).filter((s) => s.item.day > day && isOpen(p)(s)).sort((a, b) => (a.item.day < b.item.day ? -1 : 1))[0] ?? null;
/** Dia em que o plano estava pausado ou encerrado: não conta como treino perdido. */
const isAway = ({ plan }, { day, away }) => !!away || [plan.paused, plan.ended].some((at) => at && day >= stamp(at));
/** O dia passou e o treino não foi feito. Marcar como feito ou mudar o dia desfaz. */
export const isMissed = (p, item, today) => !!p.plan && !p.done[item.id] && item.day < today && !isAway(p, item);
/** Retoma o plano. Os treinos dos dias parados ficam marcados com `away`. */
export function resume(p, today) {
  const { paused, ...plan } = p.plan;
  const from = stamp(paused);
  return { plan, ...mapItems(p, (i) => (i.day >= from && i.day < today && !p.done[i.id] ? { ...i, away: true } : i)) };
}
/** Hora de um treino marcado à mão: a de agora, ou o meio-dia do dia previsto se ele já passou. */
export const markTime = (item, now) => (item.day && item.day < stamp(now) ? +new Date(`${item.day}T12:00:01`) : now);

/** Treinos feitos, os que já deveriam estar feitos até `today`, e a porcentagem. */
export function score(p, today) {
  const due = flat(p).filter(({ item }) => p.done[item.id] || isMissed(p, item, today)).length;
  const count = flat(p).filter(({ item }) => p.done[item.id]).length;
  return { count, due, pct: due ? Math.round((count / due) * 100) : null };
}

/** Corridas em metros, por dia: o Registro, os treinos marcados à mão e o que a pessoa disse que já corria. */
export function history(p, logs) {
  const starts = new Set(logs.filter((l) => l.gps || l.m).map((l) => l.start));
  return [
    ...logs.map((l) => ({ day: stamp(l.start), m: ranMeters(l) })),
    ...flat(p).filter(({ item }) => p.done[item.id] && !starts.has(p.done[item.id])).map(({ item }) => ({ day: stamp(p.done[item.id]), m: metersIn(item) })),
    { day: addDays(p.plan.start, -1), m: p.plan.base },
  ].filter((r) => r.m > 0);
}
const longestBefore = (runs, day, days) => Math.max(0, ...runs.filter((r) => r.day <= day && daysBetween(r.day, day) <= days).map((r) => r.m));
const WINDOW = 30;
const BREAK = 28; // parada mais longa que o plano absorve
const MEMORY = WINDOW + BREAK + 14; // depois da volta: a parada e as duas semanas leves não apagam o que a pessoa corria

/** Maior distância indicada para hoje: 10% acima da maior corrida dos últimos 30 dias. */
export function safeMeters(p, logs, today) {
  // Depois da semana de volta, os dias parados não apagam o que a pessoa já corria.
  const back = flat(p).some((s) => s.item.kind === 'volta' && s.item.day <= today && daysBetween(s.item.day, today) <= WINDOW);
  return Math.max(2000, half(longestBefore(history(p, logs), today, back ? MEMORY : WINDOW) * 1.1));
}

/** O treino do dia, encurtado se passar de 10% da maior corrida dos últimos 30 dias. A semana de volta já vem reduzida, e o treino editado fica como a pessoa quis. */
export function safeItem(p, item, logs, today) {
  const m = metersIn(item);
  if (!m || item.kind === 'final' || item.kind === 'volta' || item.orig) return item;
  const most = safeMeters(p, logs, today);
  return m <= most ? item : { ...item, ...byMeters(most, item.kind) };
}

/** Dias livres de `from` até a véspera do primeiro treino da semana seguinte. */
function freeDays(p, week, from) {
  const taken = new Set(flat(p).filter(({ item }) => !item.skip).map(({ item }) => item.day));
  const end = p.weeks[week + 1] ? addDays(p.weeks[week + 1].items[0].day, -1) : addDays(p.weeks[week].items.at(-1).day, 6);
  return Array.from({ length: Math.max(0, daysBetween(from, end) + 1) }, (_, i) => addDays(from, i)).filter((d) => !taken.has(d));
}

const LONG_EXTRA = 2700; // 45 minutos
/** Extra longo com treino do plano no dia seguinte: { log, item, free } ou null. `free` é um dia livre depois dele. */
export function restAdvice(p, logs, today) {
  if (!isActive(p)) return null;
  for (const day of [today, addDays(today, -1)]) {
    const next = sessionOn(p, addDays(day, 1));
    if (!next || next.item.orig || next.item.kind === 'final') continue;
    const log = logs.find((l) => l.tag === 'extra' && stamp(l.start) === day && Object.values(l.done).reduce((a, b) => a + b, 0) >= LONG_EXTRA);
    if (log) return { log, item: next.item, free: freeDays(p, next.week, addDays(next.item.day, 1))[0] ?? null };
  }
  return null;
}
/** O mesmo treino pela metade. */
export function lighter(item) {
  const m = metersIn(item);
  if (m) return { ...item, blocks: [{ ...item.blocks[0], m: Math.max(Math.min(m, 1000), half(m / 2)) }] };
  if (item.repeats > 1) return { ...item, repeats: Math.ceil(item.repeats / 2) };
  return { ...item, blocks: item.blocks.map((b) => ({ ...b, dur: Math.max(60, Math.round(b.dur / 120) * 60) })) };
}

/**
 * O que fazer com treinos atrasados, ou null.
 * move: { item, free } passa para um dia livre. drop: { items } já não cabem na semana.
 * back: { factor, again } volta mais leve; `again` repete a última semana feita. restart: parou por mais de 28 dias.
 */
export function late(p, logs, today) {
  if (!isActive(p)) return null;
  const over = flat(p).filter((s) => s.item.day < today && isOpen(p)(s));
  if (!over.length) return null;
  const last = [addDays(p.plan.start, -1), ...logs.map((l) => stamp(l.start)), ...Object.values(p.done).map(stamp)].filter((d) => d <= today).sort().at(-1);
  const idle = daysBetween(last, today);
  if (idle > BREAK) return { kind: 'restart', idle };
  if (idle >= 14) return { kind: 'back', idle, factor: 0.5, again: 1 };
  if (idle >= 7) return { kind: 'back', idle, factor: 0.7, again: 0 };
  const freeFor = ({ week }) => freeDays(p, week, today);
  const s = over.find((x) => freeFor(x).length);
  return s ? { kind: 'move', item: s.item, free: freeFor(s) } : { kind: 'drop', items: over.map((x) => x.item) };
}

const mapItems = (p, change) => ({ weeks: p.weeks.map((w) => ({ items: w.items.map((i) => change(i)) })) });
export const moveItem = (p, id, day) => mapItems(p, ({ away, ...i }) => (i.id === id ? { ...i, day } : { ...i, ...(away && { away }) }));
export const skipItems = (p, ids) => mapItems(p, (i) => (ids.includes(i.id) ? { ...i, skip: true } : i));

/** Semanas que já passaram ou começaram, sem os treinos futuros se `cut`. */
function past(p, today, cut) {
  const seen = (i) => p.done[i.id] || i.skip || i.day < today;
  const n = p.weeks.findLastIndex((w) => w.items.some(seen)) + 1;
  return p.weeks.slice(0, n).map((w, i) => ({
    items: w.items.filter((x) => !cut || seen(x)).map((x) => (cut && !p.done[x.id] ? { ...x, skip: true } : x)), i,
  })).filter((w) => w.items.length).map(({ items }) => ({ items }));
}

/* ---------- Edição de um treino ---------- */
/** O treino como o plano previa, sem a edição da pessoa. */
export const original = (item) => (item.orig ? { ...item, ...item.orig } : item);
/** Nome que combina com o conteúdo do treino. */
export function autoName(item) {
  if (metersIn(item)) return (NAMES[item.kind] ?? NAMES.leve)(kmText(metersIn(item)));
  const [run, ...others] = item.blocks;
  return run.type === 'correr' && others.length < 2 && others.every((b) => b.type === 'caminhar') ? timeName(item, item.kind) : 'Treino editado';
}
const shape = ({ name, ...rest }) => JSON.stringify(rest);

/** Guarda a edição de um treino só naquele dia. O nome acompanha a mudança, a não ser que a pessoa escreva outro. */
export const editItem = (p, id, w) => mapItems(p, (item) => {
  if (item.id !== id) return item;
  const { orig = content(item), ...rest } = item;
  const next = { ...rest, ...content(w) };
  if (shape(next) !== shape(rest) && next.name === item.name) next.name = autoName(next);
  return shape(content(next)) === shape(orig) && [orig.name, autoName(next)].includes(next.name) ? { ...rest, ...orig } : { ...next, orig };
});
/** Volta o treino ao que o plano previa. */
export const resetItem = (p, id) => mapItems(p, ({ orig, ...item }) => (item.id === id ? { ...item, ...orig } : { ...item, ...(orig && { orig }) }));

/** Leva as edições ainda não feitas para as semanas refeitas. As duas listas terminam no mesmo dia do objetivo. */
function carry(p, old, weeks) {
  return weeks.map((w, i) => {
    const from = old[i - weeks.length + old.length];
    const items = [...w.items];
    const last = items.length - 1;
    const free = new Set(items.keys());
    from?.items.forEach((item, k) => {
      if (!item.orig || p.done[item.id]) return;
      // O treino longo continua no fim; os outros ficam no lugar, ou no primeiro livre.
      const at = k === from.items.length - 1 ? last : free.has(k) && k < last ? k : [...free].find((x) => x < last);
      if (at === undefined) return;
      free.delete(at);
      items[at] = { ...items[at], ...content(item), orig: content(items[at]) };
    });
    return { items };
  });
}

/** Descreve uma semana pronta, para marcar em outros dias. As edições não mudam a semana: `carry` as leva. */
function describe(week, top) {
  const items = week.items.map(original);
  const end = items.at(-1);
  const timed = items.find((i) => !metersIn(i));
  if (timed) return { step: timed, kind: timed.kind, ...(end.kind === 'final' && { goal: metersIn(end) }) };
  return { m: metersIn(end), kind: end.kind === 'final' || end.kind === 'volta' ? end.kind : 'longo', top };
}
const topOf = (p) => Math.max(0, ...flat(p).filter(({ item }) => item.kind !== 'final').map(({ item }) => metersIn(original(item))));

/** Volta de uma parada de 7 a 28 dias: uma ou duas semanas leves e o resto do plano com novas datas. Null se não couber mais. */
export function comeBack(p, { factor, again }, logs, today, newId, pace = PACE) {
  const goal = goalOf(p.plan.goal);
  const kept = past(p, today, true);
  const doneWeek = p.weeks.findLastIndex((w) => w.items.some((i) => p.done[i.id]));
  const stop = Math.max(doneWeek, p.weeks.findIndex((w, i) => i >= doneWeek && w.items.some((x) => !p.done[x.id] && !x.skip)));
  const from = Math.max(0, stop - again);
  let rest;
  // Parada longa volta em duas semanas, com 50% e 75%.
  const parts = again ? [factor, 0.75] : [factor];
  if (goal.steps) {
    const { step } = describe(p.weeks[from], 0);
    const lighter = (f) => (step.repeats > 1 ? { ...step, repeats: Math.max(1, Math.round(step.repeats * f)) }
      // Corrida sem pausa não tem repetição para cortar: encurta o trecho.
      : { ...step, blocks: step.blocks.map((b) => ({ ...b, dur: Math.round((b.dur * f) / 60) * 60 })) });
    rest = [...parts.map((f) => ({ step: lighter(f), kind: 'volta' })), ...p.weeks.slice(from).map((w) => describe(w, 0))];
  } else {
    const ran = Math.max(2000, longestBefore(history(p, logs), today, MEMORY));
    const planned = again ? 0 : Math.max(...p.weeks[stop].items.filter((i) => i.kind !== 'final').map((i) => metersIn(original(i))));
    const first = half(Math.min(goal.peak, ran * 1.1, Math.max(planned, ran)));
    rest = [...parts.map((f) => ({ m: Math.max(2000, half(first * f)), kind: 'volta' })), ...ladder(goal, first, Math.max(minWeeks(goal, first), p.weeks.length - stop))];
  }
  if (rest.length >= PLAN_WEEKS) return null; // correu tão pouco que o objetivo ficou longe: é melhor refazer
  // Depois de muitas paradas, as semanas mais antigas saem para o plano caber no limite.
  return { weeks: [...kept.slice(-Math.max(1, PLAN_WEEKS - rest.length)), ...carry(p, p.weeks.slice(stop), onDays(rest, p.plan, today, pace, newId))] };
}

/** Troca os dias da semana. A semana em andamento fica como está. */
export function changeDays(p, days, long, today, newId, pace = PACE) {
  const kept = past(p, today, false);
  const future = p.weeks.slice(kept.length);
  const last = kept.at(-1)?.items.map((i) => i.day).sort().at(-1);
  const from = last && last >= today ? addDays(last, 1) : today;
  const plan = { ...p.plan, days: [...days].sort(), long };
  return { plan, weeks: [...kept, ...carry(p, future, onDays(future.map((w) => describe(w, topOf(p))), plan, from, pace, newId))] };
}
