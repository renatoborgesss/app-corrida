import { LEAD, TYPES, buildPhases, buildCues, totalOf, phaseAt, fmt, addSpan, openEnded, monthSummary, mergeLogs, mergeWorkouts, cleanWorkout, placeWorkouts, unsentWorkout, applyWorkouts, pinnedFirst, copyName, MODELS, applyRemote, metersIn, kmText, ranMeters, usualPace, distanceCues, MAX_KM, OPEN, loggedMeters, ownerOf, switchAccount } from './core.js';
import { createTrack, fmtKm, fmtPace, cleanPoints, packPoints, unpackPoints, GAP } from './gps.js';
import { drawRoute, gpx } from './map.js';
import { PROGRAMS, MAX_WEEKS, MAX_SESSIONS, fromModel, validProgram, cleanProgram, progress } from './programs.js';
import { GOALS, goalOf, goalBefore, goalAfter, minWeeks, createPlan, noRest, stamp, addDays, weekday, isFinished, isActive, endDay, sessionOn, nextAfter, score, safeItem, safeMeters, isMissed, resume, markTime, restAdvice, lighter, editItem, resetItem, original, autoName, late, moveItem, skipItems, comeBack, changeDays, inOrder } from './plans.js';
import { byDay, kindOf, countMonth, addMonths, monthRange } from './calendar.js';
import { saveTrack, loadTrack, allTracks, dropTrack } from './tracks.js';
import { connect } from './cloud.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const icon = (name) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
};
/** Botão só com ícone: o nome vai para o leitor de tela. */
const iconButton = (name, label, className, onclick) => {
  const b = el('button', { className: `btn round ${className}`, onclick }, icon(name));
  b.setAttribute('aria-label', label);
  return b;
};
/* Ícone de cada ação. O nome aparece embaixo do ícone. */
const ICONS = {
  Começar: 'play', Editar: 'editar', Duplicar: 'copia', Fixar: 'pino', Desafixar: 'pino', Excluir: 'lixo', Apagar: 'lixo', Descartar: 'lixo',
  Plano: 'plano', Programa: 'plano', 'Treino extra': 'novo', Feito: 'ok', Desmarcar: 'desfaz', Pausar: 'pausa', Retomar: 'play', Continuar: 'play',
  Seguir: 'marca', Parar: 'fecha', 'Encerrar plano': 'para', Encerrar: 'para', 'Enviar GPX': 'envia', 'Esconder ruas': 'mapa', 'Voltar aos treinos': 'treinos',
  Registro: 'lista', Planejar: 'novo', Trocar: 'editar', 'Escolher plano': 'plano',
  'Repetir semana': 'copia', 'Remover semana': 'lixo', Subir: 'sobe', Descer: 'desce', Remover: 'lixo', 'Apagar os dados deste aparelho': 'lixo',
};
/** Põe ícone e nome no botão. Uma pergunta, como "Excluir mesmo?", mantém o ícone e fica em destaque. */
function dress(b, name, label) {
  if (label) b.setAttribute('aria-label', label); else b.removeAttribute('aria-label');
  if (b.textContent.trim() === name) return b;
  const pic = ICONS[name] ? icon(ICONS[name]) : b.querySelector('svg');
  b.replaceChildren(...(pic ? [pic] : []), el('span', { textContent: name }));
  b.classList.toggle('sure', name.includes('?'));
  return b;
}
const act = (name, onclick, className = '', label = '') => dress(el('button', { type: 'button', className: `act ${className}`, onclick }), name, label);
const acts = (...buttons) => el('div', { className: 'acts' }, ...buttons);
const load = (k, fallback) => {
  try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; }
};
/** Devolve false se o aparelho não gravou. */
const save = (k, v) => {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; /* sem armazenamento: segue só na memória */ }
};
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/* ---------- Treinos ---------- */
const B = (type, dur) => ({ type, dur });
const samples = () => [
  { id: 'iniciante', name: 'Primeiras corridas', warmup: 300, blocks: [B('correr', 60), B('caminhar', 120)], repeats: 7, cooldown: 240 },
  { id: 'corrida-tiro', name: 'Corrida com tiro', warmup: 300, blocks: [B('correr', 120), B('caminhar', 60), B('tiro', 180), B('caminhar', 60)], repeats: 3, cooldown: 300 },
  { id: 'teste', name: 'Teste rápido', warmup: 0, blocks: [B('correr', 15), B('caminhar', 10), B('tiro', 10)], repeats: 1, cooldown: 0 },
].map((w) => ({ ...w, sample: true }));
let workouts = placeWorkouts(load('treinos', null) ?? samples());

function strip(box, phases) {
  box.querySelectorAll('span').forEach((n) => n.remove());
  for (const p of phases) {
    const s = el('span');
    s.dataset.phase = p.type;
    s.style.flex = `${p.dur} 0 0`;
    box.append(s);
  }
}

/** Tamanho do treino: a distância, ou o tempo total. */
const sizeText = (w) => (metersIn(w) ? kmText(metersIn(w)) : fmt(totalOf(buildPhases(w))));
const minutes = (w) => `${Math.round(totalOf(buildPhases(w, { pace: pace() })) / 60)} min`;
const aboutTime = (w) => `cerca de ${minutes(w)}`;

function summary(w) {
  if (metersIn(w)) return `Correr ${kmText(metersIn(w))}, ${aboutTime(w)} com aquecimento e caminhada final`;
  const seq = w.blocks.map((b) => `${TYPES[b.type].toLowerCase()} ${fmt(b.dur)}`).join(', ');
  return `${w.repeats > 1 ? `${w.repeats} vezes: ` : ''}${seq}`;
}

function show(id) {
  for (const s of ['home', 'picker', 'distance', 'extra', 'manual', 'planner', 'editor', 'calendar', 'day', 'programs', 'program', 'progedit', 'log', 'settings', 'player']) $(s).hidden = s !== id;
  document.body.classList.toggle('tabbed', ['home', 'log', 'settings'].includes(id));
  document.querySelectorAll('#tabs button').forEach((b) => { if (b.dataset.go === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  scrollTo(0, 0);
  showMini();
  tint();
}
/** A barra do navegador acompanha a cor do alto da tela. */
function tint() {
  const player = $('player');
  const css = getComputedStyle(player);
  document.querySelector('meta[name=theme-color]').content = player.hidden ? '#7fa0dc' : css.getPropertyValue(player.classList.contains('dark') ? '--f' : '--c').trim() || '#7fa0dc';
}

/** Item criado com a conta aberta fica marcado como dela, mesmo antes de ser enviado. */
const loose = (i) => !i.sample && !ownerOf(i);
const owned = (list) => (account ? list.map((i) => (loose(i) ? { ...i, by: account.uid } : i)) : list);
/** Volta aos exemplos do app. Não ficam gravados: assim dão lugar aos treinos de uma cópia restaurada. */
const resetWorkouts = () => { workouts = placeWorkouts(samples()); localStorage.removeItem('treinos'); return true; };
const saveWorkouts = () => { workouts = owned(placeWorkouts(workouts)); return save('treinos', workouts); };
/** Marca a mudança, para a conta receber e os outros aparelhos saberem qual é a mais nova. */
const changed = ({ sample, ...w }) => ({ ...w, at: Date.now(), dirty: true });
let openMenu = null; // id do treino com as opções abertas

function duplicate(w) {
  const { pin, ...rest } = cleanWorkout(w);
  const at = workouts.findIndex((x) => x.id === w.id);
  const next = workouts[at + 1];
  const copy = changed({ ...rest, id: newId(), name: copyName(w.name, workouts.map((x) => x.name)), pos: next ? (w.pos + next.pos) / 2 : w.pos + 1 });
  workouts.push(copy);
  saveWorkouts();
  renderHome();
  sync();
  notice(`Treino “${copy.name}” criado.`, 'Editar', () => openEditor(copy));
}

function removeWorkout(w) {
  const gone = workouts.find((x) => x.id === w.id);
  if (!gone) { renderHome(); return; }
  workouts = workouts.filter((x) => x !== gone);
  saveWorkouts();
  const owner = gone.up ?? account?.uid;
  if (owner) forget('workouts', gone.id, owner);
  renderHome();
  sync();
  notice(`Treino “${gone.name}” excluído.`, 'Desfazer', () => {
    const { up, ...again } = gone;
    removed = removed.filter((r) => r.id !== gone.id);
    save('apagados', removed);
    workouts.push(changed(again));
    saveWorkouts();
    renderHome();
    sync();
  });
}

function togglePin(w) {
  workouts = workouts.map((x) => {
    if (x.id !== w.id) return x;
    const { pin, ...rest } = x;
    return changed(pin ? rest : { ...rest, pin: true });
  });
  saveWorkouts();
  renderHome();
  sync();
}

/** Ações do treino: à vista no treino do topo e no menu Mais dos outros. */
function options(w, small) {
  const item = (name, run, className) => act(name, () => { openMenu = null; run(w); }, className);
  const box = acts(item('Editar', (x) => openEditor(x)), item('Duplicar', duplicate), item(w.pin ? 'Desafixar' : 'Fixar', togglePin), item('Excluir', removeWorkout, 'danger'));
  if (small) { box.hidden = openMenu !== w.id; box.id = `op-${w.id}`; }
  return box;
}

function moreButton(w, className) {
  const more = iconButton('mais', `Mais opções de ${w.name}`, `dots ${className}`);
  more.setAttribute('aria-expanded', openMenu === w.id);
  more.setAttribute('aria-controls', `op-${w.id}`);
  more.onclick = () => {
    openMenu = openMenu === w.id ? null : w.id;
    document.querySelectorAll('#list .acts').forEach((o) => { o.hidden = o.id !== `op-${openMenu}`; });
    document.querySelectorAll('#home [aria-expanded]').forEach((x) => x.setAttribute('aria-expanded', x === more && openMenu === w.id));
    if (openMenu) clearDock($(`op-${w.id}`));
  };
  return more;
}

/** Rola a tela se o menu aberto ficar atrás da barra de abas, do treino em andamento ou do aviso. */
function clearDock(menu) {
  const go = document.body.classList.contains('running') ? null : $('hero').querySelector('.start');
  const tops = [$('tabs'), $('mini'), $('notice'), ...(go && getComputedStyle(go).position === 'fixed' ? [go] : [])].map((x) => x.getBoundingClientRect()).filter((b) => b.height).map((b) => b.top);
  const over = menu.getBoundingClientRect().bottom + 12 - Math.min(innerHeight, ...tops);
  if (over > 0) scrollBy({ top: over });
}

function renderPicker() {
  $('models').replaceChildren(...MODELS.map((m) => {
    const phases = buildPhases(m);
    const bar = el('div', { className: 'strip' });
    strip(bar, phases);
    const { about, ...w } = m;
    return el('li', {}, el('button', { className: 'model', onclick: () => openEditor({ ...structuredClone(w), id: newId() }, true) },
      el('span', { className: 'head' }, el('b', { textContent: m.name }), el('span', { className: 'num', textContent: fmt(totalOf(phases)) })),
      el('span', { className: 'about', textContent: about }), bar));
  }));
  show('picker');
}

const ABOUT = { aquecer: 'Caminhada leve', correr: 'Ritmo de conversa', caminhar: 'Recupere o fôlego', tiro: 'Bem rápido', desaquecer: 'Volte à calma' };
/** Lista dos blocos do treino, na ordem. */
function sequence(w) {
  const all = [...(w.warmup ? [B('aquecer', w.warmup)] : []), ...w.blocks, ...(w.cooldown ? [B('desaquecer', w.cooldown)] : [])];
  return el('section', { className: 'seq card' },
    el('div', { className: 'seq-head' }, el('b', { textContent: 'Sequência' }), ...(w.repeats > 1 ? [el('span', { textContent: `${w.repeats} voltas` })] : [])),
    el('ul', {}, ...all.map((b) => {
      const li = el('li', {}, el('span', {}, el('b', { textContent: TYPES[b.type] }), el('small', { textContent: ABOUT[b.type] })), el('span', { className: 'num', textContent: b.m ? kmText(b.m) : fmt(b.dur) }));
      li.dataset.phase = b.type;
      return li;
    })));
}
/** Dia de hoje e uma etiqueta, acima do nome do treino. */
const heroTop = (tag) => el('p', { className: 'when' }, new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'short' }).replace('.', ''), ...(tag ? [el('span', { textContent: tag })] : []));
const startButton = (name, onclick) => el('button', { className: 'btn go start', onclick }, icon(ICONS[name] ?? 'vai'), name);
/** Com o GPS desligado, avisa antes do treino e leva ao ajuste. */
const gpsOff = () => (prefs.gps ? [] : [el('button', { onclick: () => screens.settings() }, icon('ajustes'), 'GPS desligado')]);

/** O primeiro da lista, fixado ou não, ganha o topo da tela. */
function heroCard(w, today) {
  const inProgram = today?.program;
  return [
    heroTop(inProgram ? (inProgram.plan ? 'Plano' : 'Programa') : today ? 'Na agenda' : w.pin ? 'Fixado' : ''),
    el('h2', { textContent: w.name }),
    el('p', { className: 'sum', textContent: `${inProgram ? `${stepText(today.next)}. ` : ''}${summary(w)}` }),
    ...(today?.after ? [el('p', { className: 'sum', textContent: today.after })] : []),
    el('p', { className: 'meta' }, icon('relogio'), sizeText(w), ...gpsOff()),
    inProgram ? acts(act('Editar', () => editSession(inProgram.id, w, renderHome)), ...planActs(inProgram)) : options(w),
    sequence(w),
    startButton('Começar', (e) => begin(w, e.currentTarget)),
  ];
}
const planActs = (p) => [act(p.plan ? 'Plano' : 'Programa', () => openProgram(p.id)), ...(p.plan ? [act('Treino extra', () => $('extra-row').click())] : [])];

function smallCard(w) {
  const phases = buildPhases(w);
  const bar = el('div', { className: 'strip' });
  strip(bar, phases);
  const sub = [metersIn(w) ? minutes(w) : w.repeats > 1 ? `${w.repeats} voltas` : '1 volta', ...(w.pin ? ['fixado'] : [])].join(', ');
  return el('li', {},
    el('div', { className: 'head' },
      el('div', {}, el('b', { textContent: w.name }), el('small', { textContent: sub })),
      el('span', { className: 'num', textContent: sizeText(w) }),
      iconButton('play', `Começar ${w.name}`, 'light', (e) => begin(w, e.currentTarget)),
      moreButton(w, '')),
    bar,
    options(w, true));
}

function renderList() {
  const plan = followedPlan();
  renderAsk(plan);
  $('extra-text').textContent = followed() ? 'Corrida livre ou um treino salvo, além do plano' : 'Corrida livre: só começar e finalizar';
  $('extra-name').textContent = followed() ? 'Treino extra' : 'Correr sem plano';
  const today = plan || ranToday() ? null : planOf(new Date());
  // O treino de hoje, se houver, vai para o cartão grande.
  const order = pinnedFirst(workouts);
  const first = today ?? (order[0] && { w: order[0] });
  const rest = plan ? order : order.filter((w) => w !== first?.w);
  $('empty').hidden = workouts.length > 0 || !!plan;
  $('hero').replaceChildren(...(plan ? planHero(plan) : first ? heroCard(first.w, today) : []));
  renderProgramRow();
  $('extra-row').hidden = !!plan; // quem segue um plano tem o botão no topo
  $('list').replaceChildren(...rest.map(smallCard));
}

function renderHome() {
  renderList();
  const s = run ? null : savedSession();
  $('resume').hidden = !s;
  dress($('resume-no'), 'Descartar');
  if (s) {
    $('resume-text').textContent = s.ended ? `Falta finalizar o treino “${s.w.name}”. Ele tem ${fmt(sum(addSpan(openEnded(s.phases), s.mark, s.until, { ...s.done })))}.`
      : 'Você tem um treino em andamento.';
    $('resume-end').hidden = !s.ended;
    $('resume-yes').hidden = s.old; // horas depois, continuar somaria o tempo em que o app ficou fechado
  }
  weekShift = 0;
  refresh();
  show('home');
}

/* ---------- Semana e calendário ----------
   Os dois usam os mesmos símbolos. As contas ficam em calendar.js. */
const LETTERS = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'];
const MARKS = { done: 'ok', missed: 'fecha', extra: 'novo' };
const KINDS = { todo: 'treino do plano', done: 'treino feito', missed: 'treino não feito', extra: 'corrida fora do plano', agenda: 'treino da agenda' };
const mark = (kind) => el('i', { className: `mark ${kind}` }, ...(MARKS[kind] ? [icon(MARKS[kind])] : []));
const calendarDays = () => byDay(programs, prefs.program, logs.map((l) => ({ ...l, tag: tagOf(l) })), today());
/** Treino da agenda semanal num dia sem nada marcado, de hoje em diante. */
const agendaOn = (days, day) => (day < today() || days.has(day) ? null : planOf(asDate(day)));
const monday = (day) => addDays(day, -((weekday(day) + 6) % 7));

function dayButton(days, day, letter, onclick) {
  const kind = kindOf(days.get(day)) || (agendaOn(days, day) ? 'agenda' : '');
  const b = el('button', { type: 'button', className: day === today() ? 'today' : '', onclick },
    ...(letter ? [el('small', { textContent: letter })] : []), el('b', { textContent: +day.slice(8) }), mark(kind));
  b.setAttribute('aria-label', `${asDate(day).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}${day === today() ? ', hoje' : ''}${kind ? `, ${KINDS[kind]}` : ''}`);
  return b;
}

let weekShift = 0; // semanas de distância da atual
function renderWeek() {
  const days = calendarDays();
  const first = addDays(monday(today()), 7 * weekShift);
  const last = addDays(first, 6);
  const [from, to] = monthRange(days, today());
  const short = (day) => asDate(day).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
  $('week').replaceChildren(...LETTERS.map((letter, i) => dayButton(days, addDays(first, i), letter, () => openCalendar(addDays(first, i)))));
  $('week-name').replaceChildren(weekShift ? `${+first.slice(8)}${short(first) === short(last) ? '' : ` ${short(first)}`} a ${+last.slice(8)} ${short(last)}` : 'Esta semana', ...(weekShift ? [icon('desfaz')] : []));
  $('week-name').disabled = !weekShift;
  if (weekShift) $('week-name').setAttribute('aria-label', `${$('week-name').textContent}. Voltar para esta semana`); else $('week-name').removeAttribute('aria-label');
  $('week-prev').disabled = first <= `${from}-01`;
  $('week-next').disabled = last.slice(0, 7) > to || addDays(last, 1).slice(0, 7) > to;
}
const moveWeek = (by) => {
  if ($(by < 0 ? 'week-prev' : 'week-next').disabled) return;
  weekShift += by;
  renderWeek();
};
$('week-prev').onclick = () => moveWeek(-1);
$('week-next').onclick = () => moveWeek(1);
$('week-name').onclick = () => { weekShift = 0; renderWeek(); };
// Deslizar a faixa troca a semana. Perto da borda o gesto é do Safari, que volta a página.
let swipe = null;
$('week').addEventListener('touchstart', ({ touches }) => {
  const { clientX: x, clientY: y } = touches[0];
  swipe = touches.length === 1 && x > 24 && x < innerWidth - 24 ? { x, y } : null;
}, { passive: true });
$('week').addEventListener('touchend', ({ changedTouches }) => {
  if (!swipe) return;
  const dx = changedTouches[0].clientX - swipe.x;
  const dy = changedTouches[0].clientY - swipe.y;
  swipe = null;
  if (Math.abs(dx) > 40 && Math.abs(dx) > 1.5 * Math.abs(dy)) moveWeek(dx < 0 ? 1 : -1);
});
$('week').addEventListener('touchcancel', () => { swipe = null; });

let calMonth = '';
let calDay = ''; // dia escolhido, ou vazio num mês sem treinos
function openCalendar(day) {
  calDay = day;
  calMonth = day.slice(0, 7);
  renderCalendar();
  show('calendar');
}
$('open-calendar').onclick = () => openCalendar(today());
$('cal-back').onclick = () => renderHome();
const moveMonth = (by) => {
  calMonth = addMonths(calMonth, by);
  const first = [...calendarDays().keys()].filter((d) => d.startsWith(calMonth)).sort()[0];
  calDay = today().startsWith(calMonth) ? today() : first ?? '';
  renderCalendar();
};
$('cal-prev').onclick = () => moveMonth(-1);
$('cal-next').onclick = () => moveMonth(1);

function renderCalendar() {
  const days = calendarDays();
  const [from, to] = monthRange(days, today());
  const [y, m] = calMonth.split('-').map(Number);
  $('cal-month').textContent = monthName(y, m - 1);
  $('cal-prev').disabled = calMonth <= from;
  $('cal-next').disabled = calMonth >= to;
  renderMonthCount(countMonth(days, calMonth));
  const length = new Date(y, m, 0).getDate();
  $('cal-days').replaceChildren(...LETTERS.map((t) => el('b', { textContent: t })),
    ...Array.from({ length: (weekday(`${calMonth}-01`) + 6) % 7 }, () => el('span')),
    ...Array.from({ length }, (_, i) => {
      const day = `${calMonth}-${String(i + 1).padStart(2, '0')}`;
      const b = dayButton(days, day, '', () => {
        calDay = day;
        renderCalendar();
        $('cal-days').querySelector('[aria-pressed=true]').focus({ preventScroll: true });
        $('cal-day').scrollIntoView({ block: 'nearest' });
      });
      b.setAttribute('aria-pressed', day === calDay);
      return b;
    }));
  $('cal-day').replaceChildren(...(calDay ? dayCards(days, calDay) : []));
}

/** Os números do mês, que também explicam os símbolos. */
function renderMonthCount({ total, done, todo, missed, extra }) {
  const plan = followedPlan();
  const part = (kind, n, one, many = one) => el('p', {}, mark(kind), el('b', { textContent: n }), ` ${n === 1 ? one : many}`);
  const paused = plan?.plan.paused ? 'Plano pausado. Os próximos treinos voltam quando você retomar.' : '';
  const none = plan ? 'Nenhum treino do plano neste mês.' : 'Você não está seguindo um plano com datas.';
  $('cal-count').replaceChildren(
    ...(total ? [
      el('p', { className: 'total-month' }, el('b', { textContent: total }), ` ${total === 1 ? 'treino' : 'treinos'} do plano`),
      el('div', { className: 'parts' }, part('done', done, 'feito', 'feitos'), part('todo', todo, 'falta', 'faltam'), part('missed', missed, 'não feito', 'não feitos')),
    ] : [el('p', { textContent: paused || none })]),
    ...(total && paused ? [el('p', { textContent: paused })] : []),
    ...(extra ? [el('div', { className: 'parts' }, part('extra', extra, 'corrida fora do plano', 'corridas fora do plano'))] : []));
  $('cal-plan').hidden = !paused && !!(total || plan);
  dress($('cal-plan'), plan ? 'Plano' : 'Escolher plano');
}
$('cal-plan').onclick = () => { const p = followedPlan(); if (p) openProgram(p.id); else renderPrograms(); };

/** Um cartão por treino do dia escolhido, com o que dá para fazer. */
function dayCards(days, day) {
  const here = () => openCalendar(day);
  const title = cap(asDate(day).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })) + (day === today() ? ', hoje' : '');
  const card = (kind, state, name, text, ...buttons) => el('section', { className: 'card' },
    el('p', { className: 'state' }, ...(kind ? [mark(kind)] : []), state), el('h2', { textContent: name }),
    ...(text ? [el('p', { textContent: text })] : []), ...(buttons.length ? [acts(...buttons)] : []));
  const sizeOf = (w) => (metersIn(w) ? sizeText(w) : minutes(w));
  const start = (w) => act('Começar', (e) => begin(w, e.currentTarget), 'main');
  const plan = (name) => act(name, () => openDay(asDate(day), here), '', `${name} o treino de ${dayName(weekday(day))}`);
  const cards = (days.get(day) ?? []).map(({ kind, item, program, at, log, of }) => {
    if (log) {
      const meters = loggedMeters(log);
      const text = [fmt(sum(log.done)), ...(meters ? [`${fmtKm(meters)} km`] : []), ...(log.manual ? ['anotado à mão'] : [])].join(', ');
      const when = of ? `. Treino de ${dayText(of)}` : item && stamp(at) !== day ? ` em ${dayText(stamp(at))}` : '';
      return card(kind, `${kind === 'extra' ? 'Fora do plano' : 'Feito'}${when}`, item?.name ?? log.name, text, act('Registro', () => openRun(log), '', 'Ver no Registro'));
    }
    const mine = (time) => () => { markSession(program.id, item.id, time); renderCalendar(); sync(); };
    if (kind === 'done') return card(kind, `Feito${stamp(at) === day ? '' : ` em ${dayText(stamp(at))}`}`, item.name, sizeOf(item), act('Desmarcar', mine(0)));
    // O treino de hoje pode vir encurtado, como no cartão da tela Treinos.
    const w = day === today() ? playable(program, item) : item;
    return card(kind, kind === 'todo' ? 'Do plano' : 'Não feito', w.name, sizeOf(w), start(playable(program, item)),
      ...(program.plan.ended ? [] : [act('Editar', () => editSession(program.id, item, here))]),
      ...(kind === 'missed' ? [act('Feito', mine(markTime(item, Date.now())), '', 'Marcar como feito')] : []));
  });
  const agenda = agendaOn(days, day);
  if (agenda) cards.push(card('agenda', 'Da agenda', agenda.w.name, sizeOf(agenda.w), start(agenda.w), plan('Trocar')));
  if (!cards.length) cards.push(day < today() ? card('', 'Dia livre', 'Nenhum treino') : card('', 'Dia livre', 'Nenhum treino', '', plan('Planejar')));
  return [el('h2', { className: 'day-title', textContent: title }), ...cards];
}

