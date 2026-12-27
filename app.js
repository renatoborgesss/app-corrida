import { LEAD, TYPES, buildPhases, buildCues, totalOf, phaseAt, fmt, addSpan, openEnded, monthSummary, mergeLogs, mergeWorkouts, pinnedFirst, copyName, MODELS, applyRemote } from './core.js';
import { createTrack, fmtKm, fmtPace, cleanPoints, GAP } from './gps.js';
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
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/* ---------- Treinos ---------- */
const B = (type, dur) => ({ type, dur });
let workouts = load('treinos', null) ?? [
  { id: 'iniciante', name: 'Primeiras corridas', warmup: 300, blocks: [B('correr', 60), B('caminhar', 120)], repeats: 7, cooldown: 240 },
  { id: 'corrida-tiro', name: 'Corrida com tiro', warmup: 300, blocks: [B('correr', 120), B('caminhar', 60), B('tiro', 180), B('caminhar', 60)], repeats: 3, cooldown: 300 },
  { id: 'teste', name: 'Teste rápido', warmup: 0, blocks: [B('correr', 15), B('caminhar', 10), B('tiro', 10)], repeats: 1, cooldown: 0 },
];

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
  for (const s of ['home', 'picker', 'editor', 'log', 'settings', 'player']) $(s).hidden = s !== id;
  document.body.classList.toggle('tabbed', ['home', 'log', 'settings'].includes(id));
  document.querySelectorAll('#tabs button').forEach((b) => { if (b.dataset.go === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  scrollTo(0, 0);
  showMini();
}

const saveWorkouts = () => save('treinos', workouts);
let openMenu = null; // id do treino com as opções abertas

function duplicate(w) {
  const { pin, ...rest } = structuredClone(w);
  const copy = { ...rest, id: uid(), name: copyName(w.name, workouts.map((x) => x.name)) };
  workouts.splice(workouts.indexOf(w) + 1, 0, copy);
  saveWorkouts();
  renderHome();
  notice(`Treino “${copy.name}” criado.`, 'Editar', () => openEditor(copy));
}

function removeWorkout(w) {
  const at = workouts.findIndex((x) => x.id === w.id);
  const [gone] = workouts.splice(at, 1);
  saveWorkouts();
  renderHome();
  notice(`Treino “${gone.name}” excluído.`, 'Desfazer', () => {
    workouts.splice(at, 0, gone);
    saveWorkouts();
    renderHome();
  });
}

function togglePin(w) {
  if (w.pin) delete w.pin; else w.pin = true;
  saveWorkouts();
  renderHome();
}

/** Opções do treino. No cartão pequeno, incluem o Editar, que no grande já está à vista. */
function options(w, small) {
  const item = (textContent, run, className = 'btn') => el('button', { className, textContent, onclick: () => { openMenu = null; run(w); } });
  const box = el('div', { className: 'row opts', hidden: openMenu !== w.id },
    ...(small ? [item('Editar', openEditor)] : []),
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
    return el('li', {}, el('button', { className: 'model', onclick: () => openEditor({ ...structuredClone(w), id: uid() }, true) },
      el('span', { className: 'head' }, el('b', { textContent: m.name }), el('span', { className: 'num', textContent: fmt(totalOf(phases)) })),
      el('span', { className: 'about', textContent: about }), bar));
  }));
  show('picker');
}

