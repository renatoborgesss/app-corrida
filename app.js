import { LEAD, TYPES, buildPhases, buildCues, totalOf, phaseAt, fmt, addSpan, openEnded, monthSummary, mergeLogs, mergeWorkouts, cleanWorkout, placeWorkouts, unsentWorkout, applyWorkouts, pinnedFirst, copyName, MODELS, applyRemote } from './core.js';
import { createTrack, fmtKm, fmtPace, cleanPoints, packPoints, unpackPoints, GAP } from './gps.js';
import { drawRoute, gpx } from './map.js';
import { PROGRAMS, MAX_WEEKS, MAX_SESSIONS, fromModel, validProgram, cleanProgram, progress } from './programs.js';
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
const load = (k, fallback) => {
  try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; }
};
const save = (k, v) => {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento: segue só na memória */ }
};
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/* ---------- Treinos ---------- */
const B = (type, dur) => ({ type, dur });
let workouts = placeWorkouts(load('treinos', null) ?? [
  { id: 'iniciante', name: 'Primeiras corridas', warmup: 300, blocks: [B('correr', 60), B('caminhar', 120)], repeats: 7, cooldown: 240 },
  { id: 'corrida-tiro', name: 'Corrida com tiro', warmup: 300, blocks: [B('correr', 120), B('caminhar', 60), B('tiro', 180), B('caminhar', 60)], repeats: 3, cooldown: 300 },
  { id: 'teste', name: 'Teste rápido', warmup: 0, blocks: [B('correr', 15), B('caminhar', 10), B('tiro', 10)], repeats: 1, cooldown: 0 },
].map((w) => ({ ...w, sample: true })));

function strip(box, phases) {
  box.querySelectorAll('span').forEach((n) => n.remove());
  for (const p of phases) {
    const s = el('span');
    s.dataset.phase = p.type;
    s.style.flex = `${p.dur} 0 0`;
    box.append(s);
  }
}

function summary(w) {
  const seq = w.blocks.map((b) => `${TYPES[b.type].toLowerCase()} ${fmt(b.dur)}`).join(', ');
  return `${w.repeats > 1 ? `${w.repeats} vezes: ` : ''}${seq}`;
}

