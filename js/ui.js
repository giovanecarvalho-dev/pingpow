// Telas e HUD em DOM.
import { CONFIG } from './config.js';
import { drawPortrait } from './render.js';
import { anim } from './sprites.js';
import { progressOf } from './coop.js';
import * as progress from './progress.js';
import { rich, iconEl } from './icons.js';

const { TEXTS, PLAYERS, POWERS, NET, COOP, ACHIEVEMENTS, REWARDS } = CONFIG;
const $ = (id) => document.getElementById(id);
const screens = {
  boot: $('screen-boot'), menu: $('screen-menu'), pause: $('screen-pause'), over: $('screen-over'), sound: $('screen-sound'),
  online: $('screen-online'), host: $('screen-host'), join: $('screen-join'), coop: $('screen-coop'),
  card: $('screen-card'), cards: $('screen-cards'), album: $('screen-album'), rewards: $('screen-rewards'),
  reset: $('screen-reset'), turn: $('screen-turn'),
};
const POWER_ICON = { smash: 'fire', curve: 'curve', freeze: 'ice' }; // pixel art (js/icons.js)
const POWER_SPRITE = { smash: 'icon_fire', curve: 'icon_curve', freeze: 'icon_ice' }; // trocam o emoji, se existirem
const STORE_KEY = 'pingpow.who', HINT_KEY = 'pingpow.hint', COOP_KEY = 'pingpow.coop.', CARDS_KEY = 'pingpow.cards';
let toastTimer = 0, noticeTimer = 0, soundBack = 'menu', hostBack = 'online', coopKind = null;

export const fill = (tpl, nome) => tpl.replace('{nome}', nome);
export const playerName = (key) => PLAYERS[key].name;

function load(k) { try { return localStorage.getItem(k); } catch { return null; } }
function save(k, v) { try { localStorage.setItem(k, v); } catch { /* sem storage */ } }

export function getWho() { const w = load(STORE_KEY); return w === 'b' ? 'b' : 'a'; }

// Modo Conexão: recorde de cada desafio (os corações ficam no progress.js), guardado no celular.
export function loadCoopStats(kind) { return { best: +load(COOP_KEY + 'best.' + kind) || 0 }; }
export function saveCoopStats(kind, st) { save(COOP_KEY + 'best.' + kind, st.best); }

// Nível com que cada desafio começa: no "Não deixa cair!", a próxima meta (depois da última, o modo livre).
export const startLevel = (kind, lvl = 1) => (kind === 'rally' ? Math.min(progress.metaDone('rally') + 1, COOP.rally.metas.length + 1) : lvl);
// "Meta 2: 20 seguidas" ou "Modo livre".
function metaName(lvl) {
  const mt = COOP.rally.metas[lvl - 1];
  return mt ? TEXTS.metaStart.replace('{i}', lvl).replace('{n}', mt.n) : TEXTS.freeStart;
}