/** O primeiro da lista, fixado ou não, ganha o cartão grande. */
function heroCard(w) {
  const phases = buildPhases(w);
  const bar = el('div', { className: 'strip' });
  strip(bar, phases);
  const pill = (textContent) => el('span', { textContent });
  return [
    el('div', { className: 'pills' }, pill(fmt(totalOf(phases))), ...(w.repeats > 1 ? [pill(`${w.repeats} voltas`)] : []), ...(w.pin ? [pill('Fixado')] : []), moreButton(w, 'light')),
    el('h2', { textContent: w.name }),
    bar,
    el('p', { className: 'sum', textContent: summary(w) }),
    el('div', { className: 'row' },
      el('button', { className: 'btn start', textContent: 'Começar', onclick: (e) => begin(w, e.currentTarget) }),
      el('button', { className: 'btn edit', textContent: 'Editar', onclick: () => openEditor(w) })),
    options(w),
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

function renderHome() {
  const [first, ...rest] = pinnedFirst(workouts);
  $('empty').hidden = workouts.length > 0;
  $('hero').replaceChildren(...(first ? heroCard(first) : []));
  $('list').replaceChildren(...rest.map(smallCard));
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

/** Semana de segunda a domingo, com os dias em que houve treino. */
function renderWeek() {
  const now = new Date();
  const ran = new Set(logs.map((i) => new Date(i.start).toDateString()));
  $('week').replaceChildren(...['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((letter, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) + i);
    const on = ran.has(d.toDateString());
    const today = d.toDateString() === now.toDateString();
    const day = el('p', { className: `${on ? 'on' : ''}${today ? ' today' : ''}` },
      el('small', { textContent: letter }), el('b', { textContent: d.getDate() }), el('i', {}, ...(on ? [icon('ok')] : [])));
    day.setAttribute('role', 'img');
    day.setAttribute('aria-label', `${d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric' })}${today ? ', hoje' : ''}${on ? ', treino feito' : ''}`);
    return day;
  }));
}

function renderSaved() {
  const waiting = logs.some((i) => !i.up);
  $('month-where').textContent = !account ? 'Salvo só neste aparelho'
    : waiting || removed.length ? 'Falta enviar para a sua conta' : 'Salvo na sua conta';
}

/* ---------- Registro ----------
   Fica só neste aparelho. Cada item: { id, start (ms), name, done: {tipo: segundos}, completed }. */
const MIN_LOG = 60; // menos de 1 minuto não conta como treino
let logs = load('registros', { v: 1, items: [] }).items;
let view = null; // mês aberto na tela de registro

const cap = (t) => t[0].toUpperCase() + t.slice(1);
const monthName = (y, m) => cap(new Date(y, m, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }));
const countText = (n) => `${n} ${n === 1 ? 'treino' : 'treinos'}`;
const sum = (done) => Object.values(done).reduce((a, b) => a + b, 0);
const saveLogs = () => save('registros', { v: 1, items: logs });
let account = load('conta', null); // { uid, email } de quem entrou
let removed = load('apagados', []); // [{ id, uid }] ainda não apagados na conta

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
  if (route && cutAt) route.points.length = Math.min(route.points.length, atEnd.points);
  if (gps) saveTrack(id, route).then(readRoutes, routeFailed);
  const item = {
    id: id ?? uid(), start: startedAt, name: w.name, completed,
    done: Object.fromEntries(Object.entries(done).map(([k, v]) => [k, Math.min(86400, Math.round(v))])),
    ...(gps && { gps }),
  };
  logs.push(item);
  saveLogs();
  navigator.storage?.persist?.().catch(() => {});
  sync();
  return item;
}

function openLog(y, m) {
  openItem = null;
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
  $('log-list').replaceChildren(...s.items.map((it) => {
    const del = el('button', { className: 'btn danger', textContent: 'Apagar' });
    del.onclick = () => {
      if (del.textContent === 'Apagar') { del.textContent = 'Apagar mesmo?'; return; }
      const gone = logs.find((x) => x.id === it.id);
      if (gone?.up) { removed.push({ id: it.id, uid: gone.up }); save('apagados', removed); }
      logs = logs.filter((x) => x.id !== it.id);
      dropTrack(it.id).catch(() => {});
      saveLogs();
      renderLog(y, m);
      sync();
    };
    const start = new Date(it.start);
    const when = start.toLocaleString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    const { gps } = it;
    const row = el('details', { open: openItem === it.id },
      el('summary', {},
        el('span', { className: 'day' }, el('span', { className: 'num', textContent: start.getDate() }), start.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')),
        el('span', { className: 'what' }, el('b', { textContent: it.name }), `${fmt(sum(it.done))}${gps?.moving ? `, ${fmtPace(gps.moving / (gps.m / 1000))} por km` : ''}`),
        ...(gps ? [el('span', { className: 'num' }, fmtKm(gps.m), el('small', { textContent: ' km' }))] : [])),
      el('div', { className: 'more' },
        el('p', { textContent: `${cap(when)}${it.completed ? '' : '. Encerrado antes do fim'}` }),
        ...(gps ? [el('p', { textContent: gpsText(gps) })] : []), del));
    row.ontoggle = () => { if (row.open) openItem = it.id; else if (openItem === it.id) openItem = null; };
    return el('li', {}, row);
  }));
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
  const file = new File([JSON.stringify({ app: 'ritmo', v: 2, items: logs.map(({ up, ...i }) => i), workouts, routes: routes ?? [] })], 'ritmo-registro.json', { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] }).catch(() => {});
  } else {
    const a = el('a', { href: URL.createObjectURL(file), download: file.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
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
    if (mine.length) { workouts = mine; save('treinos', workouts); }
    let lost = 0;
    const known = new Set(logs.map((i) => i.id));
    const here = new Set((await allTracks().catch(() => [])).map((t) => t.id));
    for (const r of Array.isArray(data.routes) ? data.routes : []) {
      if (!known.has(r?.id) || here.has(r.id)) continue;
      const points = cleanPoints(r.points);
      if (points) await saveTrack(r.id, { points }).catch(() => { lost++; }); else lost++;
    }
    readRoutes();
    const back = new Set(logs.map((i) => i.id));
    removed = removed.filter((i) => !back.has(i.id));
    save('apagados', removed);
    refresh();
    sync();
    $('backup-msg').textContent = `Cópia restaurada: ${countText(logs.filter((i) => !had.has(i.id)).length)} a mais no registro.${lost ? ` Rotas que não puderam ser lidas: ${lost}.` : ''}`;
  } catch {
    $('backup-msg').textContent = 'Esse arquivo não é uma cópia do Ritmo.';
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
    $('acc-msg').textContent = 'Sem conexão com a conta agora. O registro continua salvo neste aparelho.';
    renderAccount();
    throw e;
  });
}

