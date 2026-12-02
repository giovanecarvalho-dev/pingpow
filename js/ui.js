// Telas e HUD em DOM.
import { CONFIG } from './config.js';
import { drawPortrait } from './render.js';
import { anim } from './sprites.js';
import { progressOf } from './coop.js';

const { TEXTS, PLAYERS, POWERS, NET, COOP } = CONFIG;
const $ = (id) => document.getElementById(id);
const screens = {
  boot: $('screen-boot'), menu: $('screen-menu'), pause: $('screen-pause'), over: $('screen-over'), sound: $('screen-sound'),
  online: $('screen-online'), host: $('screen-host'), join: $('screen-join'), coop: $('screen-coop'),
  card: $('screen-card'), cards: $('screen-cards'),
};
const POWER_ICON = { smash: '🔥', curve: '🌀', freeze: '❄️' };
const POWER_SPRITE = { smash: 'icon_fire', curve: 'icon_curve', freeze: 'icon_ice' }; // trocam o emoji, se existirem
const STORE_KEY = 'pingpow.who', HINT_KEY = 'pingpow.hint', COOP_KEY = 'pingpow.coop.', CARDS_KEY = 'pingpow.cards';
let toastTimer = 0, noticeTimer = 0, soundBack = 'menu', hostBack = 'online', coopKind = null;

export const fill = (tpl, nome) => tpl.replace('{nome}', nome);
export const playerName = (key) => PLAYERS[key].name;

function load(k) { try { return localStorage.getItem(k); } catch { return null; } }
function save(k, v) { try { localStorage.setItem(k, v); } catch { /* sem storage */ } }

export function getWho() { const w = load(STORE_KEY); return w === 'b' ? 'b' : 'a'; }

// Modo Conexão: recorde de cada desafio e corações das duas (somados em todos os desafios), guardados no celular.
export function loadCoopStats(kind) {
  return { best: +load(COOP_KEY + 'best.' + kind) || 0, hearts: +load(COOP_KEY + 'hearts') || 0 };
}
export function saveCoopStats(kind, st) { save(COOP_KEY + 'best.' + kind, st.best); save(COOP_KEY + 'hearts', st.hearts); }

function coopInfo() {
  const total = COOP.sintonia.levels.length, secret = loadCoopStats('sintonia').best > total; // fez os 5 níveis
  for (const b of document.querySelectorAll('[data-coop]')) {
    const kind = b.dataset.coop, st = loadCoopStats(kind), locked = kind === 'bridge' && !secret;
    b.disabled = locked;
    b.querySelector('.nm').textContent = locked ? TEXTS.secretName : TEXTS.coopNames[kind];
    b.querySelector('small').textContent = locked ? TEXTS.secretInfo
      : TEXTS.coopInfo[kind].replace('{n}', kind === 'sintonia' ? Math.min(total, Math.max(1, st.best)) : st.best).replace('{t}', total).replace('{h}', st.hearts);
  }
  $('btn-cards').textContent = TEXTS.myCards.replace('{n}', loadCards().length);
}

// Cartas escritas no jogo ({ t: texto, w: personagem de quem escreveu }), só neste celular.
export function loadCards() {
  try {
    const v = JSON.parse(load(CARDS_KEY) || '[]');
    return Array.isArray(v) ? v.filter((c) => c && typeof c.t === 'string' && c.t.trim()).slice(0, COOP.letters.maxCards) : [];
  } catch { return []; }
}
const saveCards = (list) => save(CARDS_KEY, JSON.stringify(list));