function coopInfo() {
  const total = COOP.sintonia.levels.length, secret = loadCoopStats('sintonia').best > total; // fez os 5 níveis
  const h = progress.hearts(), metas = COOP.rally.metas.length, meta = progress.metaDone('rally');
  for (const b of document.querySelectorAll('[data-coop]')) {
    const kind = b.dataset.coop, st = loadCoopStats(kind), locked = kind === 'bridge' && !secret;
    b.disabled = locked;
    rich(b.querySelector('.nm'), locked ? TEXTS.secretName : TEXTS.coopNames[kind]);
    rich(b.querySelector('small'), locked ? TEXTS.secretInfo
      : kind === 'rally' ? (meta >= metas ? TEXTS.coopInfo.rallyFree : TEXTS.coopInfo.rally).replace('{i}', meta + 1).replace('{t}', metas).replace('{n}', st.best)
      : (kind === 'sintonia' && secret ? TEXTS.coopInfo.sintoniaDone : TEXTS.coopInfo[kind])
        .replace('{n}', kind === 'sintonia' ? Math.min(total, Math.max(1, st.best)) : st.best).replace('{t}', total).replace('{h}', h));
  }
  rich($('btn-cards'), TEXTS.myCards.replace('{n}', loadCards().length));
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
      del.className = 'icon'; rich(del, '✕'); del.setAttribute('aria-label', 'Apagar');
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

// Carta aberta (ou baú): no mesmo celular aparece duas vezes, uma girada pra quem está do outro lado.
export function showCard(text, title, local, hint = TEXTS.cardHint) {
  for (const id of ['card-1', 'card-2']) {
    const el = $(id);
    rich(el.querySelector('.card-from'), title);
    rich(el.querySelector('.card-text'), text);
  }
  $('card-2').hidden = !local;
  rich($('card-hint'), hint);
  $('card-hint').hidden = !hint;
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
  if (!a) { btn.replaceChildren(iconEl(POWER_ICON[p], 3)); return; }
  const img = new Image();
  img.src = a.img.src; img.alt = ''; img.className = 'picon';
  btn.replaceChildren(img);
}

export function initUI(h) {
  document.querySelectorAll('[data-text]').forEach((el) => {
    const k = el.dataset.text;
    if (k === 'TITLE') splitTitle(el);
    else rich(el, TEXTS[k]);
  });
  document.title = CONFIG.TITLE;
  $('version').textContent = CONFIG.VERSION_LABEL + (CONFIG.DEV ? ' · DEV' : '');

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
  rich($('btn-pause'), '⏸');
  rich($('btn-hint-close'), '✕');
  $('btn-hint-close').onclick = () => { $('install-hint').hidden = true; };
  $('notice').onclick = () => { $('notice').hidden = true; };
  $('update').onclick = () => h.update();
  initOnline(h);
  initCoop(h);
  initCards();
  $('btn-album').onclick = () => { renderAlbum(); progress.markSeen('ach'); refreshBadges(); show('album'); screens.album.scrollTop = 0; };
  $('btn-album-back').onclick = () => show('menu');
  // Resetar progresso: pede confirmação. O "Resetar tudo" só arma depois de um instante (um toque a mais não apaga).
  let armTimer = 0;
  $('btn-reset').onclick = () => {
    const yes = $('btn-reset-yes');
    yes.disabled = true;
    clearTimeout(armTimer);
    armTimer = setTimeout(() => { yes.disabled = false; }, 800);
    show('reset');
  };
  $('btn-reset-no').onclick = () => show('album');
  $('btn-reset-yes').onclick = h.wipe;
  $('btn-rewards').onclick = () => { renderRewards(h); progress.markSeen('items'); refreshBadges(); show('rewards'); screens.rewards.scrollTop = 0; };
  $('btn-rewards-back').onclick = () => show('menu');
  refreshBadges();
  addEventListener('pointerdown', (e) => { if (e.target.closest && e.target.closest('button')) h.click(); });
}

// Menu Conexão: escolhe o desafio e onde jogar (neste celular ou criando uma sala online).
// Níveis da "Nossa Sintonia": os liberados dá pra escolher; os outros aparecem com cadeado.
function fillLevels() {
  const open = Math.min(COOP.sintonia.levels.length + 1, Math.max(1, loadCoopStats('sintonia').best));
  const info = document.createElement('div');
  info.className = 'label lvl-info';
  info.id = 'lvl-info';
  info.hidden = true;
  $('coop-levels').replaceChildren(...COOP.sintonia.levels.map((lv, i) => {
    const b = document.createElement('button');
    b.className = 'chip lvl';
    b.dataset.lvl = i + 1;
    b.disabled = i + 1 > open;
    rich(b, TEXTS.levelItem.replace('{n}', i + 1).replace('{nome}', lv.name) + (b.disabled ? ' 🔒' : i + 1 < open ? ' ✓' : ''));
    return b;
  }), info);
}

// Escolheu um nível da Sintonia: o que precisa fazer nele (a barra ou a lista de missões, com o tempo de cada uma)
// e, se o tempo já acabou numa tentativa, em qual missão vão começar.
function levelInfo(n) {
  const lv = COOP.sintonia.levels[n - 1], el = $('lvl-info');
  if (!lv || !el) return;
  const lines = [];
  if (!lv.missions) lines.push(TEXTS.lvlGoal);
  else {
    lines.push(TEXTS.lvlMissions.replace('{t}', lv.missions.length).replace('{s}', lv.time ? TEXTS.lvlTime.replace('{s}', lv.time) : ''));
    const at = progress.missionAt(n);
    lv.missions.forEach((ms, i) => lines.push((i < at ? '✓ ' : (i + 1) + '. ') + TEXTS.missions[ms.t].replace('{n}', ms.n)));
    if (at > 0) lines.push(TEXTS.lvlAt.replace('{i}', at + 1).replace('{t}', lv.missions.length));
  }
  if (lv.assist) lines.push(TEXTS.assistHint);
  if (n < Math.max(1, loadCoopStats('sintonia').best)) lines.push(TEXTS.lvlDone);
  el.replaceChildren(...lines.map((t) => { const d = document.createElement('div'); rich(d, t); return d; }));
  el.hidden = false;
}

function initCoop(h) {
  const where = $('coop-where'), levels = $('coop-levels');
  let lvl = 1;
  $('btn-coop').onclick = () => { coopInfo(); show('coop'); h.warm?.(); };
  document.querySelectorAll('[data-coop]').forEach((b) => {
    rich(b.querySelector('.nm'), TEXTS.coopNames[b.dataset.coop]);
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
    levelInfo(lvl);
    levels.after(where);
    where.hidden = false;
  });
  $('btn-coop-here').onclick = () => h.coop(coopKind, startLevel(coopKind, lvl));
  $('btn-coop-host').onclick = () => {
    const lv = coopKind === 'sintonia' ? ' · ' + TEXTS.levelItem.replace('{n}', lvl).replace('{nome}', COOP.sintonia.levels[lvl - 1].name)
      : coopKind === 'rally' ? ' · ' + metaName(startLevel('rally')) : '';
    rich($('host-mode'), TEXTS.roomMode.replace('{modo}', TEXTS.coopNames[coopKind] + lv));
    $('host-mode').hidden = false;
    hostBack = 'coop';
    show('host');
    h.onlineHost(coopKind, startLevel(coopKind, lvl));
  };
  $('btn-coop-back').onclick = () => show('menu');
}

// Menu Online: criar sala (mostra o código) ou entrar (digita o código).
function initOnline(h) {
  const input = $('join-code'), go = $('btn-join-go');
  // Servidor rápido (TURN da Cloudflare): a chave vem de quem cuida do jogo e fica só neste celular. O botão só
  // aparece com o Worker no config; o estado se atualiza quando a resposta dele chega.
  const key = $('turn-key'), turnEl = $('turn-status');
  const turnShow = () => {
    const st = h.turnState?.() || '';
    $('btn-turn').hidden = !st;
    rich($('btn-turn'), TEXTS.turnChip + (st === 'ok' ? ' ✓' : ''));
    rich(turnEl, TEXTS.turnStates[st] || '');
    turnEl.dataset.state = st;
    turnEl.classList.toggle('err', st === 'bad' || st === 'fail');
    turnEl.classList.toggle('blink', st === 'wait');
  };
  const turnAsk = (p) => { turnShow(); if (p) p.then(turnShow); };
  $('btn-online').onclick = () => { show('online'); turnAsk(h.warm?.()); };
  $('btn-online-back').onclick = () => show('menu');
  $('btn-turn').onclick = () => { key.value = h.turnKey?.() || ''; turnShow(); show('turn'); };
  const saveKey = () => { key.blur(); turnAsk(h.setTurnKey?.(key.value)); };
  $('btn-turn-save').onclick = saveKey;
  key.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveKey(); });
  $('btn-turn-back').onclick = () => { key.blur(); show('online'); turnShow(); };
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
  rich(el, text);
  el.classList.toggle('err', kind === 'err');
  el.classList.toggle('blink', kind === 'wait');
  if (where === 'join') $('btn-join-go').disabled = kind === 'wait';
}