function renderAccount() {
  $('acc-text').textContent = account ? `Conta: ${account.email}` : 'Entre para guardar os treinos na sua conta e ver em outros aparelhos.';
  $('acc-in').hidden = !!account;
  $('acc-in').disabled = !cloud;
  $('acc-out').hidden = !account;
  $('acc-out').disabled = !cloud;
  $('acc-wipe').hidden = !!account || !left || !logs.some((i) => i.up === left);
}

/** Atualiza só o que está na tela, sem mexer na rolagem. */
function refresh() {
  renderWeek();
  renderSaved();
  renderAccount();
  if (!$('log').hidden) renderLog(view.y, view.m);
}

async function sync() {
  if (!account) return;
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  try {
    if (!cloud) await reach();
    const uid = cloudUser?.uid;
    if (!uid) return;
    for (const r of removed.filter((i) => i.uid === uid)) {
      await cloud.remove(uid, r.id);
      removed = removed.filter((i) => i !== r);
      save('apagados', removed);
    }
    const before = new Set(logs.map((i) => i.id));
    const remote = await cloud.list(uid);
    // O que foi apagado aqui durante a espera não volta.
    const gone = new Set([...removed.map((i) => i.id), ...[...before].filter((id) => !logs.some((i) => i.id === id))]);
    logs = applyRemote(logs, remote.filter((i) => !gone.has(i.id)), uid);
    saveLogs();
    // Apagado em outro aparelho: a rota daqui sai junto.
    const stay = new Set(logs.map((i) => i.id));
    before.forEach((id) => { if (!stay.has(id)) dropTrack(id).catch(() => {}); });
    let refused = 0;
    for (const item of logs.filter((i) => !i.up)) {
      try { await cloud.put(uid, item); } catch (e) {
        // Item recusado pela conta não pode travar os seguintes; falta de rede para tudo.
        if (!['permission-denied', 'invalid-argument'].includes(e.code)) throw e;
        console.warn('recusado', item.id, e.code);
        refused++;
        continue;
      }
      if (logs.some((i) => i.id === item.id)) logs = logs.map((i) => (i.id === item.id ? { ...i, up: uid } : i));
      else { removed.push({ id: item.id, uid }); save('apagados', removed); syncAgain = true; }
      saveLogs();
    }
    $('acc-msg').textContent = refused ? `A conta recusou ${countText(refused)}. Continua salvo neste aparelho.` : '';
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
      ? 'Se a janela do Google não voltar para cá, o iPhone bloqueou a entrada pelo app instalado. Abra o Ritmo no Safari e entre por lá.'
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
    $('acc-wipe').textContent = 'Apagar os treinos deste aparelho';
    $('acc-msg').textContent = 'Você saiu. Os treinos e as rotas continuam neste aparelho.';
    renderAccount();
  }, () => { $('acc-msg').textContent = 'Não consegui sair agora.'; });
};
$('acc-wipe').onclick = () => {
  const b = $('acc-wipe');
  if (b.textContent !== 'Apagar mesmo? As rotas só existem aqui') { b.textContent = 'Apagar mesmo? As rotas só existem aqui'; return; }
  const gone = logs.filter((i) => i.up === left);
  logs = logs.filter((i) => i.up !== left);
  saveLogs();
  gone.forEach((i) => dropTrack(i.id).catch(() => {}));
  left = null;
  refresh();
  $('acc-msg').textContent = 'Treinos apagados deste aparelho. Os que já estavam na sua conta continuam lá.';
};
addEventListener('online', () => sync());
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });

/* ---------- Editor ---------- */
let draft;
let back = null; // para onde o Cancelar volta

/** `fresh`: o treino veio de um modelo e ainda não está na lista. */
function openEditor(w, fresh = !w) {
  draft = w ? structuredClone(w)
    : { id: uid(), name: '', warmup: 300, blocks: [B('correr', 120), B('caminhar', 60)], repeats: 5, cooldown: 300 };
  $('ed-title').textContent = fresh ? 'Novo treino' : 'Editar treino';
  $('name').value = draft.name;
  $('del').hidden = fresh;
  back = fresh ? renderPicker : renderHome;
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
  const i = workouts.findIndex((w) => w.id === draft.id);
  if (i < 0) workouts.unshift(draft); else workouts[i] = draft;
  saveWorkouts();
  renderHome();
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
  report = `Ritmo v9 | ${Object.entries(log).map(([k, v]) => `${k}: ${v}`).join(' | ')} | instalado: ${standalone} | ${navigator.userAgent}`;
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
const labelGps = () => { $('gps-label').textContent = $('use-gps').checked ? 'GPS ligado' : 'GPS desligado'; };
$('use-gps').checked = load('gps', true);
$('use-gps').onchange = () => { save('gps', $('use-gps').checked); labelGps(); };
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
  const id = saved?.id ?? uid();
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
