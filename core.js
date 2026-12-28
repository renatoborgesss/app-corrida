// Regras do treino, sem tela nem som: fáceis de testar.
export const LEAD = 5; // segundos de "prepare-se" antes do primeiro bloco
const COUNTDOWN = 3;
export const MAX_KM = 42; // áudios de quilômetro gravados
const REPEAT_AFTER = 1.6; // o aviso de troca mais longo dura 1,5 s
const REPEAT_LONG = 2.6; // "Distância concluída" dura 1,9 s

export const TYPES = {
  aquecer: 'Aquecer',
  correr: 'Correr',
  caminhar: 'Caminhar',
  tiro: 'Tiro',
  desaquecer: 'Desaquecer',
};

const b = (type, min, sec = 0) => ({ type, dur: min * 60 + sec });
const plan = (name, about, warmup, blocks, repeats, cooldown) => ({ name, about, warmup: warmup * 60, blocks, repeats, cooldown: cooldown * 60 });

/** Pontos de partida para um treino novo. */
export const MODELS = [
  plan('Caminhada com trote', 'Para quem está parado há um tempo', 5, [b('correr', 0, 30), b('caminhar', 2)], 8, 5),
  plan('Primeiras corridas', 'Um minuto correndo por vez', 5, [b('correr', 1), b('caminhar', 2)], 7, 4),
  plan('Corrida com tiro', 'Mistura corrida leve e trechos rápidos', 5, [b('correr', 2), b('caminhar', 1), b('tiro', 3), b('caminhar', 1)], 3, 5),
  plan('Tiros curtos', 'Rápido por 30 segundos, com descanso longo', 8, [b('tiro', 0, 30), b('caminhar', 1, 30)], 8, 6),
  plan('1 hora intervalada', 'Treino longo com pausas para caminhar', 5, [b('correr', 3), b('caminhar', 2)], 10, 5),
  plan('Corrida contínua', '20 minutos correndo sem parar', 5, [b('correr', 20)], 1, 5),
];

export const PACE = 450; // segundos por km usados quando ainda não há corridas com GPS
export const OPEN = 86400; // um bloco de distância fica aberto até a pessoa completar os metros

/** Metros de um treino por distância, ou 0 se ele é por tempo. */
export const metersIn = (w) => w.blocks[0]?.m ?? 0;
export const kmText = (m) => `${(m / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km`;

/**
 * Transforma o treino em uma lista plana de etapas com início e fim em segundos.
 * Bloco de distância: vale `w.took` (segundos que levou) ou, antes disso, uma estimativa.
 * Com `open`, em vez da estimativa ele fica aberto.
 */
export function buildPhases(w, { open = false, pace = PACE } = {}) {
  const phases = [];
  let start = 0;
  const add = (type, dur, round, m) => {
    if (dur > 0) {
      phases.push({ type, dur, start, end: start + dur, round, ...(m && { m }) });
      start += dur;
    }
  };
  add('aquecer', w.warmup, 0);
  for (let r = 1; r <= w.repeats; r++) for (const b of w.blocks) add(b.type, b.m ? w.took ?? (open ? OPEN : Math.round((b.m / 1000) * pace)) : b.dur, r, b.m);
  add('desaquecer', w.cooldown, 0);
  return phases;
}

export const totalOf = (phases) => (phases.length ? phases[phases.length - 1].end : 0);

/** Avisos sonoros do treino, em ordem de tempo. */
export function buildCues(phases, byTime = false) {
  const cues = [];
  // A distância acaba quando os metros se completam: não há como contar 3 segundos antes.
  const measured = (p) => !!p?.m && !byTime;
  phases.forEach((p, i) => {
    if (measured(phases[i - 1])) {
      cues.push({ t: p.start, name: 'distancia' }, { t: p.start + REPEAT_LONG, name: 'distancia' });
      return;
    }
    const before = i === 0 ? LEAD : phases[i - 1].dur;
    if (before >= COUNTDOWN + 3) cues.push({ t: p.start - COUNTDOWN, name: 'contagem' });
    else if (i === 0) cues.push({ t: -COUNTDOWN, name: 'contagem' });
    // Aviso da troca toca duas vezes, para não se perder no meio da música.
    cues.push({ t: p.start, name: p.type }, { t: p.start + REPEAT_AFTER, name: p.type });
  });
  const last = phases[phases.length - 1];
  if (last.dur >= COUNTDOWN + 3 && !measured(last)) cues.push({ t: last.end - COUNTDOWN, name: 'contagem' });
  cues.push({ t: last.end, name: 'fim' });
  return cues;
}