export function showUpdate(on) { $('update').hidden = !on; }

export function netWait(on) { $('net-wait').hidden = !on; }

export function notice(text) {
  const el = $('notice');
  rich(el, text);
  el.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { el.hidden = true; }, 4500);
}

// relay: a conexão passa por um servidor (o 4G não deixou ligar direto): mostra, porque explica um ping alto.
export function setPing(ms, relay = false) {
  const el = $('net-ping');
  const t = (ms ? ms + ' ms' : '…') + (relay ? '\nservidor' : '');
  if (el.textContent !== t) el.textContent = t;
  el.classList.toggle('mid', ms > 120 && ms <= 250);
  el.classList.toggle('bad', ms > 250);
}

export function rematchWait(name) {
  const b = $('btn-rematch');
  b.disabled = true;
  rich(b, fill(TEXTS.rematchWait, name));
}

export function overNote(text) { rich($('over-note'), text); }
export function overGain(text) { rich($('over-gain'), text); }

// Aviso de página nova no álbum ou recompensa nova: um de cada vez, por cima de tudo, sem bloquear o toque.
const unlocks = [];
let unlockBusy = false;
export function unlockBanner(title, sub) {
  unlocks.push([title, sub]);
  if (!unlockBusy) nextUnlock();
}
function nextUnlock() {
  const el = $('unlock'), it = unlocks.shift();
  unlockBusy = !!it;
  if (!it) { el.hidden = true; return; }
  rich(el.querySelector('b'), it[0]);
  rich(el.querySelector('small'), it[1]);
  el.hidden = false;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
  setTimeout(nextUnlock, 2600);
}