function renderSaved() {
  $('month-where').textContent = !account ? 'Salvo só neste aparelho. Entre na conta em Ajustes'
    : unsent(account.uid) ? 'Falta enviar para a sua conta' : 'Tudo salvo na sua conta';
}

/* ---------- Agenda e programas ----------
   Agenda: prefs.days liga cada dia da semana (0 a 6) a um treino montado ou ao programa seguido.
   Programa: { id, name, weeks: [{ items: [treino] }], done: { treino: hora } }. O próximo treino é
   sempre o primeiro ainda não feito, então faltar um dia não pula nada. */
const FROM_PROGRAM = 'programa'; // valor de prefs.days que pede o próximo treino do programa
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];
const dayName = (n) => new Date(2023, 0, 1 + n).toLocaleDateString('pt-BR', { weekday: 'long' }); // 1/1/2023 foi domingo
const cleanDays = (d) => Object.fromEntries(WEEKDAYS.filter((n) => typeof d?.[n] === 'string' && d[n]).map((n) => [n, d[n].slice(0, 64)]));

let programs = placeWorkouts(load('programas', []).filter(validProgram));
const savePrograms = () => { programs = owned(placeWorkouts(programs)); return save('programas', programs); };
const followed = () => programs.find((p) => p.id === prefs.program);
const ranToday = () => { const d = new Date().toDateString(); return logs.some((i) => new Date(i.start).toDateString() === d); };
const stepText = ({ week, place, of }) => `Semana ${week}, treino ${place} de ${of}`;
/** O treino do programa pronto para começar: ao finalizar, ele mesmo se marca como feito. */
const playable = (p, item) => ({ ...(p.plan ? safeItem(p, item, logs, stamp(Date.now())) : item), program: p.id, session: item.id });

/** O que está planejado para um dia: { w, program?, next? } ou null. O plano por objetivo vem antes da agenda. */
function planOf(date) {
  const plan = followedPlan();
  const s = plan && isActive(plan) && sessionOn(plan, stamp(date));
  if (s) return { w: s.item, program: plan };
  const v = prefs.days?.[date.getDay()];
  if (v !== FROM_PROGRAM) { const w = workouts.find((x) => x.id === v); return w ? { w } : null; }
  const program = followed();
  const next = program && !program.plan && progress(program).next;
  return next ? { w: playable(program, next.item), program, next } : null;
}

function setDay(day, value) {
  const { [day]: old, ...days } = prefs.days ?? {};
  changePrefs({ days: value ? { ...days, [day]: value } : days });
  sync();
}

function openDay(date, from) {
  $('day-back').onclick = from;
  const day = date.getDay();
  const planned = followedPlan() && planOf(date);
  $('day-plan').hidden = !planned?.program;
  if (planned?.program) $('day-plan').textContent = `Neste dia o seu plano tem: ${planned.w.name}. Ele vem antes do treino da agenda.`;
  $('day-name').textContent = cap(dayName(day));
  const program = followedPlan() ? null : followed();
  const now = prefs.days?.[day] ?? '';
  const known = now === FROM_PROGRAM ? !!program : workouts.some((w) => w.id === now);
  const choice = (value, title, sub) => {
    const on = value === (known ? now : '');
    const b = el('button', { onclick: () => { setDay(day, value); from(); } },
      el('span', {}, el('b', { textContent: title }), ...(sub ? [el('small', { textContent: sub })] : [])), ...(on ? [icon('ok')] : []));
    b.setAttribute('aria-pressed', on);
    return el('li', {}, b);
  };
  const next = program && progress(program).next;
  $('day-list').replaceChildren(
    choice('', 'Descanso', 'Nenhum treino neste dia'),
    ...(program ? [choice(FROM_PROGRAM, 'Próximo treino do programa', next ? `${program.name}. ${stepText(next)}` : `${program.name}, concluído`)] : []),
    ...pinnedFirst(workouts).map((w) => choice(w.id, w.name, sizeText(w))));
  show('day');
}

const changeProgram = (id, change) => {
  programs = programs.map((p) => (p.id === id ? changed({ ...p, ...change(p) }) : p));
  savePrograms();
};
function markSession(id, session, at) {
  const old = programs.find((p) => p.id === id)?.done[session];
  tagLog(at || old, at ? 'plano' : 'extra');
  changeProgram(id, ({ done: { [session]: old, ...done } }) => ({ done: at ? { ...done, [session]: at } : done }));
}

function renderProgramRow() {
  const p = followed();
  const s = p && progress(p);
  if (p?.plan) {
    $('prog-row').replaceChildren(el('span', {}, el('b', { textContent: p.name }), el('small', { textContent: planState(p) })), icon('vai'));
    return;
  }
  $('prog-row').replaceChildren(
    el('span', {}, el('b', { textContent: p ? p.name : 'Planos de corrida' }),
      el('small', { textContent: !p ? 'Escolha um objetivo e receba o treino de cada dia' : s.next ? `${stepText(s.next)}. ${s.count} de ${s.total} feitos` : 'Programa concluído' })),
    icon('vai'));
}
$('prog-row').onclick = () => { if (followed()) openProgram(prefs.program); else renderPrograms(); };

const weeksText = (p) => `${p.weeks.length} ${p.weeks.length === 1 ? 'semana' : 'semanas'}`;
function renderPrograms() {
  const card = (name, sub, about, onclick) => el('li', {}, el('button', { className: 'model', onclick },
    el('span', { className: 'head' }, el('b', { textContent: name }), el('span', { className: 'num', textContent: sub })), el('span', { className: 'about', textContent: about })));
  $('prog-mine').replaceChildren(...programs.map((p) => {
    const s = progress(p);
    return card(p.name, `${s.count}/${s.total}`, p.plan ? planState(p) : `${weeksText(p)}${p.id === prefs.program ? ', seguindo agora' : ''}`, () => openProgram(p.id));
  }));
  $('goals').replaceChildren(...GOALS.map((g) => card(g.name, rangeText(g), g.about, () => openPlanner(g))));
  $('prog-models').replaceChildren(...PROGRAMS.map((m) => card(m.name, `${m.weeks.length} sem`, m.about, () => addProgram(fromModel(m, newId)))));
  show('programs');
}
$('progs-back').onclick = () => renderHome();
const rangeText = (g) => `${Math.min(...g.starts.map((x) => x.min))} a ${g.max} sem`;
$('prog-blank').onclick = () => editProgram(null);

function addProgram(p) {
  programs.push(changed({ ...p, pos: (programs.at(-1)?.pos ?? 0) + 1 }));
  savePrograms();
  openProgram(p.id);
  sync();
}

let shown = null; // programa aberto
let openSession = null; // treino que acabou de ser editado, para a tela voltar nele
function openProgram(id, focus = null) {
  shown = id;
  openSession = focus;
  dress($('prog-del'), 'Excluir');
  dress($('plan-end'), 'Encerrar', 'Encerrar plano');
  renderProgram();
  show('program');
  if (focus) $('prog-weeks').querySelector(`[data-session="${focus}"]`)?.scrollIntoView({ block: 'center' });
}