// Tela "Nossas cartas": escrever, ver e apagar.
function initCards() {
  const input = $('card-input'), list = $('card-list');
  input.placeholder = TEXTS.cardPlaceholder;
  input.maxLength = COOP.letters.maxLen;
  const render = () => {
    const cards = loadCards();
    list.replaceChildren(...cards.map((c, i) => {
      const row = document.createElement('div'), txt = document.createElement('p'), del = document.createElement('button');
      row.className = 'card-row';
      txt.textContent = c.t;
      if (PLAYERS[c.w]) { const by = document.createElement('small'); by.textContent = TEXTS.cardBy.replace('{nome}', PLAYERS[c.w].name); txt.appendChild(by); }
      del.className = 'icon'; del.textContent = '✕'; del.setAttribute('aria-label', 'Apagar');
      del.onclick = () => { const all = loadCards(); all.splice(i, 1); saveCards(all); render(); };
      row.append(txt, del);
      return row;
    }));
    if (!cards.length) { const p = document.createElement('p'); p.className = 'label'; p.textContent = TEXTS.noCards; list.appendChild(p); }
  };
  const add = () => {
    const t = input.value.replace(/\s+/g, ' ').trim().slice(0, COOP.letters.maxLen);
    if (!t) return;
    const cards = loadCards();
    if (cards.length >= COOP.letters.maxCards) { notice(TEXTS.cardsFull); return; }
    cards.push({ t, w: getWho() });
    saveCards(cards);
    input.value = '';
    input.blur();
    render();
  };
  $('btn-cards').onclick = () => { render(); show('cards'); };
  $('btn-card-add').onclick = add;
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  $('btn-cards-back').onclick = () => { coopInfo(); show('coop'); };
}

// Carta aberta: no mesmo celular aparece duas vezes, uma girada pra quem está do outro lado.
export function showCard(text, title, local) {
  for (const id of ['card-1', 'card-2']) {
    const el = $(id);
    el.querySelector('.card-from').textContent = title;
    el.querySelector('.card-text').textContent = text;
  }
  $('card-2').hidden = !local;
  show('card');
}

// true só na primeira partida (mostra a dica de arrastar o dedo).
export function takeHint() { if (load(HINT_KEY)) return false; save(HINT_KEY, '1'); return true; }

// Título com letras que ondulam.
function splitTitle(el) {
  el.textContent = '';
  [...CONFIG.TITLE].forEach((ch, i) => {
    const s = document.createElement('span');
    s.textContent = ch === ' ' ? ' ' : ch;
    s.style.animationDelay = i * 0.08 + 's';
    el.appendChild(s);
  });
}

// Controle de volume (0 a 100%, de 5 em 5): arrastar, tocar ou setas do teclado.
function initSlider(el, h) {
  const kind = el.dataset.kind, track = el.querySelector('.track');
  const bar = track.querySelector('i'), knob = track.querySelector('b'), val = el.querySelector('.val');
  track.setAttribute('aria-label', TEXTS[kind]);
  const render = (v) => {
    const p = Math.round(v * 100) + '%';
    bar.style.width = knob.style.left = val.textContent = p;
    track.setAttribute('aria-valuenow', Math.round(v * 100));
  };
  const set = (v) => { v = Math.round(Math.min(1, Math.max(0, v)) * 20) / 20; h.setVolume(kind, v); render(v); };
  const fromX = (x) => { const r = track.getBoundingClientRect(); set((x - r.left) / r.width); };
  track.addEventListener('pointerdown', (e) => { track.setPointerCapture(e.pointerId); fromX(e.clientX); });
  track.addEventListener('pointermove', (e) => { if (track.hasPointerCapture(e.pointerId)) fromX(e.clientX); });
  track.addEventListener('pointerup', () => h.preview(kind));
  track.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 0.05, ArrowUp: 0.05, ArrowLeft: -0.05, ArrowDown: -0.05 }[e.key];
    if (d) { e.preventDefault(); e.stopPropagation(); set(h.getVolume(kind) + d); h.preview(kind); }
  });
  render(h.getVolume(kind));
}

function portrait(key) {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  c.className = 'mini';
  c.dataset.key = key;
  drawPortrait(c.getContext('2d'), key);
  return c;
}

// Os sprites carregaram depois do menu montado: redesenha os retratos (64×64, se existirem).
export function refreshPortraits() {
  document.querySelectorAll('canvas[data-key]').forEach((c) => drawPortrait(c.getContext('2d'), c.dataset.key));
}