function show(id) {
  for (const s of ['home', 'picker', 'editor', 'day', 'programs', 'program', 'progedit', 'log', 'settings', 'player']) $(s).hidden = s !== id;
  document.body.classList.toggle('tabbed', ['home', 'log', 'settings'].includes(id));
  document.querySelectorAll('#tabs button').forEach((b) => { if (b.dataset.go === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  scrollTo(0, 0);
  showMini();
}

const saveWorkouts = () => { workouts = placeWorkouts(workouts); save('treinos', workouts); };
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

/** Opções do treino. No cartão pequeno, incluem o Editar, que no grande já está à vista. */
function options(w, small) {
  const item = (textContent, run, className = 'btn') => el('button', { className, textContent, onclick: () => { openMenu = null; run(w); } });
  const box = el('div', { className: 'row opts', hidden: openMenu !== w.id },
    ...(small ? [item('Editar', (x) => openEditor(x))] : []),
    item('Duplicar', duplicate),
    item(w.pin ? 'Desafixar' : 'Fixar', togglePin),
    item('Excluir', removeWorkout, `btn${small ? ' danger' : ''}`));
  box.id = `op-${w.id}`;
  return box;
}

function moreButton(w, className) {
  const more = iconButton('mais', `Mais opções de ${w.name}`, `dots ${className}`);
  more.setAttribute('aria-expanded', openMenu === w.id);
  more.setAttribute('aria-controls', `op-${w.id}`);
  more.onclick = () => {
    openMenu = openMenu === w.id ? null : w.id;
    document.querySelectorAll('#home .opts').forEach((o) => { o.hidden = o.id !== `op-${openMenu}`; });
    document.querySelectorAll('#home [aria-expanded]').forEach((x) => x.setAttribute('aria-expanded', x === more && openMenu === w.id));
    if (openMenu) clearDock($(`op-${w.id}`));
  };
  return more;
}

/** Rola a tela se o menu aberto ficar atrás da barra de abas, do treino em andamento ou do aviso. */
function clearDock(menu) {
  const tops = ['tabs', 'mini', 'notice'].map((id) => $(id).getBoundingClientRect()).filter((b) => b.height).map((b) => b.top);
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

/** O primeiro da lista, fixado ou não, ganha o cartão grande. */
function heroCard(w, today) {
  const inProgram = today?.program;
  const phases = buildPhases(w);
  const bar = el('div', { className: 'strip' });
  strip(bar, phases);
  const pill = (textContent) => el('span', { textContent });
  return [
    el('div', { className: 'pills' }, pill(fmt(totalOf(phases))), ...(w.repeats > 1 ? [pill(`${w.repeats} voltas`)] : []), ...(today ? [pill('Hoje')] : w.pin ? [pill('Fixado')] : []), ...(inProgram ? [] : [moreButton(w, 'light')])),
    el('h2', { textContent: w.name }),
    bar,
    el('p', { className: 'sum', textContent: `${inProgram ? `${stepText(today.next)}. ` : ''}${summary(w)}` }),
    el('div', { className: 'row' },
      el('button', { className: 'btn start', textContent: 'Começar', onclick: (e) => begin(w, e.currentTarget) }),
      inProgram ? el('button', { className: 'btn edit long', textContent: 'Programa', onclick: () => openProgram(inProgram.id) })
        : el('button', { className: 'btn edit', textContent: 'Editar', onclick: () => openEditor(w) })),
    ...(inProgram ? [] : [options(w)]),
  ];
}

function smallCard(w) {
  const phases = buildPhases(w);
  const bar = el('div', { className: 'strip' });
  strip(bar, phases);
  const sub = [w.repeats > 1 ? `${w.repeats} voltas` : '1 volta', ...(w.pin ? ['fixado'] : [])].join(', ');
  return el('li', {},
    el('div', { className: 'head' },
      el('div', {}, el('b', { textContent: w.name }), el('small', { textContent: sub })),
      el('span', { className: 'num', textContent: fmt(totalOf(phases)) }),
      iconButton('play', `Começar ${w.name}`, 'light', (e) => begin(w, e.currentTarget)),
      moreButton(w, '')),
    bar,
    options(w, true));
}

function renderList() {
  const today = ranToday() ? null : planOf(new Date().getDay());
  // O treino de hoje, se houver, vai para o cartão grande.
  const order = pinnedFirst(workouts);
  const first = today ?? (order[0] && { w: order[0] });
  const rest = order.filter((w) => w !== first?.w);
  $('empty').hidden = workouts.length > 0;
  $('hero').replaceChildren(...(first ? heroCard(first.w, today) : []));
  renderProgramRow();
  $('list').replaceChildren(...rest.map(smallCard));
}

function renderHome() {
  renderList();
  const s = run ? null : savedSession();
  $('resume').hidden = !s;
  if (s) {
    $('resume-text').textContent = s.ended ? `Falta finalizar o treino “${s.w.name}”. Ele tem ${fmt(sum(addSpan(openEnded(buildPhases(s.w)), s.mark, s.until, { ...s.done })))}.`
      : 'Você tem um treino em andamento.';
    $('resume-end').hidden = !s.ended;
    $('resume-yes').hidden = s.old; // horas depois, continuar somaria o tempo em que o app ficou fechado
  }
  refresh();
  show('home');
}

/** Semana de segunda a domingo, com os dias em que houve treino e os planejados. Tocar em um dia planeja. */
function renderWeek() {
  const now = new Date();
  const ran = new Set(logs.map((i) => new Date(i.start).toDateString()));
  $('week').replaceChildren(...['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((letter, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) + i);
    const on = ran.has(d.toDateString());
    const today = d.toDateString() === now.toDateString();
    const plan = planOf(d.getDay());
    const day = el('button', { className: `${on ? 'on' : plan ? 'planned' : ''}${today ? ' today' : ''}`, onclick: () => openDay(d.getDay()) },
      el('small', { textContent: letter }), el('b', { textContent: d.getDate() }), el('i', {}, ...(on ? [icon('ok')] : [])));
    day.setAttribute('aria-label', `${d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric' })}${today ? ', hoje' : ''}${on ? ', treino feito' : ''}${plan ? `, planejado: ${plan.w.name}` : ''}. Planejar`);
    return day;
  }));
  $('week-msg').hidden = Object.values(prefs.days ?? {}).some(Boolean);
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
const savePrograms = () => { programs = placeWorkouts(programs); save('programas', programs); };
const followed = () => programs.find((p) => p.id === prefs.program);
const ranToday = () => { const d = new Date().toDateString(); return logs.some((i) => new Date(i.start).toDateString() === d); };
const stepText = ({ week, place, of }) => `Semana ${week}, treino ${place} de ${of}`;
/** O treino do programa pronto para começar: ao finalizar, ele mesmo se marca como feito. */
const playable = (p, item) => ({ ...item, program: p.id, session: item.id });

/** O que está planejado para um dia da semana: { w, program?, next? } ou null. */
function planOf(day) {
  const v = prefs.days?.[day];
  if (v !== FROM_PROGRAM) { const w = workouts.find((x) => x.id === v); return w ? { w } : null; }
  const program = followed();
  const next = program && progress(program).next;
  return next ? { w: playable(program, next.item), program, next } : null;
}

function setDay(day, value) {
  const { [day]: old, ...days } = prefs.days ?? {};
  changePrefs({ days: value ? { ...days, [day]: value } : days });
  sync();
}

function openDay(day) {
  $('day-name').textContent = cap(dayName(day));
  const program = followed();
  const now = prefs.days?.[day] ?? '';
  const known = now === FROM_PROGRAM ? !!program : workouts.some((w) => w.id === now);
  const choice = (value, title, sub) => {
    const on = value === (known ? now : '');
    const b = el('button', { onclick: () => { setDay(day, value); renderHome(); } },
      el('span', {}, el('b', { textContent: title }), ...(sub ? [el('small', { textContent: sub })] : [])), ...(on ? [icon('ok')] : []));
    b.setAttribute('aria-pressed', on);
    return el('li', {}, b);
  };
  const next = program && progress(program).next;
  $('day-list').replaceChildren(
    choice('', 'Descanso', 'Nenhum treino neste dia'),
    ...(program ? [choice(FROM_PROGRAM, 'Próximo treino do programa', next ? `${program.name}. ${stepText(next)}` : `${program.name}, concluído`)] : []),
    ...pinnedFirst(workouts).map((w) => choice(w.id, w.name, fmt(totalOf(buildPhases(w))))));
  show('day');
}
$('day-back').onclick = () => renderHome();

const changeProgram = (id, change) => {
  programs = programs.map((p) => (p.id === id ? changed({ ...p, ...change(p) }) : p));
  savePrograms();
};
function markSession(id, session, at) {
  changeProgram(id, ({ done: { [session]: old, ...done } }) => ({ done: at ? { ...done, [session]: at } : done }));
}

function renderProgramRow() {
  const p = followed();
  const s = p && progress(p);
  $('prog-row').replaceChildren(
    el('span', {}, el('b', { textContent: p ? p.name : 'Programas de semanas' }),
      el('small', { textContent: !p ? 'Um plano que evolui a cada semana' : s.next ? `${stepText(s.next)}. ${s.count} de ${s.total} feitos` : 'Programa concluído' })),
    icon('vai'));
}
$('prog-row').onclick = () => { if (followed()) openProgram(prefs.program); else renderPrograms(); };

const weeksText = (p) => `${p.weeks.length} ${p.weeks.length === 1 ? 'semana' : 'semanas'}`;
function renderPrograms() {
  const card = (name, sub, about, onclick) => el('li', {}, el('button', { className: 'model', onclick },
    el('span', { className: 'head' }, el('b', { textContent: name }), el('span', { className: 'num', textContent: sub })), el('span', { className: 'about', textContent: about })));
  $('prog-mine').replaceChildren(...programs.map((p) => {
    const s = progress(p);
    return card(p.name, `${s.count}/${s.total}`, `${weeksText(p)}${p.id === prefs.program ? ', seguindo agora' : ''}`, () => openProgram(p.id));
  }));
  $('prog-models').replaceChildren(...PROGRAMS.map((m) => card(m.name, `${m.weeks.length} sem`, m.about, () => addProgram(fromModel(m, newId)))));
  show('programs');
}
$('progs-back').onclick = () => renderHome();
$('prog-blank').onclick = () => editProgram(null);

function addProgram(p) {
  programs.push(changed({ ...p, pos: (programs.at(-1)?.pos ?? 0) + 1 }));
  savePrograms();
  openProgram(p.id);
  sync();
}

let shown = null; // programa aberto
function openProgram(id) {
  shown = id;
  $('prog-del').textContent = 'Excluir';
  renderProgram();
  show('program');
}

function renderProgram() {
  const p = programs.find((x) => x.id === shown);
  if (!p) { renderPrograms(); return; }
  const s = progress(p);
  const on = p.id === prefs.program;
  $('prog-name').textContent = p.name;
  $('prog-count').textContent = `${s.count} de ${s.total} treinos feitos em ${weeksText(p)}`;
  $('prog-bar').value = s.count / s.total;
  $('prog-follow').textContent = on ? 'Parar de seguir' : 'Seguir este programa';
  $('prog-days-box').hidden = !on;
  $('prog-days').replaceChildren(...WEEKDAYS.map((n) => {
    const active = prefs.days?.[n] === FROM_PROGRAM;
    const b = el('button', { textContent: dayName(n)[0].toUpperCase(), onclick: () => { setDay(n, active ? '' : FROM_PROGRAM); renderProgram(); } });
    b.setAttribute('aria-label', cap(dayName(n)));
    b.setAttribute('aria-pressed', active);
    return b;
  }));
  $('prog-weeks').replaceChildren(...p.weeks.flatMap(({ items }, i) => [
    el('h2', {}, `Semana ${i + 1}`, el('small', { textContent: `${items.filter((x) => p.done[x.id]).length} de ${items.length}` })),
    ...items.map((item) => {
      const done = !!p.done[item.id];
      const next = item === s.next?.item;
      const phases = buildPhases(item);
      const bar = el('div', { className: 'strip' });
      strip(bar, phases);
      return el('details', { className: `card session${done ? ' done' : next ? ' next' : ''}`, open: next },
        el('summary', {}, el('i', {}, ...(done ? [icon('ok')] : [])),
          el('span', {}, el('b', { textContent: item.name })), el('span', { className: 'num', textContent: fmt(totalOf(phases)) })),
        el('div', { className: 'more' }, bar, el('p', { textContent: summary(item) }), el('div', { className: 'row' },
          el('button', { className: 'btn light', textContent: 'Começar', onclick: (e) => begin(playable(p, item), e.currentTarget) }),
          el('button', { className: 'btn', textContent: done ? 'Desmarcar' : 'Marcar como feito', onclick: () => { markSession(p.id, item.id, done ? 0 : Date.now()); renderProgram(); sync(); } }))));
    })]));
}
$('prog-back').onclick = () => renderPrograms();
$('prog-follow').onclick = () => {
  const stop = shown === prefs.program;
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
  if ($('prog-del').textContent === 'Excluir') { $('prog-del').textContent = 'Excluir mesmo?'; return; }
  const gone = programs.find((p) => p.id === shown);
  programs = programs.filter((p) => p !== gone);
  savePrograms();
  const owner = gone.up ?? account?.uid;
  if (owner) forget('programs', gone.id, owner);
  renderPrograms();
  sync();
};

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
    ...from.map((w, i) => el('option', { value: i, textContent: `${w.name}, ${fmt(totalOf(buildPhases(w)))}` })));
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
        el('span', { className: 'num', textContent: fmt(totalOf(buildPhases(item))) }), drop);
    })),
    sessionPicker(items, i + 1),
    el('div', { className: 'row' },
      el('button', { className: 'btn', textContent: 'Repetir semana', disabled: plan.weeks.length >= MAX_WEEKS, onclick: () => {
        plan.weeks.splice(i + 1, 0, { items: items.map((x) => ({ ...structuredClone(x), id: newId() })) });
        renderPlan();
      } }),
      el('button', { className: 'btn', textContent: 'Remover semana', disabled: plan.weeks.length === 1, onclick: () => { plan.weeks.splice(i, 1); renderPlan(); } })))));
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
const saveLogs = () => save('registros', { v: 1, items: logs });
// Ajustes: `at` é a hora da última mudança (0 se nunca mexeu) e `up` a conta que já os tem.
let prefs = load('ajustes', null) ?? { gps: load('gps', true), at: load('gps', null) === null ? 0 : 1 };
function setPrefs(next) {
  prefs = next;
  save('ajustes', prefs);
  $('use-gps').checked = prefs.gps;
  labelGps();
}
const changePrefs = (change) => setPrefs({ ...prefs, up: undefined, ...change, at: Date.now() });
const labelGps = () => { $('gps-label').textContent = $('use-gps').checked ? 'GPS ligado' : 'GPS desligado'; };
setPrefs(prefs);
let account = load('conta', null); // { uid, email } de quem entrou
let removed = load('apagados', []); // [{ kind, id, uid }] ainda não apagados na conta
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
  const item = {
    id: id ?? newId(), start: startedAt, name: w.name, completed,
    done: Object.fromEntries(Object.entries(done).map(([k, v]) => [k, Math.min(86400, Math.round(v))])),
    ...(gps && { gps }),
  };
  logs.push(item);
  saveLogs();
  if (completed && w.program) markSession(w.program, w.session, startedAt);
  navigator.storage?.persist?.().catch(() => {});
  if (gps) {
    // A rota só sobe depois de inteira no aparelho.
    writing.add(id);
    saveTrack(id, route).then(readRoutes, routeFailed).finally(() => { writing.delete(id); refresh(); sync(); });
  }
  sync();
  return item;
}