function renderProgram() {
  const p = programs.find((x) => x.id === shown);
  if (!p) { renderPrograms(); return; }
  const s = progress(p);
  const on = p.id === prefs.program;
  $('prog-name').textContent = p.name;
  $('prog-count').textContent = `${s.count} de ${s.total} treinos feitos em ${weeksText(p)}`;
  $('prog-bar').value = s.count / s.total;
  dress($('prog-follow'), on ? 'Parar' : 'Seguir', on ? 'Parar de seguir' : 'Seguir este programa');
  $('prog-days-box').hidden = !on || !!p.plan;
  $('prog-follow').hidden = $('prog-edit').hidden = $('prog-copy').hidden = !!p.plan;
  $('plan-pause').hidden = $('plan-days').hidden = $('plan-end').hidden = !p.plan || !!p.plan.ended || isFinished(p);
  if (p.plan) {
    $('prog-count').textContent = planState(p);
    dress($('plan-pause'), p.plan.paused ? 'Retomar' : 'Pausar', p.plan.paused ? 'Retomar plano' : 'Pausar plano');
    $('plan-days').disabled = !!p.plan.paused;
  }
  $('prog-days').replaceChildren(...WEEKDAYS.map((n) => {
    const active = prefs.days?.[n] === FROM_PROGRAM;
    const b = el('button', { textContent: dayName(n)[0].toUpperCase(), onclick: () => { setDay(n, active ? '' : FROM_PROGRAM); renderProgram(); } });
    b.setAttribute('aria-label', cap(dayName(n)));
    b.setAttribute('aria-pressed', active);
    return b;
  }));
  $('prog-weeks').replaceChildren(...p.weeks.flatMap(({ items }, i) => {
    const title = el(p.plan ? 'summary' : 'h2', {}, `Semana ${i + 1}`, el('small', { textContent: `${items.some((x) => x.kind === 'volta') ? 'volta leve, ' : ''}${items.filter((x) => p.done[x.id]).length} de ${items.length}` }));
    const canEdit = !p.plan?.ended;
    const list = items.map((item) => {
      const done = !!p.done[item.id];
      const next = item === s.next?.item;
      const phases = buildPhases(item);
      const bar = el('div', { className: 'strip' });
      strip(bar, phases);
      const missed = isMissed(p, item, today());
      const state = done ? '' : missed ? '. Não feito' : item.away ? '. Plano pausado' : item.skip ? '. Descanso' : '';
      const when = item.day ? el('small', { textContent: `${dayText(item.day)}${item.orig ? ', editado' : ''}${state}` }) : '';
      const box = el('details', { className: `card session${done ? ' done' : missed ? ' missed' : next ? ' next' : item.skip ? ' skip' : ''}`, open: item.id === openSession || (next && !openSession) },
        el('summary', {}, el('i', {}, ...(done || missed ? [icon(done ? 'ok' : 'fecha')] : [])),
          el('span', {}, el('b', { textContent: item.name }), when), el('span', { className: 'num', textContent: p.plan ? minutes(item) : sizeText(item) })),
        el('div', { className: 'more' }, bar, el('p', { textContent: summary(item) }),
          ...(item.orig ? [el('p', { textContent: `Editado por você. O plano previa: ${lower(summary(original(item)))}. ${done ? '' : overText(p, item)}` })] : []),
          acts(act('Começar', (e) => begin(playable(p, item), e.currentTarget), 'main'),
            ...(done || !canEdit ? [] : [act('Editar', () => editSession(p.id, item))]),
            act(done ? 'Desmarcar' : 'Feito', () => { markSession(p.id, item.id, done ? 0 : markTime(item, Date.now())); renderProgram(); sync(); }, '', done ? '' : 'Marcar como feito'))));
      box.dataset.session = item.id;
      return box;
    });
    if (!p.plan) return [title, ...list];
    // Num plano longo, só ficam abertas a semana em curso e a seguinte.
    const open = i === s.next?.week - 1 || i === s.next?.week || items.some((x) => x.id === openSession);
    return [el('details', { className: 'week', open }, title, ...list)];
  }));
}
$('prog-back').onclick = () => renderPrograms();
$('prog-follow').onclick = () => {
  const stop = shown === prefs.program;
  const old = followedPlan();
  if (!stop && old && isActive(old)) {
    if ($('prog-follow').textContent !== 'Encerrar o plano atual?') { dress($('prog-follow'), 'Encerrar o plano atual?'); return; }
  }
  if (!stop && old) endPlan(old);
  // Parou de seguir: os dias do programa voltam a ser de descanso.
  changePrefs({ program: stop ? '' : shown, ...(stop && { days: Object.fromEntries(Object.entries(prefs.days ?? {}).filter(([, v]) => v !== FROM_PROGRAM)) }) });
  renderProgram();
  sync();
};
$('prog-edit').onclick = () => editProgram(programs.find((p) => p.id === shown));
$('prog-copy').onclick = () => {
  const p = programs.find((x) => x.id === shown);
  addProgram({ ...fromModel({ name: copyName(p.name, programs.map((x) => x.name)), weeks: p.weeks.map((w) => w.items) }, newId) });
};
$('prog-del').onclick = () => {
  if ($('prog-del').textContent === 'Excluir') { dress($('prog-del'), 'Excluir mesmo?'); return; }
  const gone = programs.find((p) => p.id === shown);
  programs = programs.filter((p) => p !== gone);
  savePrograms();
  const owner = gone.up ?? account?.uid;
  if (owner) forget('programs', gone.id, owner);
  renderPrograms();
  sync();
};

/* ---------- Planos por objetivo ----------
   Um plano é um programa com datas (plans.js). O seguido é prefs.program, como nos programas. */
const followedPlan = () => { const p = followed(); return p?.plan && !p.plan.ended ? p : null; };
const today = () => stamp(Date.now());
/** Ritmo de costume, em segundos por km. */
const pace = () => usualPace(logs, Date.now());
const asDate = (day) => new Date(`${day}T12:00:00`);
const dayText = (day) => asDate(day).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '');
const longDay = (day) => (day === today() ? 'hoje' : day === addDays(today(), 1) ? 'amanhã' : asDate(day).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }));
const endPlan = (p) => { if (!p.plan.ended) changeProgram(p.id, () => ({ plan: { ...p.plan, ended: Date.now() } })); };

function planState(p) {
  const { count, due, pct } = score(p, today());
  if (p.plan.ended) return `Encerrado, ${count === 1 ? '1 treino feito' : `${count} treinos feitos`}`;
  if (isFinished(p)) return `Concluído, ${count} de ${due} feitos`;
  const sofar = due ? `Fez ${count} de ${due} previstos até hoje, ${pct}%` : `Começa ${longDay(p.plan.start)}`;
  return p.plan.paused ? `Pausado. ${sofar}` : `${sofar}. Termina em ${asDate(endDay(p)).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })}`;
}

const nextText = (p) => { const s = nextAfter(p, today()); return s ? `Depois: ${s.item.name}, ${longDay(s.item.day)}` : 'É o último treino do plano'; };

/** Cartão grande de quem segue um plano: treino de hoje, descanso, pausa ou conclusão. */
function planHero(p) {
  const title = (textContent) => el('h2', { textContent });
  const text = (textContent) => el('p', { className: 'sum', textContent });
  const card = (name, about, ...go) => [heroTop(p.name), title(name), text(about), acts(...planActs(p)), ...go];
  if (isFinished(p)) {
    const m = logs.filter((l) => stamp(l.start) >= p.plan.start).reduce((a, l) => a + loggedMeters(l), 0);
    const after = goalAfter(p.plan.goal);
    return card('Plano concluído', `${p.name}: ${countText(score(p, today()).count)}${m ? `, ${fmtKm(m)} km no total` : ''}.${after ? ` O próximo objetivo é ${after.name}.` : ''}`,
      startButton(after ? `Planejar ${after.name}` : 'Ver planos', () => (after ? openPlanner(after) : renderPrograms())));
  }
  if (p.plan.paused) return card('Plano pausado', 'Ao retomar, o app ajusta os treinos aos dias parados.', startButton('Retomar', () => pausePlan(p)));
  if (['back', 'restart'].includes(late(p, logs, today())?.kind)) return card('Bom ter você de volta', 'Ajuste o plano no cartão acima para ver o próximo treino.');
  const now = sessionOn(p, today());
  if (now) {
    const { items } = p.weeks[now.week];
    const w = playable(p, now.item);
    const cut = metersIn(now.item) - metersIn(w);
    return heroCard(w, {
      program: p, next: { week: now.week + 1, place: items.indexOf(now.item) + 1, of: items.length },
      after: `${overText(p, w)}${cut > 0 ? `Encurtado de ${kmText(metersIn(now.item))}, para não subir demais de uma vez. ` : ''}${nextText(p)}`,
    });
  }
  const ran = Object.values(p.done).some((at) => stamp(at) === today());
  return card(ran ? 'Treino de hoje feito' : 'Hoje é descanso', nextText(p));
}

let pending = load('pergunta', null); // treino incompleto do plano, à espera de resposta
/** Cartão com o que o plano precisa saber: treino incompleto, dia perdido ou volta de uma parada. */
function renderAsk(p) {
  const box = $('ask');
  const fill = (title, text, buttons) => {
    box.hidden = false;
    box.replaceChildren(el('h2', { textContent: title }), el('p', { textContent: text }), el('div', { className: 'row' }, ...buttons.map(([textContent, run], i) => el('button', {
      className: `btn${i ? '' : ' light'}`, textContent, onclick: () => { run(); renderHome(); sync(); },
    }))));
  };
  box.hidden = true;
  const asked = pending && programs.find((x) => x.id === pending.program);
  const stale = pending?.extra && asked?.done[pending.session];
  if (pending && (!asked || stale)) { pending = null; localStorage.removeItem('pergunta'); }
  if (pending) {
    const { session, at, name, missing, extra } = pending;
    const answer = (yes) => () => { if (yes) markSession(asked.id, session, at); else tagLog(at, 'extra'); pending = null; localStorage.removeItem('pergunta'); };
    if (extra) {
      const own = stamp(at) === today() ? 'treino de hoje' : `treino de ${dayText(stamp(at))}`;
      fill(`Conta como o ${own} ou foi a mais?`, `Você fez “${name}”, e o plano tem ${extra} no mesmo dia.`, [['Foi a mais', answer(false)], [`Conta como o ${own}`, answer(true)]]);
      return;
    }
    fill('Esse treino conta como feito?', `${name}${missing ? `: faltaram ${fmtKm(missing)} km, pela medida do GPS.` : ' terminou antes do fim.'}`, [['Contar como feito', answer(true)], ['Não contar', answer(false)]]);
    return;
  }
  const l = p && late(p, logs, today());
  if (!l) {
    const r = p && restAdvice(p, logs, today());
    if (!r || load('descanso', '') === r.log.id) return;
    const { item, free, log } = r;
    const seen = (fn) => () => { save('descanso', log.id); if (fn) changeProgram(p.id, fn); };
    const when = longDay(item.day);
    fill('Que tal descansar?', `Seu treino extra durou ${longTime(sum(log.done)).join(' ').replace(' no total', '')}. ${cap(when)} o plano tem ${item.name}. Descansar ou fazer mais leve ajuda a evitar lesão.`, [
      free ? [`Passar para ${dayText(free)}`, seen((x) => moveItem(x, item.id, free))] : ['Descansar', seen((x) => skipItems(x, [item.id]))],
      ['Fazer pela metade', seen((x) => editItem(x, item.id, lighter(item)))],
      ['Manter como está', seen()],
    ]);
    return;
  }
  const change = (fn) => () => changeProgram(p.id, fn);
  const did = (item) => ['Marcar como feito', () => markSession(p.id, item.id, markTime(item, Date.now()))];
  const next = l.kind === 'back' && comeBack(p, l, logs, today(), newId, pace());
  if (l.kind === 'move') {
    fill(l.item.away ? 'Um treino ficou na pausa' : 'Você perdeu um treino', `${l.item.name}, de ${longDay(l.item.day)}. Quer passar para outro dia livre da semana?`,
      [...l.free.map((day) => [cap(day === today() ? 'hoje' : dayText(day)), change((x) => moveItem(x, l.item.id, day))]), did(l.item), ['Seguir sem ele', change((x) => skipItems(x, [l.item.id]))]]);
  } else if (l.kind === 'drop') {
    const one = l.items.length === 1;
    fill(one ? 'Você perdeu um treino' : `Você perdeu ${l.items.length} treinos`, `${one ? 'Ele não cabe' : 'Eles não cabem'} mais na semana. O plano segue sem somar distância nos próximos dias.`,
      [[one ? 'Seguir sem ele' : 'Seguir sem eles', change((x) => skipItems(x, l.items.map((i) => i.id)))], ...(one ? [did(l.items[0])] : [])]);
  } else if (next) {
    const end = asDate(endDay({ ...p, ...next })).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });
    fill(`Você ficou ${l.idle} dias parado`, `A volta começa mais leve${l.again ? ', com duas semanas reduzidas' : ', com uma semana reduzida'}. O plano passa a terminar em ${end}.`,
      [['Ajustar o plano', change(() => next)], ['Pausar', () => pausePlan(p)]]);
  } else {
    fill(`Você ficou ${l.idle} dias parado`, 'Depois de tanto tempo, é melhor refazer o plano a partir do que você corre hoje.',
      [['Refazer o plano', () => setTimeout(() => openPlanner(goalOf(p.plan.goal), true))], ['Encerrar', () => endPlan(p)]]);
  }
}

function pausePlan(p) {
  const { paused, ...plan } = p.plan;
  changeProgram(p.id, (x) => (paused ? resume(x, today()) : { plan: { ...plan, paused: Date.now() } }));
  if (!$('program').hidden) renderProgram(); else renderHome();
  sync();
}
$('plan-pause').onclick = () => pausePlan(programs.find((x) => x.id === shown));
$('plan-days').onclick = () => {
  const p = programs.find((x) => x.id === shown);
  wiz = { mode: 'days', step: 'days', goal: goalOf(p.plan.goal), days: [...p.plan.days], long: p.plan.long, id: p.id };
  renderPlanner();
  show('planner');
};
$('plan-end').onclick = () => {
  if ($('plan-end').textContent === 'Encerrar') { dress($('plan-end'), 'Encerrar mesmo?'); return; }
  endPlan(programs.find((x) => x.id === shown));
  renderProgram();
  sync();
};

/* Criar um plano: ponto de partida, semanas, dias e prévia. */
let wiz; // { mode, step, goal, start, first, weeks, days, long }
const STEPS = ['start', 'weeks', 'days', 'preview'];
function openPlanner(goal, again = false) {
  wiz = { mode: again && !goal.steps ? 'again' : 'new', step: 'start', goal, start: 0, first: again && !goal.steps ? Math.max(2000, Math.floor(goal.first / 1000) * 500) : undefined, days: [2, 4, 0], long: 0 };
  renderPlanner();
  show('planner');
}
/** Semanas permitidas para o ponto de partida. */
function weekRange() {
  const { goal, start, first } = wiz;
  const min = first ? Math.max(goal.starts[0].min, minWeeks(goal, first)) : goal.starts[start].min;
  return { min, max: Math.max(goal.max, min + 2) };
}
const chip = (textContent, on, onclick, label) => {
  const b = el('button', { type: 'button', textContent, onclick });
  b.setAttribute('aria-pressed', on);
  if (label) b.setAttribute('aria-label', label);
  return b;
};
const pick = (title, sub, onclick) => el('li', {}, el('button', { onclick }, el('span', {}, el('b', { textContent: title }), ...(sub ? [el('small', { textContent: sub })] : [])), icon('vai')));

function renderPlanner() {
  const { goal, step, mode } = wiz;
  const n = STEPS.indexOf(step) + 1;
  $('pl-title').textContent = mode === 'days' ? 'Mudar dias' : goal.name;
  $('pl-step').hidden = $('pl-bar').hidden = mode === 'days';
  $('pl-step').textContent = `Passo ${n} de ${STEPS.length}`;
  $('pl-bar').value = n / STEPS.length;
  $('pl-body').replaceChildren(...{ start: stepStart, weeks: stepWeeks, days: stepDays, preview: stepPreview }[step]());
}
const goStep = (step) => { wiz.step = step; renderPlanner(); scrollTo(0, 0); $('pl-title').focus({ preventScroll: true }); };
$('pl-back').onclick = () => {
  if (wiz.mode === 'days') { openProgram(wiz.id); return; }
  const i = STEPS.indexOf(wiz.step);
  if (i) goStep(STEPS[i - 1]); else renderPrograms();
};
const forward = (textContent, onclick, disabled = false) => el('button', { className: 'btn go', textContent, onclick, disabled });
const hint = (textContent) => el('p', { className: 'hint', textContent });