function setPowerIcon(btn, p) {
  const a = anim(POWER_SPRITE[p]);
  if (!a) { btn.textContent = POWER_ICON[p]; return; }
  const img = new Image();
  img.src = a.img.src; img.alt = ''; img.className = 'picon';
  btn.replaceChildren(img);
}

export function initUI(h) {
  document.querySelectorAll('[data-text]').forEach((el) => {
    const k = el.dataset.text;
    if (k === 'TITLE') splitTitle(el);
    else el.textContent = TEXTS[k];
  });
  document.title = CONFIG.TITLE;
  $('version').textContent = CONFIG.VERSION_LABEL;

  const chips = document.querySelectorAll('[data-who]');
  const mark = () => chips.forEach((c) => c.classList.toggle('on', c.dataset.who === getWho()));
  chips.forEach((c) => {
    const key = c.dataset.who;
    const name = document.createElement('span');
    name.textContent = PLAYERS[key].name;
    c.append(portrait(key), name);
    c.style.setProperty('--pc', PLAYERS[key].color);
    c.onclick = () => { save(STORE_KEY, key); mark(); };
  });
  mark();

  $('btn-local').onclick = () => h.start('local');
  $('btn-cpu').onclick = () => { $('cpu-levels').hidden = !$('cpu-levels').hidden; };
  document.querySelectorAll('[data-level]').forEach((b) => { b.onclick = () => h.start('cpu', b.dataset.level); });
  // Botões da partida respondem no toque (pointerdown), não no click: no iPhone o click não sai
  // quando já tem outro dedo na tela (a outra jogadora arrastando), e o poder pedia 2 toques.
  let pressId = null, pressAt = -1e9;
  const press = (id, fn) => $(id).addEventListener('pointerdown', (e) => {
    if (e.button) return; // botão direito/do meio do mouse
    pressId = e.pointerId; pressAt = performance.now();
    fn();
  });
  press('btn-pause', h.pause);
  press('btn-resume', h.resume);
  press('btn-rematch', h.rematch);
  press('power-0', () => h.power(0));
  press('power-1', () => h.power(1));
  press('btn-card-go', h.closeCard);
  // O click que o navegador ainda gera ao soltar esse dedo não pode cair num botão da tela que abriu.
  const release = (e) => { if (e.pointerId === pressId) { pressId = null; pressAt = performance.now(); } };
  addEventListener('pointerup', release, true);
  addEventListener('pointercancel', release, true);
  addEventListener('click', (e) => { if (performance.now() - pressAt < 400) e.stopPropagation(); }, true);
  $('btn-pause-menu').onclick = h.menu;
  $('btn-over-menu').onclick = h.menu;
  document.querySelectorAll('.btn-sound').forEach((b) => {
    b.onclick = () => { soundBack = screens.pause.hidden ? 'menu' : 'pause'; show('sound'); h.soundPanel(true); };
  });
  $('btn-sound-ok').onclick = () => { show(soundBack); h.soundPanel(false); };
  $('btn-mute').onclick = () => setMuteIcon(h.mute());
  document.querySelectorAll('.vol').forEach((el) => initSlider(el, h));
  // O click que sai ao soltar o dedo do "Toque para jogar" cairia no botão do menu que aparece embaixo dele.
  screens.boot.addEventListener('pointerdown', (e) => { pressId = e.pointerId; pressAt = performance.now(); h.boot(); }, { once: true });
  $('btn-hint-close').onclick = () => { $('install-hint').hidden = true; };
  $('notice').onclick = () => { $('notice').hidden = true; };
  $('update').onclick = () => h.update();
  initOnline(h);
  initCoop(h);
  initCards();
  addEventListener('pointerdown', (e) => { if (e.target.closest && e.target.closest('button')) h.click(); });
}