/** Avisos dentro de um bloco de `m` metros: cada quilômetro, a metade e os últimos 500 m. */
export function distanceCues(m) {
  const cues = [];
  for (let k = 1; k * 1000 < m; k++) cues.push({ at: k * 1000, name: `km${Math.min(k, MAX_KM)}` });
  if (m >= 1000) cues.push({ at: m / 2, name: 'metade' });
  if (m > 1000) cues.push({ at: m - 500, name: 'falta500' });
  return cues.sort((a, b) => a.at - b.at);
}

export const phaseAt = (phases, pos) => phases.findIndex((p) => pos < p.end);

export function fmt(sec) {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

/** As mesmas etapas com a última sem fim: o tempo extra conta como o tipo dela. */
export const openEnded = (phases) => phases.map((p, i) => (i === phases.length - 1 ? { ...p, end: Infinity } : p));

/** Soma em `into` os segundos de cada tipo entre as posições `from` e `to`. */
export function addSpan(phases, from, to, into) {
  for (const p of phases) {
    const sec = Math.min(to, p.end) - Math.max(from, p.start);
    if (sec > 0) into[p.type] = (into[p.type] || 0) + sec;
  }
  return into;
}

/** Metros de um treino do registro: medidos pelo GPS ou anotados à mão. */
export const loggedMeters = (log) => log.gps?.m ?? log.m ?? 0;

/** Metros de uma corrida do registro sem o aquecimento e a caminhada final. */
export const ranMeters = (log) => (log.m && log.done?.correr ? log.m : 0) + Object.entries(log.gps?.by ?? {}).reduce((sum, [type, v]) => (type === 'aquecer' || type === 'desaquecer' ? sum : sum + v.m), 0);

/** Ritmo médio correndo nos últimos 30 dias, em segundos por km. Sem corridas, vale PACE. */
export function usualPace(logs, now) {
  let m = 0;
  let s = 0;
  for (const l of logs) {
    if (l.start < now - 30 * 864e5 || l.start > now) continue;
    for (const type of ['correr', 'tiro']) { m += l.gps?.by[type]?.m ?? 0; s += l.gps?.by[type]?.s ?? 0; }
  }
  return m >= 1000 ? Math.min(900, Math.max(210, Math.round((s / m) * 1000))) : PACE;
}

/** Resumo de um mês no fuso do aparelho. `month` vai de 0 a 11. */
export function monthSummary(items, year, month) {
  const from = +new Date(year, month, 1);
  const to = +new Date(year, month + 1, 1);
  const list = items.filter((i) => i.start >= from && i.start < to).sort((a, b) => b.start - a.start);
  const days = {};
  let total = 0;
  let running = 0;
  let distance = 0;
  const tags = { plano: 0, extra: 0 };
  for (const i of list) {
    const d = new Date(i.start).getDate();
    days[d] = (days[d] || 0) + 1;
    distance += loggedMeters(i);
    if (i.tag) tags[i.tag]++;
    for (const [type, sec] of Object.entries(i.done)) {
      total += sec;
      if (type === 'correr' || type === 'tiro') running += sec;
    }
  }
  return { count: list.length, total, running, distance, tags, days, items: list };
}

// Os mesmos limites de firestore.rules: o que passa aqui também passa na conta.
const DAY = 86400;
const validId = (id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id);
const amount = (v, max) => Number.isFinite(v) && v >= 0 && v <= max;
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const byType = (o, ok) => isMap(o) && Object.entries(o).every(([k, v]) => Object.hasOwn(TYPES, k) && ok(v));
const validLog = (i) => isMap(i) && validId(i.id) && Number.isInteger(i.start) && i.start > 0 && i.start < 4102444800000
  && typeof i.name === 'string' && byType(i.done, (v) => amount(v, DAY));
const validGps = (g) => isMap(g) && amount(g.m, 1e6) && amount(g.moving, DAY)
  && byType(g.by, (v) => isMap(v) && amount(v.m, 1e6) && amount(v.s, DAY));
const cleanGps = (g) => ({
  m: g.m, moving: g.moving, by: Object.fromEntries(Object.entries(g.by).map(([k, v]) => [k, { m: v.m, s: v.s }])),
});

/** Junta uma cópia ao registro atual, sem repetir treinos. */
export const isTag = (v) => v === 'plano' || v === 'extra';
export function mergeLogs(current, incoming) {
  if (!Array.isArray(incoming)) throw new Error('registro inválido');
  const ids = new Set(current.map((i) => i.id));
  const fresh = incoming.filter((i) => validLog(i) && !ids.has(i.id) && ids.add(i.id));
  return [...current, ...fresh.map(({ id, start, name, done, completed, gps, tag, manual, m }) => ({
    id, start, name: name.slice(0, 40), done, completed: completed === true, ...(validGps(gps) && { gps: cleanGps(gps) }),
    ...(isTag(tag) && { tag }), ...(manual === true && { manual, ...(m > 0 && amount(m, 1e6) && { m }) }),
  }))];
}

const BLOCKS = ['correr', 'caminhar', 'tiro'];
const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
export const validWorkout = (w) => isMap(w) && validId(w.id) && typeof w.name === 'string' && whole(w.warmup, 0, 5999)
  && whole(w.cooldown, 0, 5999) && whole(w.repeats, 1, 50) && Array.isArray(w.blocks) && w.blocks.length > 0
  && w.blocks.length <= 100 && (w.blocks.some((b) => isMap(b) && b.m)
    // Por distância: um bloco só, sem repetição.
    ? w.blocks.length === 1 && w.repeats === 1 && BLOCKS.includes(w.blocks[0].type) && whole(w.blocks[0].m, 500, 100000)
    : w.blocks.every((b) => isMap(b) && BLOCKS.includes(b.type) && whole(b.dur, 5, 5999)));

/** Acrescenta os treinos montados ou programas de uma cópia; o que já existe aqui fica como está. */
export function mergeWorkouts(current, incoming, { valid, clean } = WORKOUT) {
  if (!Array.isArray(incoming)) return current;
  const ids = new Set(current.map((w) => w.id));
  const fresh = incoming.filter((w) => valid(w) && !ids.has(w.id) && ids.add(w.id));
  return [...current, ...fresh.map(clean)];
}

/** Só o treino em si, sem as marcas de envio para a conta. */
export const cleanWorkout = ({ id, name, warmup, cooldown, repeats, blocks, pin }) => ({
  id, name: name.slice(0, 40), warmup, cooldown, repeats, blocks: blocks.map(({ type, dur, m }) => (m ? { type, m } : { type, dur })), ...(pin === true && { pin }),
});

/** Como conferir e limpar um treino montado. Os programas têm o par deles. */
const WORKOUT = { valid: validWorkout, clean: cleanWorkout };

/** Ordena pela posição. Quem ainda não tem uma entra logo depois do vizinho de cima. */
export function placeWorkouts(list) {
  let last = 0;
  return list.map((w) => {
    last = Number.isFinite(w.pos) ? w.pos : last + 1;
    return { ...w, pos: last };
  }).sort((a, b) => a.pos - b.pos || (a.id < b.id ? -1 : 1));
}

/** Falta enviar este treino montado para a conta `uid`? Exemplos nunca mexidos não contam. */
export const unsentWorkout = (w, uid) => !w.sample && (w.up ? w.up === uid && !!w.dirty : true);

/**
 * Junta os treinos montados (ou programas) do aparelho com os da conta `uid`.
 * Marcas do aparelho: `up` (conta que já tem o treino), `dirty` (mudou depois do envio),
 * `at` (hora da última mudança) e `sample` (exemplo que veio com o app).
 * Mudou nos dois lados: vale a mudança mais recente.
 */
export function applyWorkouts(local, remote, uid, newId, { valid, clean } = WORKOUT) {
  const there = new Map(remote.filter((r) => valid(r) && Number.isFinite(r.pos) && Number.isInteger(r.at))
    .map((r) => [r.id, { ...clean(r), pos: r.pos, at: r.at, up: uid }]));
  // Conta com treinos: os exemplos do app dão lugar a eles.
  const mine = there.size ? local.filter((w) => !w.sample) : local.map(({ sample, ...w }) => w);
  const names = [...mine, ...there.values()].map((w) => w.name);
  const same = (a, b) => JSON.stringify(clean(a)) === JSON.stringify(clean(b));
  const out = [];
  for (const w of mine) {
    const r = there.get(w.id);
    there.delete(w.id);
    if (!r) {
      // Enviado antes e ausente na conta: foi excluído em outro aparelho.
      if (w.up !== uid || w.dirty) out.push(w);
    } else if ((w.up && !(w.up === uid && w.dirty)) || same(w, r)) out.push(r);
    else if (w.at) out.push(w.at > r.at ? w : r);
    else {
      // De antes da conta, com o mesmo id e conteúdo diferente: ficam os dois.
      const name = copyName(w.name, names);
      names.push(name);
      out.push(r, { ...clean(w), id: newId(), name, pos: r.pos });
    }
  }
  return placeWorkouts([...out, ...there.values()]);
}

/** Os fixados vêm primeiro; dentro de cada grupo vale a ordem da lista. */
export const pinnedFirst = (list) => [...list.filter((w) => w.pin), ...list.filter((w) => !w.pin)];

/** Nome livre para uma cópia: "Tiros", "Tiros 2", "Tiros 3". Cabe no limite de 40 letras. */
export function copyName(name, taken) {
  const base = name.replace(/ \d+$/, '');
  for (let n = 2; ; n++) {
    const next = `${base.slice(0, 39 - String(n).length)} ${n}`;
    if (!taken.includes(next)) return next;
  }
}

/**
 * Junta o registro do aparelho com o da conta `uid`. Cada item já enviado leva `up: uid`.
 * Enviado antes e ausente na conta: foi apagado em outro aparelho, então sai daqui também.
 */
export function applyRemote(local, remote, uid) {
  const there = new Map(remote.map((i) => [i.id, i]));
  const kept = local
    .filter((i) => i.up !== uid || there.has(i.id))
    .map((i) => {
      const r = there.get(i.id);
      if (!r) return i;
      // Etiqueta mudada aqui ainda vai subir. Mudada em outro aparelho, chega por aqui.
      return { ...i, up: uid, ...(!i.dirty && isTag(r.tag) && { tag: r.tag }) };
    });
  const ids = new Set(kept.map((i) => i.id));
  return mergeLogs(kept, remote).map((i) => (ids.has(i.id) ? i : { ...i, up: uid }));
}

/** Conta dona de um item do aparelho: a que já o tem (`up`) ou a que estava aberta quando ele foi criado (`by`). */
export const ownerOf = (i) => i.up ?? i.by;

/**
 * Entrou a conta `uid`: separa o que é de outras contas, sem apagar nada, e traz de volta o que estava guardado dela.
 * `here`: { logs, workouts, programs, prefs, pending }. `kept`: { [uid]: o mesmo formato }, com o que está guardado.
 * O que não tem dona fica com quem entrou.
 */
export function switchAccount(here, kept, uid) {
  const LISTS = ['logs', 'workouts', 'programs'];
  const join = (a = [], b = []) => { const ids = new Set(a.map((i) => i.id)); return [...a, ...b.filter((i) => !ids.has(i.id) && ids.add(i.id))]; };
  const others = (i) => ownerOf(i) && ownerOf(i) !== uid;
  const box = structuredClone(kept);
  const mine = box[uid] ?? {};
  const next = {};
  for (const k of LISTS) {
    for (const o of new Set(here[k].filter(others).map(ownerOf))) {
      const b = (box[o] ??= {});
      b[k] = join(here[k].filter((i) => ownerOf(i) === o), b[k]);
    }
    next[k] = join(here[k].filter((i) => !others(i)), mine[k]);
  }
  const { prefs, pending } = here;
  if (others(prefs)) (box[ownerOf(prefs)] ??= {}).prefs = prefs;
  next.prefs = ownerOf(prefs) === uid ? prefs : mine.prefs ?? (others(prefs) ? { gps: true, at: 0 } : prefs);
  // A pergunta em aberto acompanha o plano dela.
  const asked = pending && here.programs.find((p) => p.id === pending.program);
  if (asked && others(asked)) box[ownerOf(asked)].pending = pending;
  next.pending = (asked && !others(asked) ? pending : null) ?? mine.pending ?? null;
  return { here: next, kept: box };
}