function stepStart() {
  const { goal } = wiz;
  const prev = goalBefore(goal.id);
  if (wiz.mode === 'again') {
    const far = prev && wiz.first < goal.first / 2;
    const add = (d) => () => { wiz.first = Math.min(goal.peak, Math.max(2000, wiz.first + d)); wiz.weeks = undefined; renderPlanner(); };
    const minus = iconText('−', 'Menos meio quilômetro', add(-500));
    const plus = iconText('+', 'Mais meio quilômetro', add(500));
    return [el('h2', { textContent: 'Quanto você corre hoje sem sofrer?' }), hint('Pode ser com caminhada no meio. Na dúvida, escolha menos.'),
      el('div', { className: 'line card' }, minus, el('output', { className: 'big num', textContent: kmText(wiz.first) }), plus),
      ...(far ? [hint(`Para ${goal.name}, isso leva pelo menos ${weekRange().min} semanas. Começar por ${prev.name} é mais curto.`), el('button', { className: 'btn', textContent: `Escolher ${prev.name}`, onclick: () => openPlanner(prev) })] : []),
      forward('Continuar', () => goStep('weeks'), weekRange().min > 40)];
  }
  return [el('h2', { textContent: 'De onde você parte?' }), el('ul', { className: 'cards choices' },
    ...goal.starts.map((x, i) => pick(x.text, `A partir de ${x.min} semanas`, () => { wiz.start = i; wiz.weeks = undefined; goStep('weeks'); })),
    prev ? pick('Ainda não consigo', `Comece por ${prev.name}`, () => openPlanner(prev))
      : pick('Ainda não consigo', 'Caminhe um pouco todo dia até chegar lá', () => { renderPrograms(); }))];
}
const iconText = (textContent, label, onclick) => { const b = el('button', { className: 'btn light round', textContent, onclick }); b.setAttribute('aria-label', label); return b; };

function stepWeeks() {
  const { min, max } = weekRange();
  wiz.weeks ??= min;
  const chips = el('div', { className: 'chips' }, ...Array.from({ length: max - min + 1 }, (_, i) => min + i).map((w) => chip(w, w === wiz.weeks, () => { wiz.weeks = w; renderPlanner(); }, `${w} semanas`)));
  return [el('h2', { textContent: 'Quantas semanas?' }), hint('Mais semanas deixam a subida mais suave.'), chips,
    hint(`Menos de ${min} semanas não aparece porque a distância subiria rápido demais.`), forward('Continuar', () => goStep('days'))];
}

function stepDays() {
  const { days, long } = wiz;
  const full = days.length >= 4;
  const toggle = (d) => () => {
    wiz.days = days.includes(d) ? days.filter((x) => x !== d) : full ? days : [...days, d];
    if (!wiz.days.includes(wiz.long)) wiz.long = WEEKDAYS.findLast((x) => wiz.days.includes(x));
    renderPlanner();
  };
  const ok = days.length >= 3;
  const busy = days.filter((d) => workouts.some((w) => w.id === prefs.days?.[d]));
  const say = !ok ? `Escolha mais ${3 - days.length === 1 ? '1 dia' : `${3 - days.length} dias`}.`
    : noRest(days) ? 'Há dias seguidos, sem descanso entre eles. Se puder, separe.' : 'Boa escolha: há descanso entre os treinos.';
  const status = hint(say);
  status.setAttribute('role', 'status');
  return [el('h2', { textContent: 'Em quais dias você treina?' }), hint('Escolha 3 ou 4 dias.'),
    el('div', { className: 'chips week' }, ...WEEKDAYS.map((d) => { const b = chip(dayName(d).slice(0, 3), days.includes(d), toggle(d), cap(dayName(d))); b.disabled = full && !days.includes(d); return b; })), status,
    ...(ok ? [el('h2', { textContent: 'E o treino longo?' }), el('div', { className: 'chips' }, ...WEEKDAYS.filter((d) => days.includes(d)).map((d) => chip(cap(dayName(d)), d === long, () => { wiz.long = d; renderPlanner(); })))] : []),
    ...(busy.length ? [hint(`Você já tem treino na agenda em ${busy.map(dayName).join(', ')}. O plano fica no lugar dele.`)] : []),
    wiz.mode === 'days' ? forward('Salvar dias', saveDays, !ok) : forward('Ver o plano', () => goStep('preview'), !ok)];
}
/** Tira da agenda os dias que passam a ser do plano. */
const freeDays = (days) => Object.fromEntries(Object.entries(prefs.days ?? {}).filter(([d, v]) => v !== FROM_PROGRAM && !days.includes(+d)));
function saveDays() {
  changeProgram(wiz.id, (p) => changeDays(p, wiz.days, wiz.long, today(), newId, pace()));
  changePrefs({ days: freeDays(wiz.days) });
  openProgram(wiz.id);
  sync();
}

function stepPreview() {
  const { goal, start, first, weeks, days, long } = wiz;
  const p = createPlan({ goal: goal.id, start, weeks, days, long, today: today(), first, pace: pace() }, newId);
  const old = followedPlan();
  const busy = old && !isFinished(old);
  const go = forward(busy ? 'Trocar de plano' : 'Começar plano', () => {
    if (busy && go.textContent !== 'Trocar mesmo?') { go.textContent = 'Trocar mesmo?'; return; }
    if (old && !isFinished(old)) endPlan(old);
    programs.push(changed({ ...p, pos: (programs.at(-1)?.pos ?? 0) + 1 }));
    savePrograms();
    changePrefs({ program: p.id, days: freeDays(days) });
    renderHome();
    sync();
    notice(`Plano criado. O primeiro treino é ${longDay(p.plan.start)}.`);
  });
  const row = (w, i) => {
    const items = w.items.map((s) => (metersIn(s) ? kmText(metersIn(s)).replace(' km', '') : null));
    const text = items.every(Boolean) ? `${items.join(' + ')} km` : [...new Set(w.items.map((s) => s.name))].join('. ');
    return el('li', {}, el('span', {}, el('b', { textContent: `Semana ${i + 1}` }), el('small', { textContent: dayText(w.items[0].day) })), el('span', { textContent: text }));
  };
  return [el('section', { className: 'card' }, el('h2', { textContent: `${weeks} semanas, ${days.length} dias por semana` }),
    el('p', { textContent: `De ${longDay(p.plan.start)} a ${longDay(endDay(p))}. Dias: ${inOrder(days, long).map(dayName).join(', ')}.` }),
    el('p', { textContent: 'Corra em um ritmo em que dê para conversar. Caminhar no meio também conta.' })),
  el('ol', { className: 'card weeks' }, ...p.weeks.map(row)),
  el('section', { className: 'card' }, el('h2', { textContent: 'Antes de começar' }),
    el('p', { textContent: 'O plano é geral e não substitui um médico. Se você tem algum problema de saúde, fale com um antes. Pare se sentir dor no peito, tontura ou uma dor que piora.' })),
  ...(busy ? [hint(`Você já segue o ${old.name}. Ele fica guardado como encerrado, e o seu Registro não muda.`)] : []), go];
}

const lower = (t) => t[0].toLowerCase() + t.slice(1);
/** Aviso de um treino editado que passa da distância indicada. Não impede de correr. */
function overText(p, item) {
  if (!p.plan || !item.orig || item.kind === 'final' || !metersIn(item)) return '';
  const most = Math.max(safeMeters(p, logs, today()), metersIn(original(item)));
  return metersIn(item) > most ? `Está acima do indicado, que é até ${kmText(most)}. ` : '';
}

/** Edita um treino do plano ou do programa, só naquele dia. `from` abre a tela que pediu a edição; sem ela, volta ao plano. */
function editSession(id, item, from = null) {
  const back = from ?? (() => openProgram(id, item.id));
  const store = (change, text) => {
    changeProgram(id, change);
    back();
    if (from === renderHome) notice(text);
    sync();
  };
  const p = programs.find((x) => x.id === id);
  const { orig } = p.weeks.flatMap((w) => w.items).find((x) => x.id === item.id) ?? {};
  const auto = item.name === autoName(item);
  openEditor(item, false, {
    back,
    auto,
    note: item.day ? `Treino de ${longDay(item.day)}. A mudança vale só para este dia.` : 'A mudança vale só para este treino do programa.',
    keep: (w) => store((x) => (x.plan ? editItem(x, item.id, w) : { weeks: x.weeks.map(({ items }) => ({ items: items.map((i) => (i.id === item.id ? { ...w, id: i.id, ...(auto && w.name === item.name && { name: autoName(w) }) } : i)) })) }), 'Treino do dia alterado.'),
    ...(orig && { reset: () => store((x) => resetItem(x, item.id), 'O treino voltou ao que o plano previa.') }),
  });
}

/* ---------- Editor de programa ---------- */
let plan; // cópia em edição
function editProgram(p) {
  plan = p ? structuredClone(cleanProgram(p)) : { id: newId(), name: '', weeks: [{ items: [] }], done: {} };
  $('pe-name').value = plan.name;
  $('pe-err').textContent = '';
  renderPlan();
  show('progedit');
}

/** Treinos que podem entrar em uma semana: os montados e os modelos. */
function sessionPicker(items, week) {
  const from = [...pinnedFirst(workouts), ...MODELS];
  const sel = el('select', { disabled: items.length >= MAX_SESSIONS }, el('option', { value: '', textContent: 'Adicionar treino' }),
    ...from.map((w, i) => el('option', { value: i, textContent: `${w.name}, ${sizeText(w)}` })));
  sel.setAttribute('aria-label', `Adicionar treino à semana ${week}`);
  sel.onchange = () => {
    const { pin, ...w } = cleanWorkout(from[+sel.value]);
    items.push({ ...structuredClone(w), id: newId() });
    renderPlan();
  };
  return sel;
}

function renderPlan() {
  const showPlan = () => { renderPlan(); show('progedit'); };
  $('pe-weeks').replaceChildren(...plan.weeks.map(({ items }, i) => el('section', { className: 'pe-week' },
    el('h2', { textContent: `Semana ${i + 1}` }),
    el('ul', { className: 'cards' }, ...items.map((item, k) => {
      const drop = iconButton('fecha', `Remover ${item.name} da semana ${i + 1}`, '', () => { items.splice(k, 1); renderPlan(); });
      return el('li', {},
        el('button', { textContent: item.name, onclick: () => openEditor(item, false, { back: showPlan, keep: (w) => { items[k] = w; showPlan(); } }) }),
        el('span', { className: 'num', textContent: sizeText(item) }), drop);
    })),
    sessionPicker(items, i + 1),
    acts(
      Object.assign(act('Repetir semana', () => {
        plan.weeks.splice(i + 1, 0, { items: items.map((x) => ({ ...structuredClone(x), id: newId() })) });
        renderPlan();
      }), { disabled: plan.weeks.length >= MAX_WEEKS }),
      Object.assign(act('Remover semana', () => { plan.weeks.splice(i, 1); renderPlan(); }, 'danger'), { disabled: plan.weeks.length === 1 })))));
  $('pe-add').disabled = plan.weeks.length >= MAX_WEEKS;
}
$('pe-add').onclick = () => { plan.weeks.push({ items: [] }); renderPlan(); };
$('pe-back').onclick = () => { if (programs.some((p) => p.id === plan.id)) openProgram(plan.id); else renderPrograms(); };
$('pe-save').onclick = () => {
  const empty = plan.weeks.findIndex((w) => !w.items.length);
  if (empty >= 0) { $('pe-err').textContent = `A semana ${empty + 1} está sem treino. Adicione um ou remova a semana.`; return; }
  plan.name = $('pe-name').value.trim() || 'Meu programa';
  const now = programs.find((p) => p.id === plan.id);
  if (!now) { addProgram(plan); return; }
  // Um treino pode ter sido feito durante a edição: as marcas atuais valem.
  changeProgram(plan.id, () => cleanProgram({ ...plan, done: now.done }));
  openProgram(plan.id);
  sync();
};

/* ---------- Registro ----------
   Cada item: { id, start (ms), name, done: {tipo: segundos}, completed, gps? }.
   Marcas do aparelho: `up` (conta que já tem o treino) e `route` (conta que já tem a rota). */
const MIN_LOG = 60; // menos de 1 minuto não conta como treino
let logs = load('registros', { v: 1, items: [] }).items;
let view = null; // mês aberto na tela de registro

const cap = (t) => t[0].toUpperCase() + t.slice(1);
const monthName = (y, m) => cap(new Date(y, m, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }));
const countText = (n) => `${n} ${n === 1 ? 'treino' : 'treinos'}`;
const sum = (done) => Object.values(done).reduce((a, b) => a + b, 0);
/** Etiqueta do treino. Os registrados antes das etiquetas são do plano se ele os marcou como feitos. */
const tagOf = (l) => l.tag ?? (programs.some((p) => Object.values(p.done).includes(l.start)) ? 'plano' : undefined);
/** Treino novo: do plano, ou extra se havia um plano em andamento naquele dia. */
function tagFor(program, at) {
  if (program) return { tag: 'plano' };
  const p = followed();
  const busy = p && !p.plan?.ended && progress(p).next && (!p.plan || stamp(at) >= p.plan.start || stamp(at) === today());
  return busy ? { tag: 'extra' } : {};
}
function tagLog(start, tag) {
  if (!logs.some((l) => l.start === start && l.tag !== tag)) return;
  logs = logs.map((l) => (l.start === start ? { ...l, tag, dirty: true } : l));
  saveLogs();
}
/** Extra em um dia com treino do plano ainda por fazer: só a pessoa sabe se ele conta. */
function askExtra({ start, name, tag }) {
  const p = followedPlan();
  const s = tag === 'extra' && p && sessionOn(p, stamp(start));
  if (!s || pending) return;
  pending = { program: p.id, session: s.item.id, at: start, name, extra: s.item.name };
  save('pergunta', pending);
}
const saveLogs = () => { logs = owned(logs); return save('registros', { v: 1, items: logs }); };
// Ajustes: `at` é a hora da última mudança (0 se nunca mexeu), `up` a conta que já os tem e `by` a dona, se ainda não os tem.
let prefs = load('ajustes', null) ?? { gps: load('gps', true), at: load('gps', null) === null ? 0 : 1 };
function setPrefs(next) {
  prefs = next;
  const ok = save('ajustes', prefs);
  $('use-gps').checked = prefs.gps;
  labelGps();
  return ok;
}
const changePrefs = (change) => setPrefs({ ...prefs, up: undefined, by: account?.uid ?? ownerOf(prefs), ...change, at: Date.now() });
const labelGps = () => { $('gps-label').textContent = $('use-gps').checked ? 'Ligado: mede distância e ritmo com a tela acesa' : 'Desligado: bom para a esteira'; };
setPrefs(prefs);
let account = load('conta', null); // { uid, email } de quem entrou
let removed = load('apagados', []); // [{ kind, id, uid }] ainda não apagados na conta
// Quem já usava o app com a conta aberta: o que ainda não foi enviado passa a ter dona.
if (account) {
  if (logs.some(loose)) saveLogs();
  if (workouts.some(loose)) saveWorkouts();
  if (programs.some(loose)) savePrograms();
  if (prefs.at && !ownerOf(prefs)) setPrefs({ ...prefs, by: account.uid });
}
function forget(kind, id, owner) {
  removed.push({ kind, id, uid: owner });
  save('apagados', removed);
}

/** Devolve o item gravado, ou null se foi curto demais. */
function record({ w, startedAt, done, completed, id, track, atEnd }, plannedOnly = false) {
  if (plannedOnly && atEnd) done = atEnd.done;
  if (sum(done) < MIN_LOG) {
    if (id) dropTrack(id).catch(() => {});
    return null;
  }
  const cutAt = plannedOnly && atEnd;
  const gps = cutAt ? atEnd.gps : track?.summary();
  const route = gps && track.save();
  if (route) {
    // A rota final conta os segundos desde o início do treino, para o GPX sair com a hora certa.
    const shift = Math.max(0, Math.round(route.t0 - startedAt / 1000));
    route.points.forEach((p) => { p[0] += shift; });
    route.t0 = startedAt / 1000;
  }
  if (route && cutAt) route.points.length = Math.min(route.points.length, atEnd.points);
  const ran = track?.metersOf('correr') ?? 0;
  const short = metersIn(w) > 0 && !w.byTime && ran < metersIn(w);
  const item = {
    id: id ?? newId(), start: startedAt, name: w.name, completed: completed && !short, ...tagFor(w.program, startedAt),
    done: Object.fromEntries(Object.entries(done).map(([k, v]) => [k, Math.min(86400, Math.round(v))])),
    ...(gps && { gps }),
  };
  logs.push(item);
  saveLogs();
  if (!w.program) askExtra(item);
  else if (completed && !short) markSession(w.program, w.session, startedAt);
  else if (programs.find((p) => p.id === w.program)?.plan) {
    // Quem decide se um treino incompleto conta é a pessoa, na tela Treinos.
    pending = { program: w.program, session: w.session, at: startedAt, name: w.name, missing: short ? metersIn(w) - ran : 0 };
    save('pergunta', pending);
  }
  navigator.storage?.persist?.().catch(() => {});
  if (gps) {
    // A rota só sobe depois de inteira no aparelho.
    writing.add(id);
    saveTrack(id, route).then(readRoutes, routeFailed).finally(() => { writing.delete(id); refresh(); sync(); });
  }
  sync();
  return item;
}

