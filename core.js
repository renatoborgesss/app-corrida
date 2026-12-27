// Regras do treino, sem tela nem som: fáceis de testar.
export const LEAD = 5; // segundos de "prepare-se" antes do primeiro bloco
const COUNTDOWN = 3;
const REPEAT_AFTER = 1.6; // o aviso mais longo dura 1,5 s

export const TYPES = {
  aquecer: 'Aquecer',
  correr: 'Correr',
  caminhar: 'Caminhar',
  tiro: 'Tiro',
  desaquecer: 'Desaquecer',
};

/** Transforma o treino em uma lista plana de etapas com início e fim em segundos. */
export function buildPhases(w) {
  const phases = [];
  let start = 0;
  const add = (type, dur, round) => {
    if (dur > 0) {
      phases.push({ type, dur, start, end: start + dur, round });
      start += dur;
    }
  };
  add('aquecer', w.warmup, 0);
  for (let r = 1; r <= w.repeats; r++) for (const b of w.blocks) add(b.type, b.dur, r);
  add('desaquecer', w.cooldown, 0);
  return phases;
}

export const totalOf = (phases) => (phases.length ? phases[phases.length - 1].end : 0);

/** Avisos sonoros do treino, em ordem de tempo. */
export function buildCues(phases) {
  const cues = [];
  phases.forEach((p, i) => {
    const before = i === 0 ? LEAD : phases[i - 1].dur;
    if (before >= COUNTDOWN + 3) cues.push({ t: p.start - COUNTDOWN, name: 'contagem' });
    else if (i === 0) cues.push({ t: -COUNTDOWN, name: 'contagem' });
    // Aviso da troca toca duas vezes, para não se perder no meio da música.
    cues.push({ t: p.start, name: p.type }, { t: p.start + REPEAT_AFTER, name: p.type });
  });
  const last = phases[phases.length - 1];
  if (last.dur >= COUNTDOWN + 3) cues.push({ t: last.end - COUNTDOWN, name: 'contagem' });
  cues.push({ t: last.end, name: 'fim' });
  return cues;
}

export const phaseAt = (phases, pos) => phases.findIndex((p) => pos < p.end);

export function fmt(sec) {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}