function openLog(y, m) {
  openItem = null;
  if (streetsFailed) forgetMaps(); // tenta buscar as ruas outra vez
  renderLog(y, m);
  show('log');
}

/** Tempo somado do mês, curto o bastante para um número grande. */
function longTime(sec) {
  const min = Math.round(sec / 60);
  return min < 60 ? [String(min), 'min no total'] : [`${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`, 'no total'];
}
let openItem = null; // corrida com os detalhes abertos

function renderLog(y, m) {
  view = { y, m };
  const s = monthSummary(logs, y, m);
  const now = new Date();
  $('log-month').textContent = monthName(y, m);
  $('log-next').disabled = y === now.getFullYear() && m === now.getMonth();
  $('log-count').textContent = s.count;
  $('log-count-unit').textContent = s.count === 1 ? 'treino' : 'treinos';
  $('log-km-box').hidden = !s.distance;
  $('log-km').textContent = (s.distance / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  $('log-total-box').hidden = !s.count;
  [$('log-total').textContent, $('log-total-unit').textContent] = longTime(s.total);
  $('log-time').textContent = s.count ? `${longTime(s.running)[0]}${s.running < 3570 ? ' min' : ''} correndo` : 'Nenhum treino neste mês.';
  const blanks = Array.from({ length: new Date(y, m, 1).getDay() }, () => el('span'));
  const days = Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => {
    const n = s.days[i + 1] || 0;
    const d = el('span', { textContent: i + 1, className: n ? 'on' : '' });
    if (n) d.setAttribute('aria-label', `Dia ${i + 1}: ${countText(n)}`);
    return d;
  });
  $('log-days').replaceChildren(...['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((t) => el('b', { textContent: t })), ...blanks, ...days);
  $('streets').hidden = streets || !s.items.some((i) => i.gps);
  near.disconnect();
  $('log-list').replaceChildren(...s.items.map((it) => {
    const del = el('button', { className: 'btn danger', textContent: 'Apagar' });
    del.onclick = () => {
      if (del.textContent === 'Apagar') { del.textContent = 'Apagar mesmo?'; return; }
      const gone = logs.find((x) => x.id === it.id);
      if (gone?.up) forget('runs', it.id, gone.up);
      logs = logs.filter((x) => x.id !== it.id);
      dropTrack(it.id).catch(() => {});
      saveLogs();
      renderLog(y, m);
      sync();
    };
    const start = new Date(it.start);
    const when = start.toLocaleString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    const { gps } = it;
    const more = el('div', { className: 'more', id: `corrida-${it.id}`, hidden: openItem !== it.id },
      el('p', { textContent: `${cap(when)}${it.completed ? '' : '. Encerrado antes do fim'}` }));
    if (gps) {
      more.append(el('p', { textContent: gpsText(gps) }),
        el('button', { className: 'btn gpx', textContent: 'Exportar GPX', hidden: !gpxFiles.has(it.id), onclick: () => deliver(gpxFiles.get(it.id)) }));
      if (streets) more.append(el('button', { className: 'btn', textContent: 'Esconder ruas', onclick: () => setStreets(false) }));
    }
    more.append(del);
    const row = el('button', { className: 'run', onclick: () => {
      more.hidden = !more.hidden;
      row.setAttribute('aria-expanded', !more.hidden);
      if (!more.hidden) openItem = it.id; else if (openItem === it.id) openItem = null;
    } },
      el('span', { className: 'day' }, el('span', { className: 'num', textContent: start.getDate() }), start.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')),
      el('span', { className: 'what' }, el('b', { textContent: it.name }), `${fmt(sum(it.done))}${gps?.moving ? `, ${fmtPace(gps.moving / (gps.m / 1000))} por km` : ''}`),
      ...(gps ? [el('span', { className: 'num' }, fmtKm(gps.m), el('small', { textContent: ' km' }))] : []));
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
  const file = new File([JSON.stringify({ app: 'ritmo', v: 2, items: logs.map(({ up, route, ...i }) => i), workouts: workouts.map(cleanWorkout), programs: programs.map(cleanProgram), days: prefs.days ?? {}, program: prefs.program ?? '', routes: routes ?? [] })], 'running-67-registro.json', { type: 'application/json' });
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

function reach() {
  return connect((user) => {
    cloudUser = user;
    account = user ? { uid: user.uid, email: user.email } : null;
    save('conta', account);
    refresh();
    if (user) sync();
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

/** Envia um item. A recusa da conta não pode travar os seguintes; a falta de rede para tudo. */
async function send(request, id) {
  try { await request; return true; } catch (e) {
    if (!['permission-denied', 'invalid-argument'].includes(e.code)) throw e;
    console.warn('recusado', id, e.code);
    return false;
  }
}

/** O que foi apagado aqui durante a espera não volta. */
async function fetchKind(uid, kind, current) {
  const before = current().map((i) => i.id);
  const remote = await cloud.list(uid, kind);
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
  for (const { id, start, name, done, completed, gps } of logs.filter((i) => !i.up)) {
    if (!await send(cloud.put(uid, 'runs', id, { start, name, done, completed, ...(gps && { gps }) }), id)) { refused++; continue; }
    if (logs.some((i) => i.id === id)) logs = logs.map((i) => (i.id === id ? { ...i, up: uid } : i));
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
    if (!await send(cloud.put(uid, name, id, { ...data, pos: w.pos, at }), id)) { refused++; continue; }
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
  if (remote && remote.at >= prefs.at) setPrefs({ gps: remote.gps === true, days: cleanDays(remote.days), program: remote.program ?? '', at: remote.at, up: uid });
  else if (prefs.at) {
    const { gps, at, days = {}, program = '' } = prefs;
    if (!await send(cloud.put(uid, 'settings', 'app', { gps, at, days, program }), 'app')) return 1;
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
      if (!await send(cloud.putRoute(uid, id, packPoints(here.points)), id)) { refused++; continue; }
    } else {
      const points = unpackPoints(await cloud.getRoute(uid, id));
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
    $('acc-msg').textContent = 'Não consegui falar com a conta agora. Tento de novo quando você voltar ao app com internet.';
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
  cloud.signIn().then(() => { $('acc-msg').textContent = ''; }, (e) => {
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
    $('acc-wipe').textContent = 'Apagar os dados deste aparelho';
    $('acc-msg').textContent = 'Você saiu. Uma cópia dos dados continua neste aparelho.';
    renderAccount();
  }, () => { $('acc-msg').textContent = 'Não consegui sair agora.'; });
};
$('acc-wipe').onclick = async () => {
  const b = $('acc-wipe');
  const ask = 'Apagar mesmo? Continua na sua conta';
  if (b.textContent !== ask) { b.textContent = ask; return; }
  const who = left;
  // Só sai daqui o que a conta já tem.
  const tracks = await allTracks().then((all) => new Set(all.map((t) => t.id)), () => null);
  const safe = (i) => i.up === who && (!i.gps || i.route === who || (tracks && !tracks.has(i.id)));
  const gone = logs.filter(safe);
  logs = logs.filter((i) => !safe(i));
  saveLogs();
  gone.forEach((i) => dropTrack(i.id).catch(() => {}));
  workouts = workouts.filter((w) => w.up !== who || w.dirty);
  saveWorkouts();
  programs = programs.filter((p) => p.up !== who || p.dirty);
  savePrograms();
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
  draft = w ? structuredClone(w)
    : { id: newId(), name: '', warmup: 300, blocks: [B('correr', 120), B('caminhar', 60)], repeats: 5, cooldown: 300 };
  $('ed-title').textContent = fresh ? 'Novo treino' : 'Editar treino';
  $('name').value = draft.name;
  $('del').hidden = fresh;
  back = custom?.back ?? (fresh ? renderPicker : renderHome);
  keep = custom?.keep ?? null;
  if (keep) $('del').hidden = true;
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
    li.append(sel, time, el('div', { className: 'ops' },
      el('button', { type: 'button', textContent: 'Subir', disabled: i === 0, onclick: move(-1) }),
      el('button', { type: 'button', textContent: 'Descer', disabled: i === draft.blocks.length - 1, onclick: move(1) }),
      el('button', { type: 'button', textContent: 'Remover', disabled: draft.blocks.length === 1, onclick: () => { draft.blocks.splice(i, 1); renderBlocks(); } })));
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
  draft.name = $('name').value.trim() || 'Meu treino';
  if (keep) { keep(cleanWorkout(draft)); return; }
  const now = workouts.find((w) => w.id === draft.id);
  const edited = changed({ ...now, ...cleanWorkout(draft), pos: now?.pos ?? (workouts[0]?.pos ?? 1) - 1 });
  workouts = now ? workouts.map((w) => (w === now ? edited : w)) : [edited, ...workouts];
  saveWorkouts();
  renderHome();
  sync();
  notice(`Treino “${draft.name}” salvo.`);
};
$('del').onclick = () => removeWorkout(draft);

/* ---------- Som ----------
   A sessão "ambient" pede ao iOS para misturar os avisos com a música de outro app.
   Em troca, o iOS silencia esse som com a tela bloqueada ou no modo silencioso. */
const NAMES = ['correr', 'caminhar', 'tiro', 'aquecer', 'desaquecer', 'fim', 'contagem'];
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
  await Promise.all(NAMES.map(async (n) => {
    buffers[n] ??= await mine.decodeAudioData((await files[n]).slice(0));
  }));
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
  report = `Running 67 v13 | ${Object.entries(log).map(([k, v]) => `${k}: ${v}`).join(' | ')} | instalado: ${standalone} | ${navigator.userAgent}`;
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
  $('gps-km').textContent = fmtKm(track.distance);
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
  w: run.w, anchor: run.anchor, paused: run.paused, at: run.at, startedAt: run.startedAt, done: run.done, mark: run.mark, id: run.id, gps: !!run.track,
  atEnd: run.atEnd, seen: Date.now(),
});

/** Acabaram os blocos e a pessoa ainda não finalizou. */
const inExtra = () => !!run && position() >= run.total;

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
  s.ended = pos >= totalOf(buildPhases(s.w));
  s.done ??= {};
  s.mark ??= pos;
  s.startedAt ??= s.anchor;
  // Fechado no tempo extra: só conta até a última vez que o app esteve aberto.
  const total = totalOf(buildPhases(s.w));
  s.until = s.paused ? s.at : Math.max(Math.min(pos, total), ((s.seen ?? 0) - s.anchor) / 1000);
  s.old = s.ended && Date.now() - (s.seen ?? 0) > 3600e3;
  return s;
}

/** Começa um treino; se já houver um em andamento, pede confirmação no próprio botão. */
function begin(w, button) {
  if (run && button.textContent !== 'Encerrar o atual?') {
    button.textContent = 'Encerrar o atual?';
    button.removeAttribute('aria-label');
    button.classList.add('ask');
    return;
  }
  endRun();
  start(w);
}

async function start(w, saved) {
  const phases = buildPhases(w);
  const id = saved?.id ?? newId();
  const track = (saved ? saved.gps : $('use-gps').checked) ? createTrack() : null;
  run = {
    w: structuredClone(w), phases, cues: buildCues(phases), total: totalOf(phases),
    anchor: Date.now() + LEAD * 1000, paused: false, at: -LEAD, nextCue: 0, shown: null,
    startedAt: Date.now(), done: {}, mark: 0, id, track, kept: Date.now(),
    ...(saved && { anchor: saved.anchor, paused: saved.paused, at: saved.at, startedAt: saved.startedAt, done: saved.done, mark: saved.mark, atEnd: saved.atEnd }),
  };
  const mine = run;
  strip($('pl-strip'), phases);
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

function tick() {
  if (!run) return;
  const pos = position();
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
  const player = $('player');
  if (run.shown !== i) {
    const first = run.shown === null;
    run.shown = i;
    player.dataset.phase = extra ? 'extra' : p?.type ?? 'aquecer';
    $('phase').textContent = extra ? 'Tempo extra' : p ? TYPES[p.type] : 'Prepare-se';
    $('next').textContent = extra ? 'O treino só termina quando você finalizar' : next ? `Depois: ${TYPES[next.type].toLowerCase()} ${fmt(next.dur)}` : 'Último bloco';
    $('round').textContent = extra ? 'Blocos concluídos' : p?.round && run.w.repeats > 1 ? `Volta ${p.round} de ${run.w.repeats}` : run.w.name;
    controls();
    player.classList.remove('flash');
    if (!first) { void player.offsetWidth; player.classList.add('flash'); }
  }
  const clock = extra ? `+${fmt(Math.floor(pos - run.total))}` : fmt(Math.ceil(lead ? -pos : p.end - pos));
  setClock(clock);
  // O cartão escurece de cima para baixo conforme o bloco passa.
  $('level').style.transform = `scaleY(${p ? (pos - p.start) / p.dur : 0})`;
  $('left').textContent = extra ? `Total ${fmt(sum(run.done))}` : `Faltam ${fmt(Math.ceil(run.total - Math.max(0, pos)))}`;
  $('head').style.width = `${Math.min(1, Math.max(0, pos / run.total)) * 100}%`;
  $('pause').textContent = run.paused ? 'Continuar' : 'Pausar';
  drawGps();
  $('mini').dataset.phase = $('player').dataset.phase;
  $('mini-phase').textContent = $('phase').textContent;
  $('mini-next').textContent = run.paused ? 'Pausado. Voltar ao timer' : soundOff() ? 'Som interrompido. Toque aqui' : extra ? 'Falta finalizar o treino' : 'Voltar ao timer';
  $('mini-clock').textContent = clock;
  $('warn').textContent = soundOff() ? 'Som interrompido. Toque na tela para religar.'
    : wakeFailed ? 'A tela pode apagar sozinha. Desative o Bloqueio Automático nos Ajustes.' : '';
}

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
  const item = record({ ...run, completed: true }, plannedOnly);
  run = null;
  const player = $('player');
  player.classList.remove('locked', 'flash');
  $('phase').textContent = 'Concluído';
  player.dataset.phase = 'fim';
  $('level').style.transform = 'scaleY(0)';
  setClock(fmt(total));
  if (item) {
    const d = new Date(item.start);
    const n = monthSummary(logs, d.getFullYear(), d.getMonth()).count;
    $('next').textContent = `Salvo no registro: ${countText(n)} em ${d.toLocaleDateString('pt-BR', { month: 'long' })}`;
  } else {
    $('next').textContent = 'Não foi salvo no registro: só contam treinos de 1 minuto ou mais';
  }
  $('warn').textContent = $('left').textContent = $('gps-msg').textContent = '';
  $('gps').hidden = !item?.gps;
  if (item?.gps) {
    $('gps-km').textContent = fmtKm(item.gps.m);
    $('gps-pace').textContent = fmtPace(item.gps.moving / (item.gps.m / 1000));
  }
  $('head').style.width = '100%';
  $('pause').textContent = 'Voltar aos treinos';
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
  for (const id of ['end', 'end-plan']) $(id).hidden = !extra;
  $('pause').classList.toggle('big', !extra);
  $('see-log').hidden = !!run;
}
$('end').onclick = () => finish(false);
$('end-plan').onclick = () => finish(true);

function setLocked(on) {
  $('player').classList.toggle('locked', on);
  controls();
  $('stop').textContent = 'Encerrar';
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
  const i = position() < 0 ? -1 : phaseAt(run.phases, position());
  jump(run.phases[i + 1]?.start ?? run.total);
};
$('prev').onclick = () => {
  const pos = position();
  const i = Math.max(0, phaseAt(run.phases, pos));
  jump(pos - run.phases[i].start > 3 || i === 0 ? run.phases[i].start : run.phases[i - 1].start);
};
$('stop').onclick = () => {
  if ($('stop').textContent === 'Encerrar') $('stop').textContent = 'Encerrar mesmo?';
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
  addSpan(openEnded(buildPhases(s.w)), s.mark, s.until, s.done);
  const old = s.gps && await loadTrack(s.id).catch(() => null);
  if (!savedSession()) return;
  record({ ...s, completed: true, track: old ? createTrack(old) : null });
  localStorage.removeItem('andamento');
  renderHome();
};
$('resume-no').onclick = () => { const s = savedSession(); if (s?.id) dropTrack(s.id).catch(() => {}); localStorage.removeItem('andamento'); renderHome(); };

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