function openLog(y, m, item = null) {
  openItem = item;
  if (streetsFailed) forgetMaps(); // tenta buscar as ruas outra vez
  renderLog(y, m);
  show('log');
}

/** Abre o Registro com os detalhes de uma corrida à vista. */
function openRun({ id, start }) {
  const d = new Date(start);
  openLog(d.getFullYear(), d.getMonth(), id);
  $(`corrida-${id}`).closest('li').scrollIntoView({ block: 'center' });
}

/** Tempo somado do mês, curto o bastante para um número grande. */
function longTime(sec) {
  const min = Math.round(sec / 60);
  return min < 60 ? [String(min), 'min no total'] : [`${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`, 'no total'];
}
let openItem = null; // corrida com os detalhes abertos

/** Quantos treinos do mês são do plano e quantos são extras. */
function tagText({ count, tags: { plano, extra } }) {
  const none = count - plano - extra;
  if (none === count) return '';
  return ` ${[plano && `${plano} do plano`, extra && `${extra} ${extra === 1 ? 'extra' : 'extras'}`, none && `${none} sem plano`].filter(Boolean).join(', ')}.`;
}
function renderLog(y, m) {
  view = { y, m };
  const s = monthSummary(logs.map((l) => ({ ...l, tag: tagOf(l) })), y, m);
  const now = new Date();
  $('log-month').textContent = monthName(y, m);
  $('log-next').disabled = y === now.getFullYear() && m === now.getMonth();
  $('log-count').textContent = s.count;
  $('log-count-unit').textContent = s.count === 1 ? 'treino' : 'treinos';
  $('log-km-box').hidden = !s.distance;
  $('log-km').textContent = (s.distance / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  $('log-total-box').hidden = !s.count;
  [$('log-total').textContent, $('log-total-unit').textContent] = longTime(s.total);
  $('log-time').textContent = s.count ? `${longTime(s.running)[0]}${s.running < 3570 ? ' min' : ''} correndo.${tagText(s)}` : 'Nenhum treino neste mês.';
  $('streets').hidden = streets || !s.items.some((i) => i.gps);
  near.disconnect();
  $('log-list').replaceChildren(...s.items.map((it) => {
    const del = act('Apagar', () => {
      if (del.textContent === 'Apagar') { dress(del, 'Apagar mesmo?'); return; }
      const gone = logs.find((x) => x.id === it.id);
      if (gone?.up) forget('runs', it.id, gone.up);
      logs = logs.filter((x) => x.id !== it.id);
      dropTrack(it.id).catch(() => {});
      saveLogs();
      renderLog(y, m);
      sync();
      // O treino do plano feito nesta corrida pode voltar a ficar pendente.
      const p = programs.find((x) => x.plan && !x.plan.ended && Object.values(x.done).includes(it.start));
      if (!p) return;
      choose('Corrida apagada', `Ela era um treino do ${p.name}. Quer que ele volte a ficar pendente?`, [
        ['Voltar a pendente', () => {
          changeProgram(p.id, (x) => ({ done: Object.fromEntries(Object.entries(x.done).filter(([, at]) => at !== it.start)) }));
          sync();
        }],
        ['Manter como feito', () => {}],
      ], false);
    }, 'danger');
    const { gps } = it;
    const start = new Date(it.start);
    const when = start.toLocaleString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', ...(!it.manual && { hour: '2-digit', minute: '2-digit' }) });
    const meters = loggedMeters(it);
    const secs = gps ? gps.moving : sum(it.done);
    const more = el('div', { className: 'more', id: `corrida-${it.id}`, hidden: openItem !== it.id },
      el('p', { textContent: `${cap(when)}${it.completed ? '' : '. Encerrado antes do fim'}${it.manual ? '. Anotado à mão' : ''}` }));
    const share = act('Enviar GPX', () => deliver(gpxFiles.get(it.id)), 'gpx');
    share.hidden = !gpxFiles.has(it.id);
    if (gps) more.append(el('p', { textContent: gpsText(gps) }));
    more.append(acts(...(gps ? [share] : []), ...(gps && streets ? [act('Esconder ruas', () => setStreets(false))] : []), del));
    const row = el('button', { className: 'run', onclick: () => {
      more.hidden = !more.hidden;
      row.setAttribute('aria-expanded', !more.hidden);
      if (!more.hidden) openItem = it.id; else if (openItem === it.id) openItem = null;
    } },
      el('span', { className: 'day' }, el('span', { className: 'num', textContent: start.getDate() }), start.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')),
      el('span', { className: 'what' }, el('b', { textContent: it.name }), `${fmt(sum(it.done))}${meters && secs ? `, ${fmtPace(secs / (meters / 1000))} por km` : ''}`,
        ...(it.tag || it.manual ? [el('span', { className: 'tags' }, ...(it.tag ? [el('i', { className: it.tag, textContent: it.tag === 'plano' ? 'Plano' : 'Extra' })] : []), ...(it.manual ? [el('i', { textContent: 'Anotado' })] : []))] : [])),
      ...(meters ? [el('span', { className: 'num' }, fmtKm(meters), el('small', { textContent: ' km' }))] : []));
    row.setAttribute('aria-expanded', !more.hidden);
    row.setAttribute('aria-controls', more.id);
    return el('li', {}, row, ...(gps ? [routeBox(it.id)] : []), more);
  }));
}

/* ---------- Rota ---------- */
let streets = load('ruas', false); // só busca as ruas depois de a pessoa pedir
let streetsFailed = false;
const drawn = new Map(); // mapas já desenhados, para não piscar a cada atualização
const gpxFiles = new Map(); // GPX pronto: o iPhone só abre o compartilhamento direto do toque
const noRoute = new Set(); // corridas sem rota neste aparelho
// O OpenStreetMap só permite buscar o que a pessoa está vendo: cada mapa espera entrar na tela.
const near = new IntersectionObserver((seen) => {
  for (const { isIntersecting, target } of seen) {
    if (!isIntersecting) continue;
    near.unobserve(target);
    showRoute(target);
  }
});

let mapWidth = innerWidth;
addEventListener('resize', () => {
  if (innerWidth === mapWidth) return; // no Safari, a barra do navegador só muda a altura
  mapWidth = innerWidth;
  forgetMaps();
  if (!$('log').hidden) renderLog(view.y, view.m);
});
function forgetMaps() {
  drawn.clear();
  streetsFailed = false;
  $('streets-msg').textContent = '';
}
/** Liga ou desliga as ruas em todos os mapas. */
function setStreets(on) {
  streets = on;
  save('ruas', on);
  forgetMaps();
  renderLog(view.y, view.m);
}
$('streets-on').onclick = () => setStreets(true);

/** Lugar do mapa de uma corrida. O desenho entra quando ele aparece na tela. */
function routeBox(id) {
  const box = el('div', { className: 'route-box' });
  box.dataset.id = id;
  if (drawn.has(id)) { box.append(drawn.get(id)); return box; }
  if (noRoute.has(id)) box.append(missing());
  near.observe(box);
  return box;
}
const missing = () => el('p', { textContent: 'A rota desta corrida não está neste aparelho.' });

async function showRoute(box) {
  const it = logs.find((x) => x.id === box.dataset.id);
  if (!it) return;
  const track = await loadTrack(it.id).catch(() => null);
  if (!box.isConnected || !box.clientWidth) return; // a lista foi refeita ou a tela mudou
  if (!track?.points?.length) {
    noRoute.add(it.id);
    box.replaceChildren(missing());
    return;
  }
  noRoute.delete(it.id);
  const map = drawRoute(track.points, box.clientWidth, 200, streets, () => {
    if (drawn.get(it.id) !== map) return; // mapa de antes de girar a tela ou trocar as ruas
    streetsFailed = true;
    $('streets-msg').textContent = 'Não consegui carregar todas as ruas. Confira a internet e abra o Registro de novo.';
  });
  drawn.set(it.id, map);
  gpxFiles.set(it.id, new File([gpx(it.name, track.t0 ?? it.start / 1000, track.points)], `running-67-${dayStamp(it.start)}.gpx`, { type: 'application/gpx+xml' }));
  box.replaceChildren(map);
  box.parentElement.querySelector('.gpx').hidden = false;
}
const dayStamp = (ms) => { const d = new Date(ms); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };

/** Entrega um arquivo pelo compartilhamento do celular ou, sem ele, como download. */
async function deliver(file) {
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] }).catch(() => {});
    return;
  }
  const a = el('a', { href: URL.createObjectURL(file), download: file.name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/** Distância, ritmo médio em movimento e ritmo só correndo. */
function gpsText({ m, moving, by }) {
  const fast = ['correr', 'tiro'].map((t) => by[t]).filter(Boolean);
  const running = fast.reduce((a, b) => a + b.s, 0) / (fast.reduce((a, b) => a + b.m, 0) / 1000);
  const parts = [`${fmtKm(m)} km`];
  if (moving) parts.push(`${fmtPace(moving / (m / 1000))} por km`);
  if (fast.length) parts.push(`correndo ${fmtPace(running)}`);
  return parts.join(', ');
}
const shift = (d) => { const t = new Date(view.y, view.m + d, 1); openLog(t.getFullYear(), t.getMonth()); };
$('log-prev').onclick = () => shift(-1);
$('log-next').onclick = () => shift(1);
function openThisMonth() {
  const n = new Date();
  openLog(n.getFullYear(), n.getMonth());
}
$('see-log').onclick = openThisMonth;
const screens = {
  home: () => renderHome(),
  log: openThisMonth,
  settings: () => {
    $('backup-msg').textContent = $('acc-msg').textContent = '';
    renderAccount();
    reach().catch(() => {});
    readRoutes();
    show('settings');
  },
};
document.querySelectorAll('#tabs button').forEach((b) => { b.onclick = screens[b.dataset.go]; });

// As rotas são lidas ao abrir os Ajustes: o iPhone só abre o compartilhamento direto do toque.
let routes = [];
const readRoutes = () => allTracks().then((all) => {
  const known = new Set(logs.map((i) => i.id));
  routes = all.filter((t) => known.has(t.id)).map(({ id, points }) => ({ id, points }));
}).catch(() => { routes = null; });

$('export').onclick = async () => {
  $('backup-msg').textContent = routes ? '' : 'Não consegui ler as rotas. A cópia vai sem elas.';
  const file = new File([JSON.stringify({ app: 'ritmo', v: 2, items: logs.map(({ up, by, route, dirty, ...i }) => i), workouts: workouts.map(cleanWorkout), programs: programs.map(cleanProgram), days: prefs.days ?? {}, program: prefs.program ?? '', routes: routes ?? [] })], 'running-67-registro.json', { type: 'application/json' });
  await deliver(file);
};
$('import').onclick = () => $('import-file').click();
$('import-file').onchange = async () => {
  const [file] = $('import-file').files;
  $('import-file').value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'ritmo') throw new Error('outro arquivo');
    const had = new Set(logs.map((i) => i.id));
    logs = mergeLogs(logs, data.items);
    saveLogs();
    // Aparelho novo: os treinos de exemplo dão lugar aos da cópia.
    const plans = workouts.length;
    const mine = mergeWorkouts(load('treinos', null) ?? [], data.workouts);
    if (mine.length) { workouts = mine; saveWorkouts(); }
    programs = mergeWorkouts(programs, data.programs, PROGRAM);
    savePrograms();
    // A agenda da cópia só entra onde ainda não há uma.
    if (!prefs.days && !prefs.program && (data.days || data.program)) changePrefs({ days: cleanDays(data.days), program: String(data.program ?? '').slice(0, 64) });
    let lost = 0;
    const known = new Set(logs.map((i) => i.id));
    const here = new Set((await allTracks().catch(() => [])).map((t) => t.id));
    for (const r of Array.isArray(data.routes) ? data.routes : []) {
      if (!known.has(r?.id) || here.has(r.id)) continue;
      const points = cleanPoints(r.points);
      if (points) await saveTrack(r.id, { points }).catch(() => { lost++; }); else lost++;
    }
    readRoutes();
    const back = new Set([...logs, ...workouts, ...programs].map((i) => i.id));
    removed = removed.filter((i) => !back.has(i.id));
    save('apagados', removed);
    refresh();
    sync();
    $('backup-msg').textContent = `Cópia restaurada: ${countText(logs.filter((i) => !had.has(i.id)).length)} a mais no registro.${lost ? ` Rotas que não puderam ser lidas: ${lost}.` : ''}`;
  } catch {
    $('backup-msg').textContent = 'Esse arquivo não é uma cópia do Running 67.';
  }
};

/* ---------- Conta ----------
   O aparelho é sempre a primeira cópia. A conta recebe depois, quando há internet. */
let cloud = null;
let cloudUser = null;
let syncing = false;
let syncAgain = false;

/** Outra conta entrou: guarda à parte o que é das outras e mostra só o dela. Devolve false se não deu para guardar. */
function openAccount(uid) {
  const foreign = (i) => ownerOf(i) && ownerOf(i) !== uid;
  // Outra aba pode ter gravado antes: junta o que está no aparelho com o que está na tela.
  const both = (now, stored) => { const seen = new Set(now.map((i) => `${i.id} ${ownerOf(i)}`)); return [...now, ...stored.filter((i) => !seen.has(`${i.id} ${ownerOf(i)}`))]; };
  const now = {
    logs: both(logs, load('registros', { items: [] }).items), workouts: both(workouts, load('treinos', [])), programs: both(programs, load('programas', []).filter(validProgram)),
    prefs: foreign(prefs) ? load('ajustes', prefs) : prefs, pending,
  };
  const kept = load('guardado', {});
  if (!kept[uid] && !foreign(now.prefs) && !foreign(prefs) && ![...now.logs, ...now.workouts, ...now.programs].some(foreign)) return true;
  const next = switchAccount(now, kept, uid);
  // Primeiro guarda, depois tira da tela: se parar no meio, nada se perde.
  if (!save('guardado', next.kept)) return false;
  ({ logs, programs, pending } = next.here);
  workouts = next.here.workouts;
  if (pending) save('pergunta', pending); else localStorage.removeItem('pergunta');
  const ok = [saveLogs(), workouts.length ? saveWorkouts() : resetWorkouts(), savePrograms(), setPrefs(next.here.prefs)].every(Boolean);
  if (ok) { delete next.kept[uid]; save('guardado', next.kept); }
  lost.clear();
  if (!$('home').hidden) renderHome();
  return true;
}

function reach() {
  return connect((user) => {
    cloudUser = user;
    account = user ? { uid: user.uid, email: user.email } : null;
    if (user && !openAccount(user.uid)) {
      cloudUser = account = null;
      connect().then((c) => c.signOut()).catch(() => {});
      $('acc-msg').textContent = 'Este aparelho está sem espaço para trocar de conta. Nada foi apagado.';
    }
    save('conta', account);
    refresh();
    if (account) sync();
  }).then((c) => {
    cloud = c;
    renderAccount();
  }, (e) => {
    $('acc-msg').textContent = 'Sem conexão com a conta agora. Tudo continua salvo neste aparelho.';
    renderAccount();
    throw e;
  });
}

function renderAccount() {
  $('acc-text').textContent = account ? `Conta: ${account.email}` : 'Entre para guardar treinos, registro, rotas e ajustes na sua conta e ver em outros aparelhos.';
  $('acc-in').hidden = !!account;
  $('acc-in').disabled = !cloud;
  $('acc-out').hidden = !account;
  $('acc-out').disabled = !cloud;
  $('acc-wipe').hidden = !!account || !left || ![...logs, ...workouts, ...programs].some((i) => i.up === left);
}

/** Atualiza só o que está na tela, sem mexer na rolagem. */
function refresh() {
  if (!$('home').hidden) renderProgramRow();
  renderWeek();
  if (!$('calendar').hidden) renderCalendar();
  renderSaved();
  renderAccount();
  if (!$('log').hidden) renderLog(view.y, view.m);
}

const writing = new Set(); // rotas ainda sendo gravadas no aparelho
const lost = new Set(); // rotas que não estão nem aqui nem na conta