// Placar das duas (2 Jogadoras e online), ou '' se ainda não jogaram.
export function duoLine() {
  if (!progress.hasDuo()) return '';
  const d = progress.duo();
  return TEXTS.duoScore.replace('{a}', PLAYERS.a.name).replace('{x}', d.a).replace('{y}', d.b).replace('{b}', PLAYERS.b.name);
}

// Pontinho de "novo" nos botões do álbum e das recompensas.
export function refreshBadges() {
  const u = progress.unseen();
  $('btn-album').classList.toggle('new', u.ach);
  const r = $('btn-rewards');
  if (r) r.classList.toggle('new', u.items);
}

// ---------- Recompensas ----------
// Por tipo (bolinha, mesa, efeito, trilha): liberadas dá pra usar; as outras mostram quantos corações faltam ou "só no baú".
function renderRewards(h) {
  const hearts = progress.hearts(), nx = progress.nextItem();
  const lines = [TEXTS.heartsTotal.replace('{h}', hearts),
    nx ? TEXTS.rewardsNext.replace('{icon}', `{{item:${nx.id}}}`).replace('{nome}', nx.name).replace('{n}', nx.at).replace('{f}', nx.at - hearts) : TEXTS.rewardsAll];
  $('rewards-stats').replaceChildren(...lines.map((t) => { const d = document.createElement('div'); rich(d, t); return d; }));
  $('rewards-list').replaceChildren(...Object.entries(REWARDS.slots).map(([slot, title]) => {
    const box = document.createElement('div'), lbl = document.createElement('p'), row = document.createElement('div');
    box.className = 'slot';
    lbl.className = 'label'; lbl.textContent = title;
    row.className = 'items';
    const on = progress.using(slot);
    row.append(...REWARDS.items.filter((it) => it.slot === slot).map((it) => {
      const b = document.createElement('button'), ic = document.createElement('span'), nm = document.createElement('span'), st = document.createElement('small');
      const owned = progress.owns(it);
      b.className = 'item' + (owned ? '' : ' locked') + (it.id === on ? ' on' : '');
      b.dataset.item = it.id;
      ic.className = 'ic'; ic.append(iconEl('item:' + it.id, 2));
      nm.textContent = it.name;
      rich(st, it.id === on ? TEXTS.itemOn : owned ? TEXTS.itemUse : it.chest ? TEXTS.itemChest : TEXTS.itemLocked.replace('{n}', it.at));
      b.disabled = !owned;
      b.onclick = () => { if (progress.equip(it.id)) { h.look(slot); renderRewards(h); } };
      b.append(ic, nm, st);
      return b;
    }));
    box.append(lbl, row);
    return box;
  }));
}