// Menu Conexão: escolhe o desafio e onde jogar (neste celular ou criando uma sala online).
// Níveis da "Nossa Sintonia": os liberados dá pra escolher; os outros aparecem com cadeado.
function fillLevels() {
  const open = Math.min(COOP.sintonia.levels.length + 1, Math.max(1, loadCoopStats('sintonia').best));
  $('coop-levels').replaceChildren(...COOP.sintonia.levels.map((lv, i) => {
    const b = document.createElement('button');
    b.className = 'chip lvl';
    b.dataset.lvl = i + 1;
    b.disabled = i + 1 > open;
    b.textContent = TEXTS.levelItem.replace('{n}', i + 1).replace('{nome}', lv.name) + (b.disabled ? ' 🔒' : i + 1 < open ? ' ✓' : '');
    return b;
  }));
}

function initCoop(h) {
  const where = $('coop-where'), levels = $('coop-levels');
  let lvl = 1;
  $('btn-coop').onclick = () => { coopInfo(); show('coop'); };
  document.querySelectorAll('[data-coop]').forEach((b) => {
    b.querySelector('.nm').textContent = TEXTS.coopNames[b.dataset.coop];
    b.onclick = () => {
      const kind = b.dataset.coop, open = kind === 'sintonia' ? !levels.hidden : !where.hidden;
      const again = coopKind === kind && open;
      coopKind = kind; lvl = 1;
      where.hidden = levels.hidden = true;
      if (again) return;
      if (kind === 'sintonia') { fillLevels(); b.after(levels); levels.hidden = false; } // escolhe o nível antes
      else { b.after(where); where.hidden = false; }
    };
  });
  levels.addEventListener('click', (e) => {
    const c = e.target.closest('[data-lvl]');
    if (!c || c.disabled) return;
    lvl = +c.dataset.lvl;
    levels.querySelectorAll('.lvl').forEach((x) => x.classList.toggle('on', x === c));
    levels.after(where);
    where.hidden = false;
  });
  $('btn-coop-here').onclick = () => h.coop(coopKind, lvl);
  $('btn-coop-host').onclick = () => {
    const lv = coopKind === 'sintonia' ? ' · ' + TEXTS.levelItem.replace('{n}', lvl).replace('{nome}', COOP.sintonia.levels[lvl - 1].name) : '';
    $('host-mode').textContent = TEXTS.roomMode.replace('{modo}', TEXTS.coopNames[coopKind] + lv);
    $('host-mode').hidden = false;
    hostBack = 'coop';
    show('host');
    h.onlineHost(coopKind, lvl);
  };
  $('btn-coop-back').onclick = () => show('menu');
}

// Menu Online: criar sala (mostra o código) ou entrar (digita o código).
function initOnline(h) {
  const input = $('join-code'), go = $('btn-join-go');
  $('btn-online').onclick = () => show('online');
  $('btn-online-back').onclick = () => show('menu');
  $('btn-host').onclick = () => {
    $('host-mode').hidden = true;
    hostBack = 'online';
    $('room-code').textContent = '';
    $('btn-share').hidden = true;
    netStatus('host', TEXTS.connecting, 'wait');
    show('host');
    h.onlineHost();
  };
  // Folha de compartilhar do iOS: abre por cima do jogo (sair do app pode derrubar a sala).
  $('btn-share').onclick = () => {
    const code = $('room-code').textContent;
    const text = TEXTS.shareText.replace('{titulo}', CONFIG.TITLE).replace('{codigo}', code);
    if (navigator.share) navigator.share({ text }).catch(() => {});
    else if (navigator.clipboard) navigator.clipboard.writeText(code).then(() => notice(TEXTS.copied), () => {});
  };
  $('btn-join').onclick = () => {
    input.value = '';
    netStatus('join', '');
    show('join');
    input.focus();
  };
  input.addEventListener('input', () => {
    const v = input.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, NET.codeLen);
    if (input.value !== v) input.value = v;
  });
  const submit = () => {
    if (go.disabled) return;
    if (input.value.length < NET.codeLen) { netStatus('join', TEXTS.codeShort, 'err'); return; }
    input.blur();
    netStatus('join', TEXTS.connecting, 'wait');
    h.onlineJoin(input.value);
  };
  go.onclick = submit;
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  $('btn-host-cancel').onclick = $('btn-join-cancel').onclick = () => { h.onlineCancel(); show(hostBack); hostBack = 'online'; };
  $('btn-net-menu').onclick = () => h.menu();
}