const routeUnsent = (i, uid) => !!i.gps && i.up === uid && i.route !== uid && !lost.has(i.id);

/** Falta enviar alguma coisa deste aparelho para a conta? */
const unsent = (uid) => logs.some((i) => !i.up || routeUnsent(i, uid)) || [...workouts, ...programs].some((w) => unsentWorkout(w, uid))
  || removed.some((r) => r.uid === uid) || (prefs.at > 0 && prefs.up !== uid);

/** A conta mudou durante a espera: a resposta é de outra pessoa e não pode entrar aqui. */
const still = (uid) => { if (cloudUser?.uid !== uid) throw Object.assign(new Error('a conta mudou'), { code: 'conta-mudou' }); };

/** Envia um item. A recusa da conta não pode travar os seguintes; a falta de rede para tudo. */
async function send(request, id, uid) {
  try { await request; still(uid); return true; } catch (e) {
    still(uid);
    if (!['permission-denied', 'invalid-argument'].includes(e.code)) throw e;
    console.warn('recusado', id, e.code);
    return false;
  }
}

/** O que foi apagado aqui durante a espera não volta. */
async function fetchKind(uid, kind, current) {
  const before = current().map((i) => i.id);
  const remote = await cloud.list(uid, kind);
  still(uid);
  const now = new Set(current().map((i) => i.id));
  const gone = new Set([...removed.map((i) => i.id), ...before.filter((id) => !now.has(id))]);
  return remote.filter((i) => !gone.has(i.id));
}

async function syncRemoved(uid) {
  for (const r of removed.filter((i) => i.uid === uid)) {
    await cloud.remove(uid, r.kind ?? 'runs', r.id);
    removed = removed.filter((i) => i !== r);
    save('apagados', removed);
  }
}

async function syncRuns(uid) {
  const remote = await fetchKind(uid, 'runs', () => logs);
  const before = logs;
  logs = applyRemote(logs, remote, uid);
  saveLogs();
  // Apagado em outro aparelho: a rota daqui sai junto.
  const stay = new Set(logs.map((i) => i.id));
  before.forEach(({ id }) => { if (!stay.has(id)) dropTrack(id).catch(() => {}); });
  let refused = 0;
  for (const { id, start, name, done, completed, gps, tag, manual, m } of logs.filter((i) => !i.up || i.dirty)) {
    if (!await send(cloud.put(uid, 'runs', id, { start, name, done, completed, ...(gps && { gps }), ...(tag && { tag }), ...(manual && { manual }), ...(m && { m }) }), id, uid)) { refused++; continue; }
    if (logs.some((i) => i.id === id)) logs = logs.map((i) => (i.id === id ? { ...i, up: uid, dirty: i.dirty && i.tag !== tag } : i));
    else { forget('runs', id, uid); syncAgain = true; }
    saveLogs();
  }
  return refused;
}

// As duas listas que a pessoa monta: treinos e programas. Seguem as mesmas regras de envio.
const PROGRAM = { valid: validProgram, clean: cleanProgram };
const LISTS = {
  workouts: { get: () => workouts, set: (v) => { workouts = v; saveWorkouts(); }, clean: cleanWorkout },
  programs: { get: () => programs, set: (v) => { programs = v; savePrograms(); }, clean: cleanProgram, kind: PROGRAM },
};

async function syncItems(uid, name) {
  const { get, set, clean, kind } = LISTS[name];
  const remote = await fetchKind(uid, name, get);
  const before = JSON.stringify(get().map(clean));
  set(applyWorkouts(get(), remote, uid, newId, kind));
  if (JSON.stringify(get().map(clean)) !== before) redraw();
  let refused = 0;
  for (const w of get().filter((i) => unsentWorkout(i, uid))) {
    const { id, ...data } = clean(w);
    const at = w.at ?? Date.now();
    if (!await send(cloud.put(uid, name, id, { ...data, pos: w.pos, at }), id, uid)) { refused++; continue; }
    // Mudou de novo durante o envio: continua marcado para a próxima vez.
    set(get().map((i) => (i.id === id ? { ...i, at: i.at ?? at, up: uid, dirty: i.at !== w.at } : i)));
  }
  return refused;
}

/** Chegou mudança da conta: atualiza a tela aberta, menos as de edição. */
function redraw() {
  if (!$('home').hidden) renderList();
  if (!$('program').hidden) renderProgram();
}

async function syncPrefs(uid) {
  const remote = (await cloud.list(uid, 'settings')).find((d) => d.id === 'app');
  still(uid);
  // Ajuste feito antes de entrar não tem dona e não passa por cima do que a conta já tem.
  if (remote && (remote.at >= prefs.at || !ownerOf(prefs))) setPrefs({ gps: remote.gps === true, days: cleanDays(remote.days), program: remote.program ?? '', at: remote.at, up: uid });
  else if (prefs.at) {
    const { gps, at, days = {}, program = '' } = prefs;
    if (!await send(cloud.put(uid, 'settings', 'app', { gps, at, days, program }), 'app', uid)) return 1;
    if (prefs.at === at) setPrefs({ gps, at, days, program, up: uid });
  }
  return 0;
}

/** Envia as rotas que só estão aqui e traz as que só estão na conta. */
async function syncRoutes(uid) {
  let refused = 0;
  for (const { id } of logs.filter((i) => routeUnsent(i, uid))) {
    if (writing.has(id)) continue;
    let here;
    try { here = await loadTrack(id); } catch { continue; }
    if (here?.points?.length) {
      if (!await send(cloud.putRoute(uid, id, packPoints(here.points)), id, uid)) { refused++; continue; }
    } else {
      const points = unpackPoints(await cloud.getRoute(uid, id));
      still(uid);
      if (!points) { lost.add(id); continue; }
      if (!logs.some((i) => i.id === id)) continue;
      try { await saveTrack(id, { points }); } catch { continue; }
    }
    logs = logs.map((i) => (i.id === id ? { ...i, route: uid } : i));
    saveLogs();
  }
  if (!$('settings').hidden) readRoutes();
  return refused;
}

async function sync() {
  if (!account) return;
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  try {
    if (!cloud) await reach();
    const uid = cloudUser?.uid;
    if (!uid) return;
    await syncRemoved(uid);
    const refused = await syncRuns(uid) + await syncItems(uid, 'workouts') + await syncItems(uid, 'programs') + await syncPrefs(uid) + await syncRoutes(uid);
    $('acc-msg').textContent = refused ? `A conta recusou ${refused} ${refused === 1 ? 'item' : 'itens'}. Continua salvo neste aparelho.` : '';
  } catch (e) {
    console.warn('sync', e);
    if (e.code !== 'conta-mudou') $('acc-msg').textContent = 'Não consegui falar com a conta agora. Tento de novo quando você voltar ao app com internet.';
  } finally {
    syncing = false;
    refresh();
    if (syncAgain) { syncAgain = false; sync(); }
  }
}

$('acc-in').onclick = () => {
  $('acc-msg').textContent = 'Conclua a entrada na janela do Google.';
  const slow = setTimeout(() => {
    if (!account) $('acc-msg').textContent = standalone
      ? 'Se a janela do Google não voltar para cá, o iPhone bloqueou a entrada pelo app instalado. Abra o Running 67 no Safari e entre por lá.'
      : 'Ainda esperando a janela do Google. Se ela não abriu, toque em entrar de novo.';
  }, 30000);
  cloud.signIn().then(() => { if (account) $('acc-msg').textContent = ''; }, (e) => {
    console.warn('login', e);
    $('acc-msg').textContent = {
      'auth/popup-closed-by-user': 'A janela do Google foi fechada antes do fim.',
      'auth/cancelled-popup-request': 'A janela do Google foi fechada antes do fim.',
      'auth/popup-blocked': 'O navegador bloqueou a janela do Google. Permita janelas pop-up e tente de novo.',
      'auth/network-request-failed': 'Sem internet. Tente de novo quando a conexão voltar.',
    }[e.code] ?? `Não consegui entrar (${e.code ?? e.message}).`;
  }).finally(() => clearTimeout(slow));
};
let left = null; // conta de quem acabou de sair, para oferecer a limpeza
$('acc-out').onclick = () => {
  const who = account?.uid;
  cloud.signOut().then(() => {
    left = who;
    dress($('acc-wipe'), 'Apagar os dados deste aparelho');
    $('acc-msg').textContent = 'Você saiu. Uma cópia dos dados continua neste aparelho.';
    renderAccount();
  }, () => { $('acc-msg').textContent = 'Não consegui sair agora.'; });
};
$('acc-wipe').onclick = async () => {
  const b = $('acc-wipe');
  const ask = 'Apagar mesmo? Continua na sua conta';
  if (b.textContent !== ask) { dress(b, ask); return; }
  const who = left;
  // Só sai daqui o que a conta já tem.
  const tracks = await allTracks().then((all) => new Set(all.map((t) => t.id)), () => null);
  const safe = (i) => i.up === who && !i.dirty && (!i.gps || i.route === who || (tracks && !tracks.has(i.id)));
  const gone = logs.filter(safe);
  logs = logs.filter((i) => !safe(i));
  saveLogs();
  gone.forEach((i) => dropTrack(i.id).catch(() => {}));
  workouts = workouts.filter((w) => w.up !== who || w.dirty);
  saveWorkouts();
  programs = programs.filter((p) => p.up !== who || p.dirty);
  savePrograms();
  if (!workouts.length) resetWorkouts();
  if (prefs.up === who) setPrefs({ gps: true, at: 0 });
  left = null;
  refresh();
  $('acc-msg').textContent = logs.length || programs.length || workouts.some((w) => !w.sample)
    ? 'Apagado deste aparelho o que já estava na sua conta. O que ainda não foi enviado continua aqui.'
    : 'Apagado deste aparelho. Continua tudo na sua conta.';
};
addEventListener('online', () => sync());
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });

/* ---------- Editor ---------- */
let draft;
let back = null; // para onde o Cancelar volta

let keep = null; // quem recebe o treino salvo, quando não é a lista

/** `fresh`: o treino veio de um modelo e ainda não está na lista. `custom`: { back, keep } para editar fora da lista. */
function openEditor(w, fresh = !w, custom = null) {
  if (w && metersIn(w)) { openDistance(w, fresh, custom); return; }
  draft = w ? structuredClone(w)
    : { id: newId(), name: '', warmup: 300, blocks: [B('correr', 120), B('caminhar', 60)], repeats: 5, cooldown: 300 };
  $('ed-title').textContent = fresh ? 'Novo treino' : 'Editar treino';
  $('name').value = draft.name;
  $('del').hidden = fresh;
  back = custom?.back ?? (fresh ? renderPicker : renderHome);
  keep = custom?.keep ?? null;
  if (keep) $('del').hidden = true;
  dayNote('ed', custom);
  $('err').textContent = '';
  timeInputs($('warmup'), 'Aquecer', draft.warmup, (v) => { draft.warmup = v; });
  timeInputs($('cooldown'), 'Desaquecer', draft.cooldown, (v) => { draft.cooldown = v; });
  renderBlocks();
  show('editor');
}

function timeInputs(box, label, value, set) {
  const field = (unit, v, max) => {
    const i = el('input', { type: 'text', inputMode: 'numeric', maxLength: 2, value: String(v).padStart(unit === 's' ? 2 : 1, '0') });
    i.setAttribute('aria-label', `${label}, ${unit === 's' ? 'segundos' : 'minutos'}`);
    i.onfocus = () => i.select();
    i.oninput = () => {
      i.value = i.value.replace(/\D/g, '');
      if (+i.value > max) i.value = max;
      set(+m.value * 60 + +s.value);
      refreshTotal();
    };
    return i;
  };
  const m = field('min', Math.floor(value / 60), 99);
  const s = field('s', value % 60, 59);
  box.replaceChildren(m, 'min', s, 's');
}

function renderBlocks() {
  $('blocks').replaceChildren(...draft.blocks.map((b, i) => {
    const li = el('li');
    li.dataset.phase = b.type;
    const sel = el('select', {}, ...['correr', 'caminhar', 'tiro'].map((t) => el('option', { value: t, textContent: TYPES[t] })));
    sel.value = b.type;
    sel.setAttribute('aria-label', `Tipo do bloco ${i + 1}`);
    sel.onchange = () => { b.type = li.dataset.phase = sel.value; refreshTotal(); };
    const time = el('span', { className: 'time' });
    timeInputs(time, `Bloco ${i + 1}`, b.dur, (v) => { b.dur = v; });
    const move = (d) => () => { draft.blocks.splice(i + d, 0, ...draft.blocks.splice(i, 1)); renderBlocks(); };
    const op = (name, disabled, onclick) => {
      const b = el('button', { type: 'button', disabled, onclick }, icon(ICONS[name]));
      b.setAttribute('aria-label', `${name} bloco ${i + 1}`);
      return b;
    };
    li.append(sel, time, el('div', { className: 'ops' }, op('Subir', i === 0, move(-1)), op('Descer', i === draft.blocks.length - 1, move(1)),
      op('Remover', draft.blocks.length === 1, () => { draft.blocks.splice(i, 1); renderBlocks(); })));
    return li;
  }));
  refreshTotal();
}

function refreshTotal() {
  const phases = buildPhases(draft);
  strip($('ed-strip'), phases);
  $('repeats').textContent = draft.repeats;
  $('ed-total').textContent = fmt(totalOf(phases));
}

$('new').onclick = renderPicker;
$('blank').onclick = () => openEditor();
$('by-km').onclick = () => openDistance(null);
$('picker-back').onclick = () => renderHome();
$('cancel').onclick = () => back();
$('add').onclick = () => {
  const last = draft.blocks[draft.blocks.length - 1];
  draft.blocks.push(last.type === 'caminhar' ? B('correr', 120) : B('caminhar', 60));
  renderBlocks();
};
$('rep-minus').onclick = () => { draft.repeats = Math.max(1, draft.repeats - 1); refreshTotal(); };
$('rep-plus').onclick = () => { draft.repeats = Math.min(50, draft.repeats + 1); refreshTotal(); };
$('form').onsubmit = (e) => {
  e.preventDefault();
  if (draft.blocks.some((b) => b.dur < 5)) {
    $('err').textContent = 'Cada bloco precisa ter pelo menos 5 segundos.';
    return;
  }
  draft.name = $('name').value.trim() || autoNamed || 'Meu treino';
  keepDraft();
};
function keepDraft() {
  if (keep) { keep(cleanWorkout(draft)); return; }
  const now = workouts.find((w) => w.id === draft.id);
  const edited = changed({ ...now, ...cleanWorkout(draft), pos: now?.pos ?? (workouts[0]?.pos ?? 1) - 1 });
  workouts = now ? workouts.map((w) => (w === now ? edited : w)) : [edited, ...workouts];
  saveWorkouts();
  renderHome();
  sync();
  notice(`Treino “${draft.name}” salvo.`);
}
$('del').onclick = () => removeWorkout(draft);

let autoNamed = ''; // nome que o app deu ao treino do plano: em branco, ele acompanha a mudança
/** No plano, diz de que dia é o treino e deixa voltar ao que estava previsto. */
function dayNote(prefix, custom) {
  const name = $(prefix === 'ed' ? 'name' : 'km-name');
  autoNamed = custom?.auto ? draft.name : '';
  name.placeholder = autoNamed ? 'Automático' : prefix === 'ed' ? '' : 'Correr';
  if (autoNamed) name.value = '';
  $(`${prefix}-note`).textContent = custom?.note ?? '';
  $(`${prefix}-reset`).hidden = !custom?.reset;
  $(`${prefix}-reset`).onclick = custom?.reset ?? null;
}

/* ---------- Treino por distância ---------- */
function openDistance(w, fresh = !w, custom = null) {
  draft = w ? structuredClone(w) : { id: newId(), name: '', warmup: 300, blocks: [{ type: 'correr', m: 3000 }], repeats: 1, cooldown: 300 };
  back = custom?.back ?? (fresh ? renderPicker : renderHome);
  keep = custom?.keep ?? null;
  // O nome automático acompanha a distância.
  $('km-name').value = draft.name === `Correr ${kmText(metersIn(draft))}` ? '' : draft.name;
  dayNote('km', custom);
  $('km-title').textContent = custom ? 'Editar treino' : 'Correr uma distância';
  renderKm();
  show('distance');
}
function renderKm() {
  const m = metersIn(draft);
  $('km').textContent = kmText(m);
  $('km-minus').disabled = m <= 500;
  $('km-plus').disabled = m >= 50000;
  $('km-about').textContent = `${cap(aboutTime(draft))}, com 5 minutos de caminhada antes e depois.`;
}
const addKm = (d) => () => { draft.blocks[0].m = Math.min(50000, Math.max(500, metersIn(draft) + d)); renderKm(); };
$('km-minus').onclick = addKm(-500);
$('km-plus').onclick = addKm(500);
$('km-back').onclick = () => back();
$('km-save').onclick = () => { draft.name = $('km-name').value.trim() || autoNamed || `Correr ${kmText(metersIn(draft))}`; keepDraft(); };

