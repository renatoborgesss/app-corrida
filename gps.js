// Distância e ritmo a partir das posições do GPS, sem tela nem sensor: fácil de testar.
const MAX_ACC = 25; // metros: posição menos precisa que isso é descartada
const MIN_STEP = 5; // metros: abaixo disso é tremor do GPS, não movimento
const MAX_SPEED = 12; // m/s: mais rápido que isso é salto do GPS
const MOVING = 0.5; // m/s: abaixo disso conta como parado
const PACE_WINDOW = 30; // segundos usados no ritmo atual
export const GAP = 10; // segundos sem posição boa que abrem um buraco na rota

/** Metros entre dois pontos na superfície da Terra. */
export function meters(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Rota de uma corrida. `points`: [segundos desde o início, lat, lon, trecho].
 * O trecho muda a cada pausa ou perda de sinal, e a distância entre trechos não é inventada.
 */
export function createTrack(saved) {
  const s = saved ? structuredClone(saved) : { t0: null, m: 0, moving: 0, by: {}, points: [], seg: 0 };
  let anchor = null; // último ponto que contou como movimento
  let seen = null; // hora da última posição boa
  let recent = []; // [{ t, m }] para o ritmo atual

  function cut() {
    if (anchor) s.seg++;
    anchor = null;
    seen = null;
    recent = [];
  }
  // Depois de reabrir o app, a rota segue em um trecho novo.
  if (saved && s.points.length) s.seg = s.points.at(-1)[3] + 1;

  const push = (p) => {
    anchor = p;
    s.points.push([Math.round(p.t - s.t0), +p.lat.toFixed(6), +p.lon.toFixed(6), s.seg]);
    recent.push({ t: p.t, m: s.m });
  };

  return {
    /** `p`: { t (segundos), lat, lon, acc }. Devolve true se a posição foi aceita. */
    add(p, type) {
      if (![p.t, p.lat, p.lon, p.acc].every(Number.isFinite) || p.acc > MAX_ACC) return false;
      if (seen !== null && p.t <= seen) return false;
      if (seen !== null && p.t - seen > GAP) cut();
      s.t0 ??= p.t;
      if (!anchor) { seen = p.t; push(p); return true; }
      const d = meters(anchor, p);
      const sec = p.t - anchor.t;
      if (d / sec > MAX_SPEED) return false;
      const by = (s.by[type] ??= { m: 0, s: 0 });
      by.s += p.t - seen;
      seen = p.t;
      if (d >= MIN_STEP) {
        s.m += d;
        by.m += d;
        if (d / sec >= MOVING) s.moving += sec;
        push(p);
      }
      return true;
    },
    cut,
    get distance() { return s.m; },
    /** Metros feitos em um tipo de bloco. */
    metersOf: (type) => s.by[type]?.m ?? 0,
    /** Segundos desde a última posição boa, ou null se ainda não houve. */
    silence: (now) => (seen === null ? null : now - seen),
    /** Segundos por quilômetro nos últimos 30 s, ou null se parado ou sem sinal. */
    pace(now) {
      if (seen === null || now - seen > GAP) return null;
      while (recent.length > 1 && recent[1].t <= now - PACE_WINDOW) recent.shift();
      const from = recent[0];
      const sec = now - from.t;
      const m = s.m - from.m;
      return sec >= 10 && m / sec >= MOVING ? (sec / m) * 1000 : null;
    },
    /** Resumo que vai para o registro, ou null sem movimento medido. */
    summary() {
      if (s.m < 1) return null;
      const by = Object.fromEntries(Object.entries(s.by).filter(([, v]) => v.m >= 1)
        .map(([k, v]) => [k, { m: Math.round(v.m), s: Math.round(v.s) }]));
      return { m: Math.round(s.m), moving: Math.round(s.moving), by };
    },
    save: () => structuredClone(s),
  };
}

export const fmtKm = (m) => (m / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Segundos por quilômetro em min:ss. Parado ou sem dado vira um traço. */
export function fmtPace(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '–';
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const MAX_POINTS = 50000;
const inRange = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;

const MAX_TEXT = 900000; // letras: um documento do Firestore aceita até 1 MiB

/** Rota em texto curto para a conta: diferenças entre pontos vizinhos, com 6 casas nas coordenadas. */
export function packPoints(points) {
  let last = [0, 0, 0, 0];
  const text = points.map(([t, lat, lon, seg]) => {
    const now = [t, Math.round(lat * 1e6), Math.round(lon * 1e6), seg];
    const step = now.map((v, i) => v - last[i]).join();
    last = now;
    return step;
  }).join(';');
  // Longa demais: guarda um ponto sim, um não. A rota do aparelho continua inteira.
  return text.length <= MAX_TEXT && points.length <= MAX_POINTS ? text : packPoints(points.filter((_, i) => i % 2 === 0));
}

/** Desfaz `packPoints`. Devolve null se o texto não for uma rota. */
export function unpackPoints(text) {
  if (typeof text !== 'string' || !text) return null;
  const at = [0, 0, 0, 0];
  return cleanPoints(text.split(';').map((step) => {
    const d = step.split(',').map(Number);
    if (d.length !== 4) return null;
    d.forEach((v, i) => { at[i] += v; });
    return [at[0], at[1] / 1e6, at[2] / 1e6, at[3]];
  }));
}

/** Confere uma rota vinda de arquivo e devolve só os campos conhecidos, ou null. */
export function cleanPoints(points) {
  if (!Array.isArray(points) || points.length > MAX_POINTS) return null;
  const ok = points.every((p) => Array.isArray(p) && p.length === 4 && inRange(p[0], 0, 172800)
    && inRange(p[1], -90, 90) && inRange(p[2], -180, 180) && Number.isInteger(p[3]) && p[3] >= 0);
  return ok ? points.map((p) => [...p]) : null;
}