export function setRoomCode(code) {
  $('room-code').textContent = code;
  $('btn-share').hidden = !(navigator.share || navigator.clipboard);
  netStatus('host', TEXTS.waiting, 'wait');
}

// where: 'host' | 'join' · kind: '' | 'wait' (piscando; trava o Entrar) | 'err'
export function netStatus(where, text, kind = '') {
  const el = $(where + '-status');
  el.textContent = text;
  el.classList.toggle('err', kind === 'err');
  el.classList.toggle('blink', kind === 'wait');
  if (where === 'join') $('btn-join-go').disabled = kind === 'wait';
}

export function showUpdate(on) { $('update').hidden = !on; }

export function netWait(on) { $('net-wait').hidden = !on; }

export function notice(text) {
  const el = $('notice');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { el.hidden = true; }, 4500);
}

export function setPing(ms) {
  const el = $('net-ping');
  const t = ms ? ms + ' ms' : '…';
  if (el.textContent !== t) el.textContent = t;
  el.classList.toggle('mid', ms > 120 && ms <= 250);
  el.classList.toggle('bad', ms > 250);
}

export function rematchWait(name) {
  const b = $('btn-rematch');
  b.disabled = true;
  b.textContent = fill(TEXTS.rematchWait, name);
}

export function overNote(text) { $('over-note').textContent = text; }

export function rematchAsk(name) { $('over-note').textContent = fill(TEXTS.rematchAsk, name); }

export function setMuteIcon(muted) {
  document.querySelectorAll('.btn-sound').forEach((b) => { b.textContent = muted ? '🔇' : '🔊'; });
  $('btn-mute').textContent = muted ? TEXTS.unmute : TEXTS.mute;
  $('screen-sound').classList.toggle('muted', muted);
}

export function show(name) {
  for (const [k, el] of Object.entries(screens)) el.hidden = k !== name;
  $('cpu-levels').hidden = true;
  $('coop-where').hidden = true;
  $('coop-levels').hidden = true;
}

export function setHud(m, visible) {
  const hud = $('hud');
  hud.hidden = !visible;
  if (!m) return;
  hud.classList.toggle('local', m.mode === 'local');
  hud.classList.toggle('coop', !!m.coop);
  hud.classList.toggle('sintonia', !!m.coop && (m.coop.kind === 'sintonia' || m.coop.kind === 'bridge')); // com barra de progresso
  $('net-ping').hidden = m.mode !== 'online';
  for (const s of [0, 1]) {
    const key = m.keys[s];
    $('name-' + s).textContent = m.mode === 'cpu' && s === 1 ? `${playerName(key)} (${TEXTS.cpuName})` : playerName(key);
    $('score-' + s).style.color = PLAYERS[key].color;
    $('bar-' + s).parentElement.style.setProperty('--pc', PLAYERS[key].color);
  }
}