/* ---------- Treino extra ---------- */
$('extra-row').onclick = () => {
  const plan = followed();
  $('extra-hint').textContent = plan ? 'Entra no Registro com a etiqueta Extra. O plano continua como está.' : 'Entra no Registro ao finalizar.';
  $('extra-list').replaceChildren(...pinnedFirst(workouts).map((w) => pick(w.name, metersIn(w) ? summary(w) : `${sizeText(w)}. ${summary(w)}`, (e) => begin(w, e.currentTarget.querySelector('b')))));
  $('extra-saved').hidden = !workouts.length;
  $('free').replaceChildren(icon('play'), 'Corrida livre');
  show('extra');
};
$('free').onclick = (e) => begin({ id: 'livre', name: 'Corrida livre', free: true, warmup: 0, cooldown: 0, repeats: 1, blocks: [B('correr', OPEN)] }, e.currentTarget);
$('extra-back').onclick = () => renderHome();
$('extra-note').onclick = () => openManual(() => { $('extra-row').click(); });
$('log-add').onclick = () => openManual(() => { renderLog(view.y, view.m); show('log'); });

/** Anota um treino feito sem o app. */
let note; // { type, back }
function openManual(from) {
  note = { type: 'correr', back: from };
  $('man-day').value = $('man-day').max = today();
  for (const id of ['man-h', 'man-min', 'man-km', 'man-name']) $(id).value = '';
  $('man-err').textContent = '';
  renderType();
  show('manual');
}
function renderType() {
  $('man-type').replaceChildren(...[['correr', 'Corrida'], ['caminhar', 'Caminhada']].map(([type, text]) => chip(text, note.type === type, () => { note.type = type; renderType(); })));
  $('man-name').placeholder = note.type === 'correr' ? 'Corrida' : 'Caminhada';
}
$('man-back').onclick = () => note.back();
$('man-form').onsubmit = (e) => {
  e.preventDefault();
  const fail = (text) => { $('man-err').textContent = text; };
  const num = (id) => { const t = $(id).value.trim().replace(',', '.'); return t === '' ? 0 : /^\d+(\.\d+)?$/.test(t) ? +t : NaN; };
  const day = $('man-day').value;
  const secs = Math.round(num('man-h') * 3600 + num('man-min') * 60);
  const m = Math.round(num('man-km') * 1000);
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || day > today() || day < '2000-01-01') { fail('Escolha um dia até hoje.'); return; }
  if (!(secs >= MIN_LOG && secs <= 86400)) { fail('Diga quanto tempo durou, de 1 minuto a 24 horas.'); return; }
  if (!(m >= 0 && m <= 200000)) { fail('Escreva a distância em km, como 5,2, ou deixe em branco.'); return; }
  if (m && secs / (m / 1000) < 150) { fail('Essa distância é grande demais para esse tempo. Confira os dois.'); return; }
  // Sem hora informada: meio-dia, ou agora se hoje ainda não chegou lá.
  let start = Math.min(+asDate(day), Date.now());
  while (logs.some((l) => l.start === start)) start--;
  const item = { id: newId(), start, name: $('man-name').value.trim() || $('man-name').placeholder, completed: true, done: { [note.type]: secs }, manual: true, ...(m && { m }), ...tagFor(null, start) };
  logs.push(item);
  saveLogs();
  askExtra(item);
  sync();
  if (pending?.at === start) { renderHome(); return; } // a pergunta já mostra o treino anotado
  const d = new Date(start);
  openItem = item.id;
  renderLog(d.getFullYear(), d.getMonth());
  show('log');
};

/* ---------- Som ----------
   A sessão "ambient" pede ao iOS para misturar os avisos com a música de outro app.
   Em troca, o iOS silencia esse som com a tela bloqueada ou no modo silencioso. */
const NAMES = ['correr', 'caminhar', 'tiro', 'aquecer', 'desaquecer', 'fim', 'contagem', 'metade', 'falta500', 'distancia', 'semgps', ...Array.from({ length: MAX_KM }, (_, i) => `km${i + 1}`)];
const files = Object.fromEntries(NAMES.map((n) => [n, fetch(`audio/${n}.mp3`).then((r) => {
  if (!r.ok) throw new Error(`audio ${n}: ${r.status}`);
  return r.arrayBuffer();
})]));
Object.values(files).forEach((p) => p.catch(() => {}));
let ctx;
let meter;
let needTap = false; // o iOS cortou o som e só um toque religa
const buffers = {};
const playing = new Set();

/** Precisa ser chamada dentro de um toque para o iOS liberar o som. */
async function unlockAudio() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch { /* navegador sem suporte */ }
  // Depois de sair da tela, o contexto antigo pode dizer que toca e ficar mudo: cria outro.
  if (ctx && (needTap || ctx.state !== 'running')) {
    ctx.close().catch(() => {});
    ctx = null;
    playing.clear();
  }
  needTap = false;
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    meter = ctx.createAnalyser();
    meter.fftSize = 2048;
    meter.connect(ctx.destination);
  }
  const mine = ctx;
  const resumed = mine.state === 'running' ? null : mine.resume();
  resumed?.catch(() => {});
  // Os avisos de distância não seguram o começo: se um faltar, o treino segue sem ele.
  const decode = async (n) => { buffers[n] ??= await mine.decodeAudioData((await files[n]).slice(0)); };
  const [basic, extra] = [NAMES.slice(0, 7), NAMES.slice(7)];
  await Promise.all(basic.map(decode));
  extra.forEach((n) => decode(n).catch(() => {}));
  // No iOS, resume() pode nunca responder; não deixa o treino esperando.
  await Promise.race([resumed, new Promise((r) => setTimeout(r, 800))]);
  return mine.state === 'running';
}

function playCue(name, delay = 0) {
  if (!ctx || !buffers[name]) return;
  const src = ctx.createBufferSource();
  src.buffer = buffers[name];
  src.connect(meter);
  src.onended = () => playing.delete(src);
  src.start(ctx.currentTime + Math.max(0, delay));
  playing.add(src);
}

function silence() {
  playing.forEach((s) => { try { s.stop(); } catch { /* já parou */ } });
  playing.clear();
}

/* ---------- Teste de som ---------- */
let testing = false;
let report = '';

async function testSound() {
  if (testing || run) return;
  testing = true;
  const msg = $('test-msg');
  msg.textContent = 'Tocando o aviso duas vezes…';
  const session = navigator.audioSession;
  const log = {};
  let ok = false;
  let peak = 0;
  try { ok = await unlockAudio(); } catch (e) { log.erro = String(e.message || e); }
  log.sessao = session ? session.type : 'sem suporte';
  log.contexto = ctx?.state ?? 'nenhum';
  if (ok) {
    const from = ctx.currentTime;
    playCue('correr');
    playCue('correr', 1.6);
    const data = new Float32Array(meter.fftSize);
    for (let i = 0; i < 56; i++) {
      await new Promise((r) => setTimeout(r, 50));
      meter.getFloatTimeDomainData(data);
      for (const v of data) peak = Math.max(peak, Math.abs(v));
    }
    log.relogio = (ctx.currentTime - from).toFixed(1);
    log.contextoFim = ctx.state;
    log.estadoSessao = session?.state ?? '-';
  }
  log.nivel = peak.toFixed(2);
  report = `Running 67 v17 | ${Object.entries(log).map(([k, v]) => `${k}: ${v}`).join(' | ')} | instalado: ${standalone} | ${navigator.userAgent}`;
  $('diag').textContent = report;
  $('diag-box').hidden = false;
  if (!ok || peak < 0.05) {
    needTap = true;
    msg.textContent = 'O navegador bloqueou o som. Feche o app por completo, abra de novo e repita o teste. Se continuar, me envie o diagnóstico que está em Ajustes.';
  } else {
    msg.textContent = 'O app tocou o aviso. Se você não ouviu, confira o volume, tire o iPhone do modo silencioso e teste de novo.';
  }
  testing = false;
}
$('test').onclick = testSound;
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(report); $('copy').textContent = 'Copiado'; } catch { $('copy').textContent = 'Selecione o texto e copie'; }
};

/* ---------- Tela acesa ---------- */
let wake = null;
let wakeFailed = false;
async function keepAwake() {
  if (!run || run.paused || document.hidden || (wake && !wake.released)) return;
  try {
    wake = await navigator.wakeLock.request('screen');
    wakeFailed = false;
    if (!run || run.paused) letSleep();
  } catch { wakeFailed = true; }
}
function letSleep() {
  wake?.release().catch(() => {});
  wake = null;
}

/* ---------- GPS ----------
   O navegador só entrega posição com o app visível, por isso a tela fica acesa. */
let watch = null;
let gpsError = '';
$('use-gps').onchange = () => { changePrefs({ gps: $('use-gps').checked }); renderSaved(); sync(); };
labelGps();