// ---------- Álbum de conquistas ----------
const fmtDate = (t) => { const d = new Date(t); return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0'); };
function renderAlbum() {
  const lines = [TEXTS.albumCount.replace('{k}', progress.achCount()).replace('{t}', ACHIEVEMENTS.length) + ' · ' + TEXTS.heartsTotal.replace('{h}', progress.hearts())];
  const duo = duoLine();
  if (duo) lines.push(duo);
  if (progress.chests()) lines.push(TEXTS.albumChests.replace('{n}', progress.chests()));
  $('album-stats').replaceChildren(...lines.map((t) => { const d = document.createElement('div'); rich(d, t); return d; }));
  $('album-pages').replaceChildren(...ACHIEVEMENTS.map((a) => {
    const at = progress.achAt(a.id), pg = document.createElement('div');
    pg.className = 'page' + (at ? '' : ' locked');
    const ic = document.createElement('span'), nm = document.createElement('b'), tx = document.createElement('p'), sm = document.createElement('small');
    ic.className = 'ic';
    ic.append(iconEl(at ? a.icon : 'lock', 2));
    nm.textContent = a.name;
    tx.textContent = at ? a.text : a.how;
    sm.textContent = at ? fmtDate(at) : '';
    pg.append(ic, nm, tx, sm);
    return pg;
  }));
}

export function rematchAsk(name) { rich($('over-note'), fill(TEXTS.rematchAsk, name)); }

export function setMuteIcon(muted) {
  document.querySelectorAll('.btn-sound').forEach((b) => rich(b, muted ? '🔇' : '🔊'));
  rich($('btn-mute'), muted ? TEXTS.unmute : TEXTS.mute);
  $('screen-sound').classList.toggle('muted', muted);
}

export function show(name) {
  for (const [k, el] of Object.entries(screens)) el.hidden = k !== name;
  $('cpu-levels').hidden = true;
  $('coop-where').hidden = true;
  $('coop-levels').hidden = true;
  if (name === 'menu') refreshBadges();
}

export function setHud(m, visible) {
  const hud = $('hud');
  hud.hidden = !visible;
  if (!m) return;
  hud.classList.toggle('local', m.mode === 'local');
  hud.classList.toggle('coop', !!m.coop);
  hud.classList.toggle('sintonia', !!m.coop && (m.coop.goal > 0 || !!m.coop.missions)); // com barra de progresso (meta, rodada, nível, ponte)
  $('net-ping').hidden = m.mode !== 'online';
  for (const s of [0, 1]) {
    const key = m.keys[s];
    $('name-' + s).textContent = m.mode === 'cpu' && s === 1 ? `${playerName(key)} (${TEXTS.cpuName})` : playerName(key);
    $('score-' + s).style.color = PLAYERS[key].color;
    $('bar-' + s).parentElement.style.setProperty('--pc', PLAYERS[key].color);
  }
}

// pw: estado dos poderes ({ bar:[n,n], stored:[p|null, p|null] }) ou null · cpu: [bool, bool] lados da CPU
// co: { best } do Modo Conexão (o placar é a sequência das duas juntas; os corações vêm do progress.js).
export function updateHud(m, pw, cpu = [false, false], co = null) {
  if (m.coop) {
    const c = m.coop, h = progress.hearts();
    const n = String(c.kind === 'letters' ? c.score : m.rally);
    const info = c.kind === 'letters' ? TEXTS.lettersHud.replace('{k}', c.score).replace('{n}', c.goal).replace('{h}', h)
      : c.kind === 'sintonia' ? sintoniaInfo(c, h)
      : c.kind === 'bridge' ? (c.time > 0 ? TEXTS.timeHud.replace('{s}', Math.ceil(c.time)) : '') + TEXTS.bridgeHud.replace('{p}', Math.floor(progressOf(c) * 100))
        : c.goal ? TEXTS.metaHud.replace('{g}', c.goal).replace('{h}', h)
        : TEXTS.coopHud.replace('{h}', h).replace('{n}', Math.max(co ? co.best : 0, m.rally));
    const wd = Math.round(progressOf(c) * 100) + '%'; // barra de sintonia (pontos ou missões)
    for (const s of [0, 1]) {
      const sc = $('score-' + s), nm = $('name-' + s), bi = $('bar-' + s);
      if (sc.textContent !== n) sc.textContent = n;
      rich(nm, info); // só refaz se mudou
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
    el.__rich = null; // o <small> abaixo muda o conteúdo: sempre refaz
    rich(el, text);
    if (sub) { const sm = document.createElement('small'); rich(sm, sub); el.appendChild(sm); }
    void el.offsetWidth;
    el.classList.add('show');
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { for (const s of [0, 1]) $('toast-' + s).classList.remove('show'); }, secs * 1000);
}

export function showOver(m, name) {
  const key = m.keys[m.winner];
  rich($('over-msg'), fill(CONFIG.WIN_MESSAGE, name));
  rich($('over-score'), `${m.score[0]} × ${m.score[1]}`);
  rich($('over-gain'), '');
  const box = $('over-portrait');
  box.textContent = '';
  box.parentElement.classList.remove('duo');
  box.style.setProperty('--pc', PLAYERS[key].color);
  box.appendChild(portrait(key));
  rich($('over-note'), '');
  $('btn-rematch').disabled = false;
  rich($('btn-rematch'), TEXTS.rematch);
  show('over');
}

// Linha do HUD na Sintonia: nível (níveis 1 e 2) ou qual missão (de quantas), tempo e progresso dela (3 a 5).
function sintoniaInfo(c, h) {
  if (!c.missions) return TEXTS.levelHud.replace('{n}', c.level).replace('{h}', h);
  const ms = c.missions[c.mi], time = c.time > 0 ? TEXTS.timeHud.replace('{s}', Math.ceil(c.time)) : '';
  if (!ms) return time + '💖';
  const num = TEXTS.missionNum.replace('{i}', c.mi + 1).replace('{t}', c.missions.length);
  const tpl = ms.t === 'streak' && c.streak >= ms.n ? TEXTS.missionHud.streakGo : TEXTS.missionHud[ms.t];
  return num + time + tpl.replace(/\{n\}/g, ms.n).replace('{k}', c.mp.k).replace('{a}', c.mp.a).replace('{b}', c.mp.b)
    .replace('{r}', Math.min(c.streak, ms.n));
}

// Fim de nível do Modo Conexão: as duas juntas no retrato.
export function showCoopOver(m, title, sub, next) {
  rich($('over-msg'), title);
  rich($('over-score'), sub);
  rich($('over-gain'), '');
  const box = $('over-portrait');
  box.textContent = '';
  box.parentElement.classList.add('duo');
  box.style.setProperty('--pc', '#ff9ec4');
  box.append(portrait(m.keys[0]), portrait(m.keys[1]));
  rich($('over-note'), '');
  $('btn-rematch').disabled = false;
  rich($('btn-rematch'), next);
  show('over');
}

export function setRotate(on) { $('rotate').hidden = !on; }

export function maybeInstallHint() {
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (ios && !standalone) $('install-hint').hidden = false;
}

export function setFps(v) { const el = $('fps'); el.hidden = false; el.textContent = v + ' fps'; }
