// Programas de várias semanas, sem tela: fáceis de testar.
import { cleanWorkout, validWorkout } from './core.js';

export const MAX_WEEKS = 30;
export const MAX_SESSIONS = 7;

const run = (min) => ({ type: 'correr', dur: Math.round(min * 60) });
const walk = (min) => ({ type: 'caminhar', dur: Math.round(min * 60) });
const sprint = (min) => ({ type: 'tiro', dur: Math.round(min * 60) });
const session = (name, repeats, ...blocks) => ({ name, warmup: 300, blocks, repeats, cooldown: 300 });
const times = (n, s) => Array.from({ length: n }, () => s);

/** Pontos de partida. Cada semana é uma lista de treinos. */
export const PROGRAMS = [
  {
    name: 'Do zero aos 30 minutos',
    about: 'Para quem está começando, com caminhada entre as corridas',
    weeks: [[8, 1, 2], [7, 1.5, 2], [6, 2, 2], [5, 3, 2], [4, 5, 2], [3, 8, 2], [2, 12, 2], [2, 15, 2]]
      .map(([n, r, w]) => times(3, session(`Correr ${String(r).replace('.', ',')} min, ${n} vezes`, n, run(r), walk(w))))
      .concat([times(3, session('Correr 25 min', 1, run(25))), times(3, session('Correr 30 min', 1, run(30)))]),
  },
  {
    name: 'Chegar a 1 hora intervalada',
    about: 'Para quem já aguenta meia hora de corrida com caminhada',
    weeks: [5, 6, 7, 8, 9, 10].map((n) => [
      session('Intervalado leve', n - 1, run(2), walk(2)),
      session('Intervalado', n - 1, run(3), walk(2)),
      session('Treino longo', n, run(3), walk(2)),
    ]),
  },
  {
    name: 'Ganhar velocidade',
    about: 'Para quem já corre 20 minutos sem parar',
    weeks: [[6, 20, 2], [7, 20, 3], [8, 22, 3], [8, 25, 3], [9, 25, 4], [10, 28, 4]].map(([n, min, k]) => [
      session('Tiros curtos', n, sprint(0.5), walk(1.5)),
      session(`Corrida leve de ${min} min`, 1, run(min)),
      session('Corrida com tiro', k, run(3), sprint(1), walk(2)),
    ]),
  },
];

/** Copia um modelo, dando a cada treino um código próprio. */
export const fromModel = ({ name, weeks }, newId) => ({
  id: newId(), name, done: {}, weeks: weeks.map((items) => ({ items: items.map((s) => ({ ...structuredClone(s), id: newId() })) })),
});

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export const validProgram = (p) => isMap(p) && typeof p.id === 'string' && /^[\w-]{1,64}$/.test(p.id) && typeof p.name === 'string'
  && Array.isArray(p.weeks) && p.weeks.length > 0 && p.weeks.length <= MAX_WEEKS
  && p.weeks.every((w) => isMap(w) && Array.isArray(w.items) && w.items.length > 0 && w.items.length <= MAX_SESSIONS && w.items.every(validWorkout));

/** Só o programa em si. Marcas de treinos que não existem mais caem. */
export function cleanProgram({ id, name, weeks, done }) {
  const clean = weeks.map(({ items }) => ({ items: items.map((s) => { const { pin, ...rest } = cleanWorkout(s); return rest; }) }));
  const ids = new Set(clean.flatMap((w) => w.items.map((s) => s.id)));
  return {
    id, name: name.slice(0, 40), weeks: clean,
    done: Object.fromEntries(Object.entries(isMap(done) ? done : {}).filter(([k, v]) => ids.has(k) && Number.isInteger(v) && v > 0).sort(([a], [b]) => (a < b ? -1 : 1))),
  };
}

/** Andamento: quantos treinos feitos, e o próximo com semana e posição (a partir de 1). */
export function progress(p) {
  const all = p.weeks.flatMap((w, i) => w.items.map((item, k) => ({ item, week: i + 1, place: k + 1, of: w.items.length })));
  const next = all.find((s) => !p.done[s.item.id]) ?? null;
  return { count: all.filter((s) => p.done[s.item.id]).length, total: all.length, next };
}