function watchGps() {
  stopGps();
  if (!run?.track) return;
  if (!navigator.geolocation) { gpsError = 'Este navegador não tem GPS'; return; }
  watch = navigator.geolocation.watchPosition(onPosition, (e) => {
    gpsError = e.code === 1 ? 'GPS sem permissão. Libere a localização nos Ajustes' : '';
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
}
function stopGps() {
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  watch = null;
}
function onPosition({ coords, timestamp }) {
  gpsError = '';
  const pos = run ? position() : -1;
  if (!run?.track || run.paused || pos < 0) return;
  if (Date.now() - timestamp > GAP * 1000) return; // posição velha, de antes de abrir
  run.track.add({ t: Date.now() / 1000, lat: coords.latitude, lon: coords.longitude, acc: coords.accuracy },
    (run.phases[phaseAt(run.phases, pos)] ?? run.phases.at(-1)).type);
}
const routeFailed = (e) => { console.warn('rota', e); notice('A distância foi salva, mas não consegui guardar a rota.'); };

/** Guarda o treino parcial: se o iPhone fechar o app, perde no máximo 15 segundos. */
function keepSafe() {
  if (!run || Date.now() - run.kept < 15000) return;
  run.kept = Date.now();
  persist();
  if (run.track) saveTrack(run.id, run.track.save()).catch((e) => console.warn('rota', e));
}

function drawGps() {
  const { track } = run;
  $('gps').hidden = !track;
  if (!track) return;
  const now = Date.now() / 1000;
  const quiet = track.silence(now);
  // No bloco de distância, o número de baixo soma com o que falta. Fora dele, é o total do treino.
  const open = openStretch(position());
  $('gps-km').textContent = fmtKm(open ? covered() : track.distance);
  $('gps-unit').textContent = open ? 'km feitos' : 'km';
  $('gps-pace').textContent = fmtPace(run.paused ? null : track.pace(now));
  $('gps-msg').textContent = gpsError || (run.paused || position() < 0 ? ''
    : quiet === null ? 'Procurando o GPS' : quiet > GAP ? 'GPS sem sinal. A distância parou de contar' : '');
}

/* ---------- Treino em andamento ----------
   A posição sai do relógio do aparelho, então não atrasa se a página engasgar. */
let run = null; // { w, phases, cues, total, anchor, paused, at, nextCue, shown }
let timer;
let relock;

const position = () => (run.paused ? run.at : (Date.now() - run.anchor) / 1000);
const persist = () => save('andamento', {
  w: run.w, anchor: run.anchor, paused: run.paused, at: run.at, said: run.said, startedAt: run.startedAt, done: run.done, mark: run.mark, id: run.id, gps: !!run.track,
  atEnd: run.atEnd, seen: Date.now(),
});

/** Acabaram os blocos e a pessoa ainda não finalizou. */
const inExtra = () => !!run && position() >= (run.w.free ? 0 : run.total);

/** Soma o tempo realmente feito desde a última marca; blocos pulados não entram. */
function logTime(pos) {
  const phases = openEnded(run.phases);
  if (pos >= run.total && !run.atEnd) {
    // Retrato do fim dos blocos, para poder salvar sem o tempo extra.
    addSpan(phases, run.mark, run.total, run.done);
    run.mark = Math.max(run.mark, run.total);
    run.atEnd = { done: { ...run.done }, gps: run.track?.summary() ?? null, points: run.track?.save().points.length ?? 0 };
  }
  addSpan(phases, run.mark, pos, run.done);
  run.mark = Math.max(run.mark, pos);
}

function savedSession() {
  const s = load('andamento', null);
  if (!s) return null;
  const pos = s.paused ? s.at : (Date.now() - s.anchor) / 1000;
  s.phases = buildPhases(s.w, { open: true });
  const total = totalOf(s.phases);
  // Distância em aberto e app fechado há mais de 1 hora: a pessoa já parou de correr.
  const away = (s.w.free || (metersIn(s.w) > 0 && !s.w.took)) && !s.paused && Date.now() - (s.seen ?? 0) > 3600e3;
  s.ended = pos >= total || away;
  s.done ??= {};
  s.mark ??= pos;
  s.startedAt ??= s.anchor;
  // Fechado no tempo extra: só conta até a última vez que o app esteve aberto.
  const seen = ((s.seen ?? 0) - s.anchor) / 1000;
  s.until = s.paused ? s.at : away ? seen : Math.max(Math.min(pos, total), seen);
  s.old = s.ended && Date.now() - (s.seen ?? 0) > 3600e3;
  return s;
}

/** Começa um treino; se já houver um em andamento, pede confirmação no próprio botão. */
function begin(w, button) {
  if (run && button.textContent !== 'Encerrar o atual?') {
    if (button.classList.contains('act')) dress(button, 'Encerrar o atual?');
    else { button.textContent = 'Encerrar o atual?'; button.removeAttribute('aria-label'); }
    button.classList.add('ask');
    return;
  }
  const go = (x) => { endRun(); start(x); };
  if (!metersIn(w) || ($('use-gps').checked && navigator.geolocation)) { go(w); return; }
  const byTime = () => go({ ...w, took: Math.round((metersIn(w) / 1000) * pace()), byTime: true });
  choose('O GPS está desligado', `Sem ele não dá para medir ${kmText(metersIn(w))}. Você pode ligar agora ou correr pelo tempo estimado, bom para a esteira.`, [
    ...(navigator.geolocation ? [['Ligar o GPS e começar', () => { changePrefs({ gps: true }); renderSaved(); sync(); go(w); }]] : []),
    [`Correr por ${fmt((metersIn(w) / 1000) * pace())}`, byTime],
  ]);
}

/** Pergunta com opções. O primeiro botão é o recomendado. */
function choose(title, text, options, cancel = true) {
  const box = $('choose');
  $('choose-title').textContent = title;
  $('choose-text').textContent = text;
  $('choose-options').replaceChildren(...[...options, ...(cancel ? [['Cancelar', () => {}]] : [])].map(([textContent, run], i) => el('button', {
    className: `btn${i ? '' : ' light'}`, textContent, onclick: () => { box.close(); run(); },
  })));
  box.showModal();
}

async function start(w, saved) {
  const phases = buildPhases(w, { open: true });
  const id = saved?.id ?? newId();
  const track = (saved ? saved.gps : $('use-gps').checked) ? createTrack() : null;
  run = {
    w: structuredClone(w), phases, cues: buildCues(phases, w.byTime), total: totalOf(phases), said: saved?.said ?? 0, quietAt: 0,
    anchor: Date.now() + LEAD * 1000, paused: false, at: -LEAD, nextCue: 0, shown: null,
    startedAt: Date.now(), done: {}, mark: 0, id, track, kept: Date.now(),
    ...(saved && { anchor: saved.anchor, paused: saved.paused, at: saved.at, startedAt: saved.startedAt, done: saved.done, mark: saved.mark, atEnd: saved.atEnd }),
  };
  const mine = run;
  estimate();
  $('warn').textContent = '';
  show('player');
  setLocked(!run.paused);
  const audio = unlockAudio().catch(() => false);
  keepAwake();
  gpsError = '';
  if (saved && track) {
    const old = await loadTrack(id).catch(() => null);
    if (run !== mine) return;
    if (old) mine.track = createTrack(old);
  }
  watchGps();
  if (!saved) {
    // Segura a contagem até o som estar pronto.
    run.paused = true;
    draw();
    await audio;
    if (run !== mine) return;
    run.paused = false;
    run.anchor = Date.now() + LEAD * 1000;
    keepAwake();
  } else {
    draw(); // não deixa o cartão vazio enquanto o som carrega
    await audio;
    if (run !== mine) return;
  }
  seek(position());
  clearInterval(timer);
  timer = setInterval(tick, 200);
  tick();
}

function seek(pos) {
  silence();
  logTime(position());
  run.mark = Math.max(0, pos);
  if (run.paused) run.track?.cut();
  run.at = pos;
  run.anchor = Date.now() - pos * 1000;
  run.nextCue = run.cues.findIndex((c) => c.t >= pos - 0.05);
  if (run.nextCue < 0) run.nextCue = run.cues.length;
  persist();
}

/** O bloco de distância em curso, enquanto os metros não se completam. */
function openStretch(pos) {
  const p = pos < 0 || run.w.took ? null : run.phases[phaseAt(run.phases, pos)];
  return p?.m ? p : null;
}
const covered = () => run.track?.metersOf('correr') ?? 0;

/** Faixa do treino: a distância aparece com o tempo estimado. */
function estimate() {
  run.est = buildPhases(run.w, { pace: pace() });
  strip($('pl-strip'), run.est);
  $('pl-strip').hidden = !!run.w.free;
}

/** Fecha o bloco de distância em `took` segundos. O resto do treino passa a ter hora certa. */
function closeStretch(pos, took) {
  logTime(pos);
  run.w.took = Math.max(1, took);
  run.phases = buildPhases(run.w, { open: true });
  run.cues = buildCues(run.phases, run.w.byTime);
  run.total = totalOf(run.phases);
  run.nextCue = run.cues.findIndex((c) => c.t >= pos - 0.05);
  if (run.nextCue < 0) run.nextCue = run.cues.length;
  estimate();
  persist();
}

function followDistance(pos) {
  if (run.w.free) {
    const km = Math.floor((run.track?.distance ?? 0) / 1000);
    if (km > run.said) { run.said = km; if (km <= MAX_KM) playCue(`km${km}`); }
    return;
  }
  const p = openStretch(pos);
  if (!p) return;
  const m = covered();
  if (m >= p.m) { closeStretch(pos, pos - p.start); return; }
  // Avisos no mesmo ponto tocam em sequência.
  let delay = 0;
  for (const c of distanceCues(p.m).slice(run.said)) {
    if (c.at > m) break;
    run.said++;
    if (m - c.at < 200) { playCue(c.name, delay); delay += 1.9; }
  }
  const quiet = run.track?.silence(Date.now() / 1000) ?? null;
  if ((quiet === null ? pos - p.start > 15 : quiet > GAP) && Date.now() - run.quietAt > 60000) {
    run.quietAt = Date.now();
    playCue('semgps');
  }
}

function tick() {
  if (!run) return;
  const pos = position();
  if (!run.paused) followDistance(pos);
  if (!run.paused && ctx?.state === 'running') {
    // Agenda com até 1 s de antecedência no relógio de áudio, que é preciso.
    while (run.nextCue < run.cues.length && run.cues[run.nextCue].t <= pos + 1) {
      const c = run.cues[run.nextCue++];
      if (c.t > pos - 1) playCue(c.name, c.t - pos);
    }
  }
  if (!run.paused) logTime(pos);
  keepSafe();
  draw();
}

function draw() {
  const pos = position();
  const lead = pos < 0;
  const extra = pos >= run.total;
  const i = lead ? -1 : extra ? run.phases.length : phaseAt(run.phases, pos);
  const p = run.phases[i];
  const next = run.phases[i + 1];
  const open = openStretch(pos);
  const player = $('player');
  if (run.shown !== i) {
    const first = run.shown === null;
    run.shown = i;
    player.dataset.phase = extra ? 'extra' : p?.type ?? 'aquecer';
    $('phase').textContent = extra ? 'Tempo extra' : p ? TYPES[p.type] : 'Prepare-se';
    $('next').textContent = extra ? 'O treino só termina quando você finalizar' : next ? `Depois: ${TYPES[next.type].toLowerCase()} ${next.m ? kmText(next.m) : fmt(next.dur)}` : 'Último bloco';
    $('round').textContent = extra ? 'Blocos concluídos' : p?.round && run.w.repeats > 1 ? `Volta ${p.round} de ${run.w.repeats}` : run.w.name;
    if (run.w.free) $('next').textContent = p ? 'Finalize quando quiser' : 'Depois: correr até você finalizar';
    if (open) $('next').textContent = `km até completar ${kmText(open.m)}`;
    controls();
    tint();
    player.classList.remove('flash');
    if (!first) { void player.offsetWidth; player.classList.add('flash'); }
  }
  player.toggleAttribute('data-open', !!open);
  player.toggleAttribute('data-free', !!run.w.free);
  const clock = open ? fmtKm(Math.max(0, open.m - covered())) : extra ? `+${fmt(Math.floor(pos - run.total))}` : run.w.free && !lead ? fmt(Math.floor(pos)) : fmt(Math.ceil(lead ? -pos : p.end - pos));
  setClock(clock);
  // A barra enche conforme o bloco passa.
  $('level').style.transform = `scaleX(${run.w.free ? 0 : open ? Math.min(1, covered() / open.m) : p ? (pos - p.start) / p.dur : 0})`;
  $('by-time').hidden = !open || !troubled();
  $('left').textContent = run.w.free ? '' : metersIn(run.w) && !run.w.took ? `Tempo ${fmt(sum(run.done))}` : extra ? `Total ${fmt(sum(run.done))}` : `Faltam ${fmt(Math.ceil(run.total - Math.max(0, pos)))}`;
  $('head').style.width = `${Math.min(1, Math.max(0, headAt(pos, i, open))) * 100}%`;
  dress($('pause'), run.paused ? 'Continuar' : 'Pausar');
  drawGps();
  $('mini').dataset.phase = $('player').dataset.phase;
  $('mini-phase').textContent = $('phase').textContent;
  $('mini-next').textContent = run.paused ? 'Pausado. Voltar ao timer' : soundOff() ? 'Som interrompido. Toque aqui' : extra ? 'Falta finalizar o treino' : 'Voltar ao timer';
  $('mini-clock').textContent = clock;
  $('warn').textContent = soundOff() ? 'Som interrompido. Toque na tela para religar.'
    : wakeFailed ? 'A tela pode apagar sozinha. Desative o Bloqueio Automático nos Ajustes.' : '';
}

/** Parte do treino já feita, de 0 a 1. Na distância, vale o quanto já andou dela. */
function headAt(pos, i, open) {
  if (!open) return run.w.took || !metersIn(run.w) ? pos / run.total : pos / totalOf(run.est);
  const e = run.est[i];
  return (e.start + Math.min(1, covered() / open.m) * e.dur) / totalOf(run.est);
}
/** GPS sem permissão ou sem sinal. */
const troubled = () => !!gpsError || !((run.track?.silence(Date.now() / 1000) ?? Infinity) <= GAP);
$('by-time').onclick = () => {
  const pos = position();
  const p = run && openStretch(pos);
  if (!p) return;
  run.w.byTime = true;
  closeStretch(pos, pos - p.start + (Math.max(0, p.m - covered()) / 1000) * pace());
  run.shown = null;
  tick();
};

function setClock(text) {
  $('clock').textContent = text;
  $('clock').className = text.length > 5 ? 'hour' : text.length > 4 ? 'long' : '';
}

function soundOff() {
  if (!ctx || run.paused) return false;
  return needTap || ctx.state !== 'running';
}

// O iOS só religa o som no fim de um toque (touchend ou click), não no começo.
function reviveSound() {
  if (!run || !soundOff()) return;
  unlockAudio().catch(() => false).then(() => { if (run && !run.paused) seek(position()); });
}
document.addEventListener('touchend', reviveSound);
document.addEventListener('click', reviveSound);

/** Faixa com o treino em andamento, em qualquer tela fora do timer. */
function showMini() {
  const on = !!run && $('player').hidden;
  $('mini').hidden = !on;
  document.body.classList.toggle('running', on);
}
$('mini').onclick = () => { if (!run) return; show('player'); setLocked(false); tick(); };
$('browse').onclick = () => renderHome();

/** Só a pessoa chama, pelo botão Finalizar. `plannedOnly` deixa o tempo extra de fora. */
function finish(plannedOnly) {
  if (!run) return;
  if (!run.paused) logTime(position());
  clearInterval(timer);
  clearTimeout(relock);
  silence();
  letSleep();
  stopGps();
  localStorage.removeItem('andamento');
  const total = sum(plannedOnly ? run.atEnd.done : run.done);
  pending = null;
  const item = record({ ...run, completed: true }, plannedOnly);
  run = null;
  const player = $('player');
  player.classList.remove('locked', 'flash');
  $('phase').textContent = 'Concluído';
  player.dataset.phase = 'fim';
  tint();
  player.removeAttribute('data-open');
  $('level').style.transform = 'scaleX(0)';
  setClock(fmt(total));
  if (item) {
    const d = new Date(item.start);
    const n = monthSummary(logs, d.getFullYear(), d.getMonth()).count;
    $('next').textContent = `Salvo no registro: ${countText(n)} em ${d.toLocaleDateString('pt-BR', { month: 'long' })}${pending ? '. Falta dizer, na tela Treinos, se ele conta para o plano' : ''}`;
  } else {
    $('next').textContent = 'Não foi salvo no registro: só contam treinos de 1 minuto ou mais';
  }
  $('warn').textContent = $('left').textContent = $('gps-msg').textContent = '';
  $('gps').hidden = !item?.gps;
  if (item?.gps) {
    $('gps-km').textContent = fmtKm(item.gps.m);
    $('gps-unit').textContent = 'km';
    $('gps-pace').textContent = fmtPace(item.gps.moving / (item.gps.m / 1000));
  }
  $('head').style.width = '100%';
  dress($('pause'), 'Voltar aos treinos');
  controls();
  refresh();
}

let noticeTimer;
/** Aviso no topo da lista, com um botão opcional. */
function notice(text, action, run) {
  // O aviso cobre o fim da página: reserva a altura dele para a lista poder rolar até o fim.
  const reserve = () => document.body.style.setProperty('--notice', `${$('notice').offsetHeight}px`);
  const clear = () => { $('notice').replaceChildren(); reserve(); };
  $('notice').replaceChildren(el('span', { textContent: text }),
    ...(action ? [el('button', { className: 'btn', textContent: action, onclick: () => { clear(); run(); } })] : []));
  reserve();
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(clear, 10000);
}

function endRun() {
  if (run) {
    if (!run.paused) logTime(position());
    const item = record({ ...run, completed: inExtra() });
    notice(item ? 'Treino encerrado e salvo no registro.' : 'Treino encerrado com menos de 1 minuto: não foi salvo no registro.');
  }
  clearInterval(timer);
  clearTimeout(relock);
  silence();
  letSleep();
  stopGps();
  run = null;
  localStorage.removeItem('andamento');
}

function leave() {
  endRun();
  renderHome();
}

/* ---------- Trava ---------- */
/** Mostra só os botões que servem agora: nos blocos, no tempo extra ou no fim. */
function controls() {
  const extra = inExtra();
  for (const id of ['prev', 'skip', 'stop']) $(id).hidden = !run || extra;
  for (const id of ['lock', 'browse']) $(id).hidden = !run;
  if (!run) $('by-time').hidden = true;
  $('end').hidden = !extra;
  $('end-plan').hidden = !extra || !!run?.w.free;
  $('pause').classList.toggle('big', !extra);
  $('see-log').hidden = !!run;
}
$('end').onclick = () => finish(false);
$('end-plan').onclick = () => finish(true);

function setLocked(on) {
  $('player').classList.toggle('locked', on);
  controls();
  dress($('stop'), 'Encerrar');
  clearTimeout(relock);
  if (!on) armRelock();
}
// Destravou e esqueceu: trava sozinho depois de 10 s, exceto em pausa.
function armRelock() {
  clearTimeout(relock);
  relock = setTimeout(() => { if (run && !run.paused) setLocked(true); }, 10000);
}

const HOLD = 2000;
const unlock = $('unlock');
const fingers = new Set();
let hold = null;
function cancelHold() {
  clearTimeout(hold?.t);
  hold = null;
  unlock.classList.remove('holding');
}
$('player').addEventListener('pointerdown', (e) => {
  if (run) keepAwake();
  fingers.add(e.pointerId);
  if (!$('player').classList.contains('locked')) { armRelock(); return; }
  cancelHold(); // mais de um ponto de contato é bolso, não dedo
  if (fingers.size > 1 || !unlock.contains(e.target)) return;
  hold = { x: e.clientX, y: e.clientY, t: setTimeout(() => { cancelHold(); setLocked(false); }, HOLD) };
  unlock.classList.add('holding');
});
addEventListener('pointermove', (e) => {
  if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 40) cancelHold();
});
for (const type of ['pointerup', 'pointercancel']) {
  addEventListener(type, (e) => { fingers.delete(e.pointerId); cancelHold(); });
}
$('player').addEventListener('contextmenu', (e) => e.preventDefault());
$('player').addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

$('lock').onclick = () => setLocked(true);
$('pause').onclick = () => {
  if (!run) { renderHome(); return; }
  if (run.paused) {
    run.anchor = Date.now() - run.at * 1000; // o tempo parado não conta como treino
    run.paused = false;
    seek(run.at);
    const at = run;
    unlockAudio().catch(() => false).then(() => { if (run === at && !run.paused) seek(position()); });
    keepAwake();
    setLocked(true);
  } else {
    const pos = position();
    run.paused = true;
    seek(pos);
    letSleep();
  }
  tick();
};
const jump = (to) => { seek(to); tick(); };
$('skip').onclick = () => {
  const p = openStretch(position());
  if (p) { closeStretch(position(), position() - p.start); tick(); return; }
  const i = position() < 0 ? -1 : phaseAt(run.phases, position());
  jump(run.phases[i + 1]?.start ?? run.total);
};
$('prev').onclick = () => {
  const pos = position();
  const i = Math.max(0, phaseAt(run.phases, pos));
  const last = run.phases[i - 1];
  if (last?.m && !run.w.byTime && covered() < last.m && pos - run.phases[i].start <= 3) {
    // Pulou sem querer: a distância continua de onde parou.
    seek(last.start);
    delete run.w.took;
    run.phases = buildPhases(run.w, { open: true });
    run.cues = buildCues(run.phases);
    run.total = totalOf(run.phases);
    jump(last.start);
    return;
  }
  jump(pos - run.phases[i].start > 3 || i === 0 ? run.phases[i].start : run.phases[i - 1].start);
};
$('stop').onclick = () => {
  if ($('stop').textContent === 'Encerrar') dress($('stop'), 'Encerrar mesmo?');
  else leave();
};

document.addEventListener('visibilitychange', () => {
  if (ctx) needTap = true;
  if (document.hidden || !run) return;
  cancelHold();
  fingers.clear();
  if (!run.paused) {
    seek(position());
    ctx?.resume?.().catch(() => {});
    keepAwake();
    watchGps();
  }
  tick();
});

$('resume-yes').onclick = () => {
  const s = savedSession();
  if (!s) { renderHome(); return; }
  start(s.w, s);
};
$('resume-end').onclick = async () => {
  const s = savedSession();
  if (!s) { renderHome(); return; }
  addSpan(openEnded(s.phases), s.mark, s.until, s.done);
  const old = s.gps && await loadTrack(s.id).catch(() => null);
  if (!savedSession()) return;
  record({ ...s, completed: true, track: old ? createTrack(old) : null });
  localStorage.removeItem('andamento');
  renderHome();
};
$('resume-no').onclick = () => { if ($('resume-no').textContent === 'Descartar') { dress($('resume-no'), 'Descartar mesmo?'); return; } const s = savedSession(); if (s?.id) dropTrack(s.id).catch(() => {}); localStorage.removeItem('andamento'); renderHome(); };

// Cronômetro escuro: só deste aparelho.
$('dark').checked = load('cronometro-escuro', false);
$('dark').onchange = () => { save('cronometro-escuro', $('dark').checked); $('player').classList.toggle('dark', $('dark').checked); };
$('player').classList.toggle('dark', $('dark').checked);

$('install').hidden = standalone;
$('safari').hidden = !/CriOS|FxiOS|EdgiOS/.test(navigator.userAgent);
if ('serviceWorker' in navigator) {
  const sw = navigator.serviceWorker;
  const updating = !!sw.controller;
  sw.register('sw.js').then((reg) => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !run) reg.update().catch(() => {}); });
  }).catch(() => {});
  // Versão nova pronta: recarrega só na lista de treinos, nunca no meio de um treino ou edição.
  sw.addEventListener('controllerchange', () => { if (updating && !run && !$('home').hidden) location.reload(); });
}
renderHome();
if (account) sync();