// pw: estado dos poderes ({ bar:[n,n], stored:[p|null, p|null] }) ou null · cpu: [bool, bool] lados da CPU
// co: { best, hearts } do Modo Conexão (o placar é a sequência das duas juntas).
export function updateHud(m, pw, cpu = [false, false], co = null) {
  if (m.coop) {
    const c = m.coop, h = co ? co.hearts : 0;
    const n = String(c.kind === 'letters' ? c.score : m.rally);
    const info = c.kind === 'letters' ? TEXTS.lettersHud.replace('{h}', h)
      : c.kind === 'sintonia' ? sintoniaInfo(c, h)
      : c.kind === 'bridge' ? (c.time > 0 ? TEXTS.timeHud.replace('{s}', Math.ceil(c.time)) : '') + TEXTS.bridgeHud.replace('{p}', Math.floor(progressOf(c) * 100))
        : TEXTS.coopHud.replace('{h}', h).replace('{n}', Math.max(co ? co.best : 0, m.rally));
    const wd = Math.round(progressOf(c) * 100) + '%'; // barra de sintonia (pontos ou missões)
    for (const s of [0, 1]) {
      const sc = $('score-' + s), nm = $('name-' + s), bi = $('bar-' + s);
      if (sc.textContent !== n) sc.textContent = n;
      if (nm.textContent !== info) nm.textContent = info;
      if (bi.style.width !== wd) bi.style.width = wd;
      bi.parentElement.classList.toggle('full', wd === '100%');
      $('power-' + s).hidden = true;
    }
    return;
  }
  for (const s of [0, 1]) {
    const sc = $('score-' + s);
    if (sc.textContent !== String(m.score[s])) sc.textContent = m.score[s];
    const stored = pw && pw.stored[s];
    const bar = !pw ? 0 : stored ? 1 : pw.bar[s] / POWERS.hitsToFill;
    const bi = $('bar-' + s);
    const wd = Math.round(bar * 100) + '%';
    if (bi.style.width !== wd) bi.style.width = wd;
    bi.parentElement.classList.toggle('full', !!stored);
    const btn = $('power-' + s);
    const showBtn = !!stored && !cpu[s];
    btn.hidden = !showBtn;
    if (showBtn && btn.dataset.p !== stored) { btn.dataset.p = stored; setPowerIcon(btn, stored); }
  }
}

export function popScore(side) {
  const el = $('score-' + side);
  el.classList.remove('pop');
  void el.offsetWidth; // reinicia a animação
  el.classList.add('pop');
}

// kind: serve | point | match | rally | power-smash | power-curve | power-freeze
export function toast(text, secs = 1, kind = '', sub = '') {
  for (const s of [0, 1]) {
    const el = $('toast-' + s);
    el.className = 'toast ' + kind;
    el.textContent = text;
    if (sub) { const sm = document.createElement('small'); sm.textContent = sub; el.appendChild(sm); }
    void el.offsetWidth;
    el.classList.add('show');
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { for (const s of [0, 1]) $('toast-' + s).classList.remove('show'); }, secs * 1000);
}

export function showOver(m, name) {
  const key = m.keys[m.winner];
  $('over-msg').textContent = fill(CONFIG.WIN_MESSAGE, name);
  $('over-score').textContent = `${m.score[0]} × ${m.score[1]}`;
  const box = $('over-portrait');
  box.textContent = '';
  box.parentElement.classList.remove('duo');
  box.style.setProperty('--pc', PLAYERS[key].color);
  box.appendChild(portrait(key));
  $('over-note').textContent = '';
  $('btn-rematch').disabled = false;
  $('btn-rematch').textContent = TEXTS.rematch;
  show('over');
}

// Linha do HUD na Sintonia: nível (níveis 1 e 2) ou tempo + progresso da missão (3 a 5).
function sintoniaInfo(c, h) {
  if (!c.missions) return TEXTS.levelHud.replace('{n}', c.level).replace('{h}', h);
  const ms = c.missions[c.mi], time = c.time > 0 ? TEXTS.timeHud.replace('{s}', Math.ceil(c.time)) : '';
  if (!ms) return time + '💖';
  return time + TEXTS.missionHud[ms.t].replace(/\{n\}/g, ms.n).replace('{k}', c.mp.k).replace('{a}', c.mp.a).replace('{b}', c.mp.b);
}

// Fim de nível do Modo Conexão: as duas juntas no retrato.
export function showCoopOver(m, title, sub, next) {
  $('over-msg').textContent = title;
  $('over-score').textContent = sub;
  const box = $('over-portrait');
  box.textContent = '';
  box.parentElement.classList.add('duo');
  box.style.setProperty('--pc', '#ff9ec4');
  box.append(portrait(m.keys[0]), portrait(m.keys[1]));
  $('over-note').textContent = '';
  $('btn-rematch').disabled = false;
  $('btn-rematch').textContent = next;
  show('over');
}

export function setRotate(on) { $('rotate').hidden = !on; }

export function maybeInstallHint() {
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (ios && !standalone) $('install-hint').hidden = false;
}

export function setFps(v) { const el = $('fps'); el.hidden = false; el.textContent = v + ' fps'; }
