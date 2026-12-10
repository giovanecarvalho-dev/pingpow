// Boot, loop de passo fixo e máquina de estados.
import { CONFIG } from './config.js';
import { initInput, applyInput, setSingleSide, resetInput } from './input.js';
import { createMatch, updateMatch, isWin } from './match.js';
import { levelOf, spawnChest } from './coop.js';
import { initRender, draw, toLogical, refreshBackground, addTableHeart, takeTableHearts, setTheme } from './render.js';
import { loadSprites } from './sprites.js';
import { PADDLE_Y, stepPaddle, holdOf, simClock } from './physics.js';
import * as ui from './ui.js';
import * as fx from './fx.js';
import { createPowers, onHit, activate } from './powers.js';
import { createAI, updateAI } from './ai.js';
import * as audio from './audio.js';
import * as net from './net.js';
import * as pwa from './pwa.js';
import * as progress from './progress.js';
import { snapshot, packEvent, createReplica, pushSnap, pushEvents, takeEvents, applySnap, stepReplica, verdictOf } from './sync.js';

const { PHYS, TEXTS, PLAYERS, FX, RULES, AUDIO, BALL, PADDLE, NET, COOP, COLORS: C } = CONFIG;
const W = CONFIG.WORLD.w;
const { sfx } = audio;
const PARAMS = new URLSearchParams(location.search);
// ?debug=1&bot=hard → CPU contra CPU (pra testar e assistir). Com &online=1, a CPU joga a partida online.
const BOT = CONFIG.DEBUG ? PARAMS.get('bot') : null;
const BOT_LEVEL = CONFIG.CPU[BOT] ? BOT : 'hard';
// ?debug=1&bot=easy&coop=rally → as duas CPUs jogam um desafio do Modo Conexão.
const BOT_COOP = BOT && COOP[PARAMS.get('coop')] ? PARAMS.get('coop') : null;
const BOT_LVL = Math.max(1, Math.min(+PARAMS.get('lvl') || 1, COOP.sintonia.levels.length)); // &lvl=3: nível da Sintonia
const PINK = C.hearts;

// BOOT | MENU | PLAYING | PAUSED | GAME_OVER | NET_WAIT (online: reconectando) | CARD (carta aberta). POINT = fase da partida.
let state = 'BOOT';
let game = null;    // partida de verdade: { m, pw, ais } · online: host tem remote/out; convidada é uma réplica
let demo = null;    // CPU × CPU sem som, no fundo do menu
let last = 0, acc = 0, fpsT = 0, fpsN = 0;
let pausedByRotate = false;
let hitStop = 0, slow = false, hintPending = false;
// Online
let stepTs = 0;               // hora (host) do passo de física atual, pros eventos
let remoteIn = null;          // último input da convidada (host)
let votes = [false, false];   // revanche: [eu, a outra]
let netPrev = 'PAUSED', lastSnap = 0, lastInput = 0, inSeq = 0, lastPingUi = 0;
let hostCoop = null;  // desafio do Modo Conexão da sala que eu criei ({ kind, lvl }; null = competitivo)
let gameSeq = 0;      // id da partida online (snapshot e veredito de outra partida não entram)
const netStats = { verdicts: 0, stale: 0, timeouts: 0, waitMax: 0 }; // host (?debug=1: gameDebug.net())
let coopStats = null; // { best } do desafio atual, guardado no celular (os corações ficam no progress.js)
let cardPool = [], cardBag = []; // cartas ({ t: texto, w: quem escreveu }) e o saquinho de sorteio (sem repetir)
let meeting = false;  // "Distância não separa": as duas andando até o meio da ponte (antes da tela final)

function newGame(mode, keys, level, aiSides, coop = null, lvl = 1) {
  const ais = [null, null];
  for (const s of aiSides) ais[s] = createAI(coop ? 'coop' : level, s);
  return { m: createMatch(mode, keys, level, coop, lvl, startMission(coop, lvl)), pw: createPowers(), ais, restartAt: 0 };
}
// Nossa Sintonia: missão em que o nível começa (as que já cumpriram numa tentativa que acabou no tempo ficam salvas).
const startMission = (coop, lvl) => (coop === 'sintonia' ? progress.missionAt(lvl) : 0);
const newDemo = () => newGame('cpu', ['a', 'b'], CONFIG.CPU.demoLevel, [0, 1]);
const isHost = () => net.getRole() === 'host';
const onlineGame = () => !!game && game.m.mode === 'online';
// Lado controlado por alguém daqui (não CPU, não a outra jogadora do online).
const isMine = (g, s) => !g.ais[s] && !(g.remote && g.remote[s]);
const hudFlags = (g) => [0, 1].map((s) => !isMine(g, s));

function nameOf(m, side) {
  const n = PLAYERS[m.keys[side]].name;
  return m.mode === 'cpu' && side === 1 ? `${n} (${TEXTS.cpuName})` : n;
}

function startMatch(mode, level = 'normal') {
  const who = ui.getWho();
  const other = who === 'a' ? 'b' : 'a';
  beginMatch(newGame(mode, [who, other], level, mode === 'cpu' ? (BOT ? [0, 1] : [1]) : []));
}

// Modo Conexão neste celular (as duas no mesmo aparelho). Online, a sala é criada pelo onlineHost(kind, lvl).
function startCoop(kind, lvl = 1) {
  const who = ui.getWho();
  beginMatch(newGame('local', [who, who === 'a' ? 'b' : 'a'], 'coop', BOT ? [0, 1] : [], kind, lvl));
}

// Nível seguinte: venceu, o próximo (Sintonia: no último, repete · "Não deixa cair!": depois da última meta, o modo livre); perdeu, o mesmo.
const maxLevel = (kind) => (kind === 'sintonia' ? COOP.sintonia.levels.length : kind === 'rally' ? COOP.rally.metas.length + 1 : 1);
const nextLevel = (c) => (c.won ? Math.min(c.level + 1, maxLevel(c.kind)) : c.level);
const missionText = (ms) => TEXTS.missions[ms.t].replace('{n}', ms.n);

function beginMatch(g) {
  game = g;
  coopStats = g.m.coop ? ui.loadCoopStats(g.m.coop.kind) : null;
  takeTableHearts();
  meeting = false;
  setTheme(g.m.coop && g.m.coop.kind === 'bridge' ? 'bridge' : null);
  if (g.m.coop && g.m.coop.kind === 'bridge') {
    setTimeout(() => { if (game === g) ui.toast(TEXTS.bridgeStart, 2.6, 'rally', TEXTS.bridgeGoal); }, 300);
  }
  if (g.m.coop && g.m.coop.kind === 'rally') {
    const c = g.m.coop, mt = COOP.rally.metas[c.level - 1];
    const [t, sub] = mt ? [TEXTS.metaStart.replace('{i}', c.level).replace('{n}', c.goal), TEXTS.metaGoal.replace('{n}', c.goal)]
      : [TEXTS.freeStart, TEXTS.freeGoal.replace('{n}', coopStats.best)];
    setTimeout(() => { if (game === g) ui.toast(t, 2.6, 'rally', sub); }, 300);
  }
  if (g.m.coop && g.m.coop.kind === 'letters') {
    setTimeout(() => { if (game === g) ui.toast(TEXTS.coopNames.letters, 2.6, 'rally', TEXTS.lettersGoal.replace('{n}', g.m.coop.goal)); }, 300);
  }
  if (g.m.coop) resetCards(); // cartas: desafio próprio, objeto 💌 da sintonia e mensagem de uma delas no baú
  const lv = g.m.coop && levelOf(g.m.coop);
  if (lv) {
    const c = g.m.coop, goal = c.missions ? TEXTS.missionLine.replace('{i}', c.mi + 1).replace('{t}', c.missions.length).replace('{txt}', missionText(c.missions[c.mi])) : TEXTS.levelGoal;
    setTimeout(() => { if (game === g) ui.toast(TEXTS.levelStart.replace('{n}', c.level).replace('{nome}', lv.name), 2.6, 'rally', goal); }, 300);
    const lock = lv.lock && Math.min(...Object.values(lv.lock));
    const hint = lv.assist ? TEXTS.assistHint : lock ? TEXTS.lockHint.replace('{n}', lock) : '';
    if (hint) setTimeout(() => { if (game === g && state === 'PLAYING') ui.toast(hint, 2.6, 'rally'); }, 3200);
  }
  votes = [false, false];
  setSingleSide(g.m.mode !== 'local');
  resetInput();
  fx.clear();
  hitStop = 0; slow = false; acc = 0;
  hintPending = !BOT && ui.takeHint();
  ui.setHud(g.m, true);
  ui.show(null);
  ui.netWait(false);
  ui.showUpdate(false); // atualização só no menu (recarregar no meio da partida derrubaria o online)
  audio.music(progress.using('music')); // trilha da partida: a clássica ou a da recompensa
  audio.musicRate(1);
  audio.duck(false);
  state = 'PLAYING';
  progress.achieve('first');
  if (g.m.mode === 'online') progress.achieve('online');
}

function toMenu(msg) {
  if (net.active()) net.leave(true);
  game = null;
  fx.clear();
  takeTableHearts();
  meeting = false;
  setTheme(null);
  ui.setHud(null, false);
  ui.netWait(false);
  ui.show('menu');
  ui.showUpdate(pwa.hasUpdate());
  if (msg) ui.notice(msg);
  audio.music('menu');
  audio.duck(false);
  state = 'MENU';
}

// No online, pausar e continuar valem pras duas (fromNet = veio da outra).
function pause(fromNet = false) {
  if (state !== 'PLAYING') return;
  state = 'PAUSED';
  audio.duck(true);
  ui.show('pause');
  if (!fromNet && onlineGame()) net.send({ t: 'pause', on: 1 });
}

function resume(fromNet = false) {
  if (state !== 'PAUSED') return;
  if (isLandscape()) { if (fromNet && onlineGame()) net.send({ t: 'pause', on: 1 }); return; }
  state = 'PLAYING';
  resetInput();
  audio.duck(false);
  ui.show(null);
  last = performance.now();
  if (!fromNet && onlineGame()) net.send({ t: 'pause', on: 0 });
}

function rematch() {
  if (!game || state !== 'GAME_OVER') return;
  const c = game.m.coop;
  if (game.m.mode !== 'online') { if (c) startCoop(c.kind, nextLevel(c)); else startMatch(game.m.mode, game.m.level); return; }
  if (votes[0]) return;
  votes[0] = true;
  net.send({ t: 'rematch' });
  if (isHost() && votes[1]) startOnline();
  else ui.rematchWait(nameOf(game.m, 1));
}

// Toque/tecla de uma jogadora humana.
function usePower(side) {
  if (state !== 'PLAYING' || !game || !isMine(game, side)) return;
  if (game.replica) guestPower();
  else doPower(game, side, true);
}

function doPower(g, side, live) {
  const p = activate(g.pw, g.m, side);
  if (!p) return;
  if (g.out) g.out.push({ type: 'power', side, p, ts: Math.round(performance.now()) });
  powerFx(g, side, p, live);
}

function powerFx(g, side, p, live) {
  const own = g.m.paddles[side], foe = g.m.paddles[1 - side];
  if (p === 'freeze') {
    fx.burst(foe.x, foe.y, 30, ['#fff', C.freeze, '#5bc0ff'], { speed: [30, 140], life: [0.4, 0.9], size: [1, 3] });
    fx.ring(foe.x, foe.y, C.freeze, 30, 0.5);
    fx.flash(C.freeze, 0.35, 1 - side);
  } else {
    const fire = p === 'smash';
    fx.burst(own.x, own.y, 24, fire ? [C.fire, C.fire2, C.fire3] : [C.curve, C.curve2, '#fff'],
      { speed: [30, 120], life: [0.3, 0.7], size: [1, 3], grav: fire ? -60 : 0 });
    fx.ring(own.x, own.y, fire ? C.fire : C.curve, 26, 0.4);
  }
  if (!live) return;
  sfx.power(p);
  ui.toast(TEXTS.powerNames[p], 1.1, 'power-' + p);
}

// Efeito da rebatida (recompensa em uso): corações, estrelinhas, pétalas ou brilhos.
function hitLook(x, y, k, dir) {
  const look = progress.using('fx');
  if (look === 'stars') fx.burst(x, y, k > 0.5 ? 3 : 2, ['#ffd23f', '#fff6c2', '#ffffff'], { shape: 'star', dir, spread: 2.2, speed: [30, 80], life: [0.45, 0.8], grav: -20, drag: 2 });
  else if (look === 'petals') fx.burst(x, y, k > 0.5 ? 5 : 3, ['#ff9ec4', '#ffc2d6', '#ff7aa8'], { shape: 'petal', dir, spread: 2.6, speed: [25, 70], life: [0.7, 1.2], grav: 25, drag: 1.5 });
  else if (look === 'sparkle') fx.burst(x, y, k > 0.5 ? 4 : 3, ['#ffffff', '#b5ecff', '#ffb3d9', '#ffd23f'], { shape: 'spark', dir, spread: 3, speed: [30, 100], life: [0.35, 0.7], drag: 2.5 });
  else fx.burst(x, y, k > 0.5 ? 2 : 1, C.hearts, { heart: true, dir, spread: 2, speed: [30, 70], life: [0.45, 0.8], grav: -30, drag: 2 });
}

function onHitFx(g, e, live) {
  const m = g.m, up = e.side === 0 ? -1 : 1;
  const dir = up * Math.PI / 2, col = PLAYERS[m.keys[e.side]].color;
  const k = Math.max(0, (e.speed - BALL.startSpeed) / (BALL.maxSpeed - BALL.startSpeed));
  if (e.power === 'smash') {
    fx.burst(e.x, e.y, 28, [C.fire, C.fire2, C.fire3, '#fff'], { dir, spread: 2.2, speed: [60, 200], life: [0.3, 0.7], size: [1, 3] });
    fx.ring(e.x, e.y, C.fire2, 28, 0.35);
    fx.text(e.x, e.y + up * 18, TEXTS.pow, C.fire2, 27, 0.8); // 27 = 1 pixel da fonte por pixel do jogo
    fx.shake(FX.shakeSmash);
    fx.flash(C.fire, 0.3);
  } else if (e.power === 'curve') {
    fx.burst(e.x, e.y, 18, [C.curve, C.curve2, '#fff'], { dir, spread: 2.6, speed: [40, 140], life: [0.3, 0.6] });
    fx.ring(e.x, e.y, C.curve, 22, 0.35);
    fx.shake(3);
  } else {
    fx.burst(e.x, e.y, 5 + Math.round(k * 8), ['#fff', C.fire2, col], { dir, spread: 1.8, speed: [40, 110 + k * 80], life: [0.15, 0.35] });
    hitLook(e.x, e.y, k, dir);
    fx.ring(e.x, e.y, '#fff', 10 + k * 8, 0.2);
    fx.shake(FX.shakeHit * k * 2);
  }
  // Pausa de impacto. Rebatida que veio da outra tela (online, e.v): a bola já parou o tempo certo (takeVerdict).
  if (live && !e.v) hitStop = Math.max(hitStop, holdOf(e.power));
  // Barra de poder (no Modo Conexão não tem). A convidada recebe do host.
  const got = m.coop ? null : g.replica ? e.got : (e.got = onHit(g.pw, e.side));
  if (got) fx.burst(e.x, e.y, 14, ['#fff', C.fire2], { speed: [30, 90], life: [0.4, 0.8] });
  if (!live) return;
  sfx.hit(e.power, e.speed);
  if (got && isMine(g, e.side)) sfx.ready();
  if (!m.coop && e.rally % FX.rallyEvery === 0) { ui.toast(TEXTS.rally.replace('{n}', e.rally), 1.1, 'rally'); sfx.rally(); }
}

// Convidada: o host confirmou a rebatida dela (que já apareceu na hora). Daqui só o que ele sabe: poder e sequência.
function onHitEcho(g, e, live) {
  const p = g.m.paddles[e.side];
  if (e.got) fx.burst(p.x, p.y, 14, ['#fff', C.fire2], { speed: [30, 90], life: [0.4, 0.8] });
  if (!live) return;
  if (e.got && isMine(g, e.side)) sfx.ready();
  if (!g.m.coop && e.rally && e.rally % FX.rallyEvery === 0) { ui.toast(TEXTS.rally.replace('{n}', e.rally), 1.1, 'rally'); sfx.rally(); }
}

// ---------- Modo Conexão ----------
const addHearts = (n) => progress.addHearts(n);

// Página nova no álbum ou recompensa nova: aviso por cima de tudo (no jogo, nos menus e nas telas de fim).
progress.onUnlock((kind, d) => {
  if (kind === 'ach') ui.unlockBanner(TEXTS.achNew, TEXTS.achSub.replace('{icon}', `{{${d.icon}}}`).replace('{nome}', d.name).replace('{h}', CONFIG.REWARDS.achHearts));
  else ui.unlockBanner(TEXTS.itemNew, TEXTS.itemSub.replace('{icon}', `{{item:${d.id}}}`).replace('{nome}', d.name));
  if (state === 'MENU') ui.refreshBadges();
  sfx.ready();
});

function onHeart(g, e, live) {
  addTableHeart(e.x, e.y);
  fx.ring(e.x, e.y, '#ff7aa8', 12, 0.35);
  fx.burst(e.x, e.y, 8, PINK, { speed: [20, 60], life: [0.3, 0.6] });
  if (!live) return;
  addHearts(e.n);
  ui.popScore(0); ui.popScore(1);
  sfx.rally();
}

function onBonus(g, e, live) {
  fx.confetti(40, PINK);
  if (!live) return;
  addHearts(e.n);
  ui.toast(TEXTS.bonus.replace('{n}', e.n), 1.2, 'rally');
  sfx.point(true, true);
}

// A bola caiu: os corações da mesa voam, a sequência zera e, se passou do recorde, comemora.
function onDrop(g, e, live) {
  for (const h of takeTableHearts()) fx.burst(h.x, h.y, 6, PINK, { speed: [20, 70], life: [0.3, 0.6], grav: -40 });
  fx.burst(e.x, e.y, 20, ['#fff', '#cfd3e0', '#ff9ec4'], { speed: [30, 120], life: [0.3, 0.7], grav: 60 });
  fx.shake(FX.shakePoint);
  if (!live) return;
  hitStop = Math.max(hitStop, FX.pointStop);
  if (g.m.coop.kind !== 'rally') { ui.toast(TEXTS.dropZero, COOP.dropPause, 'point'); sfx.point(false, false); return; }
  const rec = e.streak > coopStats.best;
  const msg = e.streak ? TEXTS.drop.replace('{n}', e.streak) : TEXTS.dropZero;
  if (rec) {
    coopStats.best = e.streak;
    ui.saveCoopStats(g.m.coop.kind, coopStats);
    ui.toast(TEXTS.newRecord.replace('{n}', e.streak), COOP.dropPause + 0.6, 'rally', msg);
    fx.confetti(70, PINK);
    sfx.point(true, true);
  } else {
    ui.toast(msg, COOP.dropPause, 'point');
    sfx.point(false, false);
  }
}

// Meta cumprida ("Não deixa cair!"): guarda, dá corações e a página do álbum, e libera a próxima.
function onGoal(g, e, live) {
  for (const h of takeTableHearts()) fx.burst(h.x, h.y, 6, PINK, { heart: true, speed: [20, 70], life: [0.5, 0.9], grav: -40, drag: 2 });
  fx.confetti(FX.confetti);
  fx.flash('#fff', 0.5);
  if (!live) return;
  state = 'GAME_OVER';
  const metas = COOP.rally.metas, lvl = e.level, mt = metas[lvl - 1], last = lvl >= metas.length;
  if (e.n > coopStats.best) { coopStats.best = e.n; ui.saveCoopStats('rally', coopStats); }
  progress.setMeta('rally', lvl);
  if (hostCoop) hostCoop.lvl = Math.min(lvl + 1, maxLevel('rally'));
  sfx.final();
  audio.music('win');
  ui.showCoopOver(g.m, last ? TEXTS.metaAll : TEXTS.metaDone, TEXTS.metaSub.replace('{n}', e.n).replace('{h}', mt.hearts), last ? TEXTS.metaFree : TEXTS.metaNext);
  addHearts(mt.hearts);
  progress.achieve('rally_' + lvl);
  if (g.m.mode === 'online' && votes[1]) ui.rematchAsk(nameOf(g.m, 1));
  if (BOT) setTimeout(() => { if (state === 'GAME_OVER') rematch(); }, 3000);
}

// Rodada das cartas completa (depois de fechar a última): "correio entregue".
function roundOver(g) {
  state = 'GAME_OVER';
  const c = g.m.coop, L = COOP.letters;
  fx.confetti(FX.confetti);
  sfx.final();
  audio.music('win');
  ui.showCoopOver(g.m, TEXTS.roundDone, TEXTS.roundSub.replace('{n}', c.goal).replace('{h}', L.roundHearts), TEXTS.roundNext);
  addHearts(L.roundHearts);
  progress.achieve('letters_round');
  if (g.m.mode === 'online' && votes[1]) ui.rematchAsk(nameOf(g.m, 1));
  if (BOT) setTimeout(() => { if (state === 'GAME_OVER') rematch(); }, 3000);
}

// ---------- Nossa Sintonia ----------
const COLLECT_FX = { heart: C.hearts, flower: ['#ff4f8b', '#ffc2d6', '#3fae5a', '#fff'], star: ['#ffd23f', '#fff6c2', '#fff'], plane: ['#c8d4ff', '#fff', '#ff9ec4'] };

function onCollect(g, e, live) {
  fx.burst(e.x, e.y, 14, COLLECT_FX[e.k] || C.hearts, { speed: [30, 100], life: [0.4, 0.8], size: [1, 2] });
  fx.burst(e.x, e.y, 6, C.hearts, { heart: true, speed: [20, 70], life: [0.6, 1], grav: -40, drag: 2 });
  fx.ring(e.x, e.y, '#fff', 20, 0.4);
  fx.text(e.x, e.y - 12, '+' + e.pts, e.k === 'star' ? '#ffd23f' : '#ffb3d9', 18, 0.8);
  if (!live) return;
  if (e.k === 'plane') { ui.toast(TEXTS.bonus.replace('{n}', e.pts).replace('❤️', '✈️'), 1, 'rally'); sfx.point(true, false); } else sfx.ready();
  ui.popScore(0); ui.popScore(1);
}

// Missão cumprida (níveis 3 a 5): comemora, guarda (se o tempo acabar, a próxima tentativa começa na seguinte) e
// mostra a próxima. Online, as duas guardam.
function onMission(g, e, live) {
  fx.burst(W / 2, CONFIG.WORLD.h / 2, 26, C.hearts, { heart: true, speed: [40, 140], life: [0.7, 1.3], size: [1, 2], grav: -30, drag: 2 });
  if (!live) return;
  const c = g.m.coop, next = c.missions[e.i];
  if (next) progress.setMission(c.level, e.i);
  if (next) ui.toast(TEXTS.missionDone, 2.4, 'rally', TEXTS.missionLine.replace('{i}', e.i + 1).replace('{t}', c.missions.length).replace('{txt}', missionText(next)));
  sfx.point(true, false);
}

// Acabou o tempo: tenta de novo o mesmo nível (o que já liberaram e os corações continuam).
function onTimeUp(g, e, live) {
  fx.flash('#ff4f8b', 0.3);
  if (!live) return;
  state = 'GAME_OVER';
  const c = g.m.coop;
  if (hostCoop) hostCoop.lvl = c.level;
  audio.music(null);
  sfx.lose();
  setTimeout(() => { if (state === 'GAME_OVER') audio.music('menu'); }, 2200);
  const lv = levelOf(c), mi = Math.max(0, e.mi != null ? e.mi : c.mi);
  if (lv && c.missions) progress.setMission(c.level, mi); // a missão em que estavam (se um aviso de missão se perdeu no online)
  const sub = !lv ? TEXTS.bridgeTimeUp : c.missions ? TEXTS.timeUpSub.replace('{i}', Math.min(mi + 1, c.missions.length)).replace('{t}', c.missions.length)
    : TEXTS.levelStart.replace('{n}', c.level).replace('{nome}', lv.name);
  ui.showCoopOver(g.m, TEXTS.timeUp, sub, TEXTS.tryAgain);
  if (g.m.mode === 'online' && votes[1]) ui.rematchAsk(nameOf(g.m, 1));
  if (BOT) setTimeout(() => { if (state === 'GAME_OVER') rematch(); }, 3000);
}

// Barra cheia: nível completo. Abre o próximo (guardado no celular) e dá corações.
function onLevelUp(g, e, live) {
  fx.confetti(FX.confetti);
  fx.flash('#fff', 0.5);
  if (!live) return;
  state = 'GAME_OVER';
  const c = g.m.coop, last = c.level >= COOP.sintonia.levels.length;
  const found = last && coopStats.best <= COOP.sintonia.levels.length; // 1ª vez: abre a fase secreta
  if (c.level + 1 > coopStats.best) coopStats.best = c.level + 1; // nível liberado (depois do último: a fase secreta)
  ui.saveCoopStats('sintonia', coopStats);
  if (hostCoop) hostCoop.lvl = nextLevel(c);
  sfx.final();
  audio.music('win');
  ui.showCoopOver(g.m, last ? TEXTS.allDone : TEXTS.levelDone,
    TEXTS.levelReward.replace('{h}', COOP.sintonia.levelHearts).replace('{nome}', levelOf(c).name), last ? TEXTS.levelAgain : TEXTS.levelNext);
  if (found) ui.overNote(TEXTS.secretFound);
  progress.clearMission(c.level); // jogar de novo: começa da 1ª missão
  addHearts(COOP.sintonia.levelHearts);
  progress.achieve('sintonia_' + c.level);
  // Online, o nível pode ter sido liberado no outro celular: as páginas dos anteriores entram juntas (sem aviso).
  for (let i = 1; i < c.level; i++) progress.achieve('sintonia_' + i, true);
  if (g.m.mode === 'online' && votes[1]) ui.rematchAsk(nameOf(g.m, 1));
  if (BOT) setTimeout(() => { if (state === 'GAME_OVER') rematch(); }, 3000);
}

// ---------- Distância não separa ----------
function onPlank(g, e) {
  fx.burst(e.x, e.y, 10, C.hearts, { heart: true, speed: [20, 80], life: [0.5, 1], grav: -30, drag: 2 });
  fx.ring(e.x, e.y, '#ffd23f', 18, 0.4);
}

// Ponte pronta: as duas andam até o meio e se encontram; depois, a frase do reencontro.
function onBuilt(g, e, live) {
  g.m.coop.won = true; // na convidada, a réplica fica sabendo por aqui
  fx.confetti(FX.confetti);
  fx.flash('#fff', 0.5);
  if (!live) return;
  state = 'GAME_OVER';
  meeting = true;
  coopStats.best++; // pontes construídas
  ui.saveCoopStats('bridge', coopStats);
  addHearts(COOP.bridge.hearts);
  progress.achieve('bridge');
  sfx.final();
  audio.music('win');
  setTimeout(() => {
    if (game !== g || state !== 'GAME_OVER') return;
    meeting = false;
    fx.confetti(FX.confetti / 2);
    ui.showCoopOver(g.m, CONFIG.REUNION_MESSAGE, TEXTS.reunionSub.replace('{h}', COOP.bridge.hearts), TEXTS.playAgain);
    if (g.m.mode === 'online' && votes[1]) ui.rematchAsk(nameOf(g.m, 1));
    if (BOT) setTimeout(() => { if (state === 'GAME_OVER') rematch(); }, 3000);
  }, COOP.bridge.meetSecs * 1000 + 900);
}

// ---------- Cartas que atravessam a distância ----------
function resetCards() {
  cardPool = [...COOP.letters.cards.map((t) => ({ t, w: null })), ...ui.loadCards()];
  cardBag = [];
}

function pickCard() {
  if (!cardBag.length) {
    cardBag = cardPool.slice();
    for (let i = cardBag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cardBag[i], cardBag[j]] = [cardBag[j], cardBag[i]]; }
  }
  return cardBag.pop();
}

// A bola abriu o envelope: o host sorteia a carta (vai junto no evento) e o jogo para nas duas telas.
function onLetter(g, e, live) {
  fx.burst(e.x, e.y, 18, C.hearts, { heart: true, speed: [30, 110], life: [0.6, 1.1], size: [1, 2], grav: -40, drag: 2 });
  fx.burst(e.x, e.y, 10, ['#fff6ea', '#fff'], { speed: [30, 90], life: [0.3, 0.6] });
  fx.ring(e.x, e.y, '#ff9ec4', 26, 0.5);
  if (!g.replica && e.card == null) { const c = pickCard(); e.card = c.t; e.by = c.w; }
  if (e.last) g.m.coop.won = true; // última da rodada (na convidada, a réplica fica sabendo por aqui)
  if (!live) return;
  if (g.m.coop.kind === 'letters') { coopStats.best++; ui.saveCoopStats('letters', coopStats); addHearts(COOP.letters.hearts); } // "recorde" = total de cartas abertas
  progress.achieve('letter');
  progress.readCard(COOP.letters.cards.indexOf(e.card));
  sfx.ready();
  openCard(e.card, e.by);
}

function openCard(text, by) {
  openPopup(by && PLAYERS[by] ? ui.fill(TEXTS.cardFrom, PLAYERS[by].name) : TEXTS.cardTitle, text, TEXTS.cardHint);
}

// Carta ou baú: o jogo para e mostra (nas duas telas, no online) até tocarem em Continuar.
function openPopup(title, text, hint) {
  if (state !== 'PLAYING') return;
  state = 'CARD';
  audio.duck(true); // música baixinha enquanto elas conversam
  ui.showCard(text, title, game.m.mode === 'local', hint);
  if (BOT) setTimeout(() => closeCard(), onlineGame() ? 6000 : 2000); // CPU de teste: continua sozinha (online, dá tempo da outra tocar)
}

// ---------- Baús (missão surpresa) ----------
function onChestSpawn(g, e, live) {
  fx.ring(e.x, e.y, '#ffd23f', 22, 0.5);
  fx.burst(e.x, e.y, 14, ['#ffd23f', '#fff6c2', '#ff9ec4'], { shape: 'spark', speed: [20, 70], life: [0.4, 0.8] });
  if (!live) return;
  ui.toast(TEXTS.chestSpawn, 2.6, 'rally', e.quick ? TEXTS.chestQuick.replace('{s}', Math.round(e.quick)) : TEXTS.chestStreak.replace('{n}', e.n));
  sfx.ready();
}

function onChestGone(g, e, live) {
  fx.burst(e.x, e.y, 16, ['#fff', '#cfd3e0', '#ffd23f'], { speed: [20, 70], life: [0.3, 0.6], grav: -20 });
  if (live) ui.toast(TEXTS.chestGone, 1.4, 'point');
}

// O que sai do baú (quem simula sorteia; vai junto no evento): recompensa que falta (as do baú saem mais),
// uma carta escrita por elas ou corações.
function rollChest() {
  const K = CONFIG.CHEST, r = Math.random();
  const pool = CONFIG.REWARDS.items.filter((it) => !it.def && !progress.owns(it)).flatMap((it) => (it.chest ? [it, it] : [it]));
  const mine = cardPool.filter((c) => c.w);
  if (r < K.item && pool.length) return { t: 'item', id: pool[Math.floor(Math.random() * pool.length)].id };
  if (r < K.item + K.card && mine.length) { const c = mine[Math.floor(Math.random() * mine.length)]; return { t: 'card', text: c.t, by: c.w }; }
  return { t: 'hearts', n: K.hearts[Math.floor(Math.random() * K.hearts.length)] };
}

function onChest(g, e, live) {
  fx.confetti(60, ['#ffd23f', '#fff6c2', '#ff9ec4', '#ff4f8b']);
  fx.burst(e.x, e.y, 24, ['#ffd23f', '#fff6c2', '#fff'], { shape: 'spark', speed: [30, 120], life: [0.5, 1] });
  fx.ring(e.x, e.y, '#ffd23f', 30, 0.5);
  if (!g.replica && !e.rw) e.rw = rollChest();
  if (!live) return;
  const rw = e.rw || { t: 'hearts', n: CONFIG.CHEST.hearts[0] };
  let title = TEXTS.chestTitle, text, hint = '';
  if (rw.t === 'item') {
    const it = progress.itemOf(rw.id);
    if (it && progress.grant(it.id, true)) { text = TEXTS.chestItem.replace('{icon}', `{{item:${it.id}}}`).replace('{nome}', it.name); hint = TEXTS.chestHint; }
    else { // este celular já tinha (no online, cada uma tem as suas): vira corações
      const n = CONFIG.CHEST.hearts[0];
      addHearts(n);
      text = it ? TEXTS.chestOwned.replace('{icon}', `{{item:${it.id}}}`).replace('{nome}', it.name).replace('{n}', n) : TEXTS.chestHearts.replace('{n}', n);
    }
  } else if (rw.t === 'card') {
    title = PLAYERS[rw.by] ? TEXTS.chestCard.replace('{nome}', PLAYERS[rw.by].name) : TEXTS.cardTitle;
    text = rw.text;
  } else { addHearts(rw.n); text = TEXTS.chestHearts.replace('{n}', rw.n); }
  progress.chestOpened();
  sfx.point(true, true);
  openPopup(title, text, hint);
}

// Continuar (vale pras duas no online, como a pausa).
function closeCard(fromNet = false) {
  if (state !== 'CARD') return;
  state = 'PLAYING';
  resetInput();
  audio.duck(false);
  ui.show(null);
  last = performance.now();
  if (!fromNet && onlineGame()) net.send({ t: 'card', on: 0 });
  const c = game.m.coop;
  if (c && c.kind === 'letters' && c.won) roundOver(game);
}

function onPoint(g, e, live) {
  const m = g.m, col = PLAYERS[m.keys[e.side]].color;
  fx.burst(e.x, e.y, e.final ? 50 : 30, [col, '#fff', C.fire2], { speed: [40, 170], life: [0.4, 0.9], size: [1, 3], grav: 60 });
  fx.burst(e.x, e.y, e.final ? 24 : 10, C.hearts, { heart: true, speed: [30, 110], life: [0.6, 1.2], size: [1, 2], grav: -40, drag: 2 });
  fx.ring(e.x, e.y, col, 30, 0.45);
  fx.shake(e.final ? FX.shakeFinal : FX.shakePoint);
  fx.flash(e.final ? '#fff' : col, e.final ? 0.6 : 0.22, e.final ? -1 : 1 - e.side);
  if (e.final) fx.confetti(FX.confetti);
  if (!live) return;
  hitStop = Math.max(hitStop, FX.pointStop);
  const good = m.mode === 'local' || e.side === 0 || !!BOT; // contra a CPU e no online, o lado 0 sou eu
  sfx.point(good, e.rally >= 6);
  if (e.final) sfx.final();
  ui.toast(ui.fill(TEXTS.point, nameOf(m, e.side)), e.final ? RULES.finalPause : RULES.pointPause, 'point');
  ui.popScore(e.side);
}

function onWin(g, e, live) {
  if (!live) { g.restartAt = performance.now() + 2500; return; }
  state = 'GAME_OVER';
  g.m.winner = e.side;
  fx.confetti(FX.confetti / 2);
  const lost = g.m.mode !== 'local' && e.side === 1 && !BOT;
  if (lost) {
    audio.music(null);
    sfx.lose();
    setTimeout(() => { if (state === 'GAME_OVER') audio.music('menu'); }, 2200);
  } else audio.music('win');
  ui.showOver(g.m, nameOf(g.m, e.side));
  // Corações, medalha contra a CPU e placar das duas (2 Jogadoras e online). No online, lado 0 = eu.
  const m = g.m, h = progress.matchEnd(m.mode, m.level, m.mode !== 'local' && e.side === 0, m.mode === 'cpu' ? null : m.keys[e.side]);
  const duo = m.mode === 'cpu' ? '' : ui.duoLine();
  ui.overGain(TEXTS.gain.replace('{h}', h) + (duo ? ' · ' + duo : ''));
  if (g.m.mode === 'online' && votes[1]) ui.rematchAsk(nameOf(g.m, 1));
  if (BOT) setTimeout(() => { if (state === 'GAME_OVER') rematch(); }, 5000);
}

function handleEvents(g, live) {
  const m = g.m;
  for (const e of m.events) {
    if (e.type === 'serve') {
      if (!live) continue;
      const mp = e.mp >= 0, who = ui.fill(TEXTS.serve, nameOf(m, e.side));
      audio.musicRate(mp ? AUDIO.matchPointRate : 1);
      if (mp) {
        sfx.matchPoint();
        ui.toast(TEXTS.matchPoint, RULES.serveDelay + 0.3, 'match', who);
        for (let i = 0; i < 14; i++) fx.floatHeart(C.hearts); // corações subindo pela mesa
      }
      else if (hintPending) { ui.toast(who, RULES.serveDelay + 1.5, 'serve', TEXTS.dragHint); hintPending = false; }
      else ui.toast(who, RULES.serveDelay, 'serve');
    } else if (e.type === 'launch') { if (live) sfx.serve(); }
    else if (e.type === 'hit') { if (e.echo) onHitEcho(g, e, live); else onHitFx(g, e, live); }
    else if (e.type === 'bounce') {
      fx.ring(e.x, e.y, '#ffffff', 6, 0.22);
      fx.burst(e.x, e.y, 3, ['#dff5e8', '#9fd8bd'], { speed: [10, 30], life: [0.15, 0.3] });
      if (live) sfx.bounce();
    } else if (e.type === 'wall') {
      fx.burst(e.x, e.y, 4, ['#fff', '#cfd3e0'], { dir: e.x < W / 2 ? 0 : Math.PI, spread: 2, speed: [20, 60], life: [0.15, 0.35] });
      if (live) sfx.wall();
    } else if (e.type === 'point') onPoint(g, e, live);
    else if (e.type === 'win') onWin(g, e, live);
    else if (e.type === 'heart') onHeart(g, e, live);
    else if (e.type === 'bonus') onBonus(g, e, live);
    else if (e.type === 'drop') onDrop(g, e, live);
    else if (e.type === 'goal') onGoal(g, e, live);
    else if (e.type === 'chestSpawn') onChestSpawn(g, e, live);
    else if (e.type === 'chestGone') onChestGone(g, e, live);
    else if (e.type === 'chest') onChest(g, e, live);
    else if (e.type === 'letter') onLetter(g, e, live);
    else if (e.type === 'collect') onCollect(g, e, live);
    else if (e.type === 'levelup') onLevelUp(g, e, live);
    else if (e.type === 'mission') onMission(g, e, live);
    else if (e.type === 'timeup') onTimeUp(g, e, live);
    else if (e.type === 'plank') { onPlank(g, e); if (live) sfx.rally(); }
    else if (e.type === 'built') onBuilt(g, e, live);
    else if (e.type === 'power') powerFx(g, e.side, e.p, live); // só na convidada
  }
  if (g.out) for (const e of m.events) { const o = packEvent(e, stepTs); if (o) g.out.push(o); } // host → convidada
  m.events.length = 0;
}

// Raquete de quem joga (dedo daqui ou input da convidada, no host). Retorna false se o lado é da CPU.
function humanInput(g, s) {
  const p = g.m.paddles[s];
  if (g.ais[s]) return false;
  if (!(g.remote && g.remote[s])) applyInput(p);
  else if (remoteIn) { p.target = remoteIn.x; p.speedMul = Math.min(1, Math.max(0.1, remoteIn.sm || 1)); p.touch = remoteIn.tc !== 0; }
  return true;
}

function stepGame(g, dt, live) {
  const m = g.m;
  for (const s of [0, 1]) if (!humanInput(g, s)) updateAI(g.ais[s], m, g.pw, dt, (side) => doPower(g, side, live));
  updateMatch(m, dt);
  handleEvents(g, live);
}

// Pausa de impacto: a bola e a CPU param, mas a raquete de quem joga continua seguindo o dedo
// (no smash a pausa é de 0,11 s, e a raquete parada parecia atraso).
function moveHumans(g, dt) {
  for (const s of [0, 1]) if (humanInput(g, s)) stepPaddle(g.m.paddles[s], dt);
}

// Câmera lenta + zoom quando a bola já passou da raquete no ponto que fecha a partida.
function updateSlowMo() {
  const m = game.m, b = m.ball;
  if (m.coop) return;
  let on = false;
  if (m.phase === 'rally') {
    const loser = b.vy > 0 ? 0 : 1, reach = PADDLE.h / 2 + BALL.radius;
    const past = loser === 0 ? b.y > PADDLE_Y[0] + reach : b.y < PADDLE_Y[1] - reach;
    on = past && isWin(m.score[1 - loser] + 1, m.score[loser]);
  }
  if (on || on !== slow) fx.zoom(on ? FX.slowZoom : 1, b.x, b.y);
  slow = on;
}

// ---------- Online ----------
// Host: começa (ou recomeça) a partida. A convidada joga do lado 1: a raquete dela aqui é uma cópia (o dedo
// dela chega pela rede) e as rebatidas dela são decididas no celular dela (vereditos, ver sync.js).
function startOnline() {
  const who = ui.getWho(), keys = [who, who === 'a' ? 'b' : 'a']; // se escolheram a mesma, a convidada fica com a outra
  const g = newGame('online', keys, BOT_LEVEL, BOT ? [0] : [], hostCoop && hostCoop.kind, hostCoop ? hostCoop.lvl : 1);
  g.id = ++gameSeq + Math.floor(Math.random() * 1e6) * 100;
  g.remote = [false, true];
  g.m.paddles[1].remote = true;
  g.out = [];
  remoteIn = null;
  const mi = g.m.coop ? g.m.coop.mi : 0; // Sintonia: missão em que começa (a deste celular)
  net.send({ t: 'start', keys, coop: hostCoop && hostCoop.kind, lvl: hostCoop && hostCoop.lvl, sv: g.m.server, id: g.id, mi });
  beginMatch(g);
}

// Convidada: a bola e a raquete dela rodam aqui; placar, regras e o resto vêm do host.
function startGuest(keys, coop, lvl, sv, id, mi) {
  const g = createReplica(keys, coop, lvl, sv, id, mi);
  if (BOT) g.ais[0] = createAI(coop ? 'coop' : BOT_LEVEL, 0);
  beginMatch(g);
  if (coop) net.send({ t: 'cards', list: ui.loadCards() }); // as cartas dela também entram no sorteio (cartas e baús)
}

// Poder da convidada: o host ativa, mas aqui o botão some, o efeito aparece e a raquete já fica armada na hora
// (a rebatida dela é decidida aqui).
function guestPower() {
  const p = game.pw.stored[0];
  if (state !== 'PLAYING' || !p) return;
  game.pending = performance.now();
  game.pw.stored[0] = null;
  if (p !== 'freeze') game.m.paddles[0].armed = p;
  powerFx(game, 0, p, true);
  net.send({ t: 'pw' });
}

const clock = { toLocal: net.toLocal };

function guestFrame(now, dt) {
  const g = game, m = g.m, own = m.paddles[0];
  const due = takeEvents(g, clock); // eventos do host: placar, fase, rebatidas dele, cartas…
  applySnap(g, now, dt);
  if (state === 'PLAYING') {
    if (g.ais[0]) updateAI(g.ais[0], m, g.pw, dt, guestPower);
    else applyInput(own);
    updateSlowMo();
    const from = m.events.length;
    stepReplica(g, dt, now, slow ? FX.slowMo : 1);
    // Rebateu, deixou passar ou sacou: o veredito vai na hora (canal confiável).
    for (let i = from; i < m.events.length; i++) {
      const e = m.events[i];
      if (e.side === 0 && e.st && !e.v && (e.type === 'hit' || e.type === 'pass' || e.type === 'launch')) net.send(verdictOf(g, e, net.toRemote));
    }
    if (now - lastInput >= 1000 / NET.inputRate - 4) { // onde a raquete dela está (o host desenha e usa se precisar decidir por ela)
      lastInput = now;
      net.sendFast({ t: 'i', x: Math.round((W - own.x) * 10) / 10, sm: own.speedMul, tc: own.touch ? 1 : 0, sq: ++inSeq });
    }
  } else if (slow) updateSlowMo();
  m.events.unshift(...due);
  handleEvents(g, true);
  ui.updateHud(m, g.pw, hudFlags(g), coopStats);
}

function hostSend(now) {
  const g = game;
  if (!net.active() || net.isLost()) { g.out = []; return; }
  // Quanto esperar o veredito da convidada antes de decidir aqui: o ping (ida e volta) e uma folga.
  g.m.paddles[1].maxWait = Math.min(0.9, 0.25 + net.getPing() / 1000);
  const b = g.m.ball;
  if (b.wait === 1) netStats.waitMax = Math.max(netStats.waitMax, b.waitT);
  if (g.out.length) {
    for (const e of g.out) if (e.o) netStats.timeouts++;
    net.send({ t: 'e', ev: g.out });
    g.out = [];
  }
  if (now - lastSnap >= 1000 / NET.snapRate - 4) {
    lastSnap = now;
    const ts = state === 'PLAYING' ? now - (acc / (slow ? FX.slowMo : 1)) * 1000 : now;
    net.sendFast(snapshot(g, ts));
  }
}

// Host: veredito da convidada (rebateu, passou ou sacou). Vale se for do voo atual da bola daqui.
function takeVerdictMsg(g, v) {
  const m = g.m, b = m.ball, p = m.paddles[1];
  const ok = v.id === g.id && Array.isArray(v.s) && (v.k === 'serve' ? m.phase === 'serve' && m.server === 1 && v.a === b.n
    : m.phase === 'rally' && v.a === b.n && p.closed !== b.n);
  if (!ok) { netStats.stale++; return; }
  p.verdict = { k: v.k, s: v.s, n: v.n, pw: v.pw || null, hs: v.hs || 0, at: Math.min(performance.now(), v.ts) };
  if (v.k !== 'serve' && !(b.vy < 0)) b.wait = 1; // a bola daqui nem ia pra ela: vale a de lá
  netStats.verdicts++;
}

function onNetMessage(msg) {
  const host = isHost(), replica = game && game.replica;
  switch (msg.t) {
    case 'start': if (!host) startGuest(msg.keys, msg.coop || null, msg.lvl || 1, msg.sv || 0, msg.id || 0, msg.mi || 0); break;
    case 's': if (replica) pushSnap(game, msg, clock); break;
    case 'e': if (replica) pushEvents(game, msg.ev); break;
    case 'v': if (host && game && game.out) takeVerdictMsg(game, msg); break;
    case 'i': if (host && (!remoteIn || msg.sq > remoteIn.sq)) remoteIn = msg; break;
    case 'pw': if (host && game && state === 'PLAYING') doPower(game, 1, true); break;
    case 'pause': if (msg.on) pause(true); else resume(true); break;
    case 'card': closeCard(true); break;
    case 'cards':
      if (host && game && game.m.coop && Array.isArray(msg.list)) {
        const max = COOP.letters.maxLen;
        cardPool.push(...msg.list.filter((c) => c && typeof c.t === 'string' && c.t.length <= max)
          .slice(0, COOP.letters.maxCards).map((c) => ({ t: c.t, w: PLAYERS[c.w] ? c.w : null })));
        cardBag = [];
      }
      break;
    case 'rematch':
      votes[1] = true;
      if (state !== 'GAME_OVER') break; // ainda vendo o fim: o recado aparece na tela de vitória
      if (host && votes[0]) startOnline();
      else ui.rematchAsk(nameOf(game.m, 1));
      break;
    case 'bye': toMenu(game ? ui.fill(TEXTS.netLeft, nameOf(game.m, 1)) : TEXTS.netLost); break;
    default: break;
  }
}

const NET_ERR = { server: 'netServer', noRoom: 'netNoRoom', version: 'netVersion', busy: 'netBusy', lost: 'netLost' };

function netHandlers(where) {
  return {
    code: ui.setRoomCode,
    warn: () => ui.netStatus('host', TEXTS.netVersion, 'err'),
    ready: () => { if (isHost()) startOnline(); else ui.netStatus('join', TEXTS.connected, 'wait'); },
    message: onNetMessage,
    lost: () => {
      if (!onlineGame() || state === 'NET_WAIT') return;
      netPrev = state === 'PLAYING' ? 'PAUSED' : state; // ao voltar, fica pausado
      if (state === 'PLAYING') audio.duck(true);
      state = 'NET_WAIT';
      ui.netWait(true);
    },
    back: () => {
      if (state !== 'NET_WAIT') return;
      ui.netWait(false);
      state = netPrev;
      if (state === 'PAUSED') { ui.show('pause'); net.send({ t: 'pause', on: 1 }); }
    },
    fail: (why) => {
      const text = TEXTS[NET_ERR[why] || 'netFail'];
      if (onlineGame()) toMenu(text);
      else ui.netStatus(where, text, 'err');
    },
  };
}

function frame(now) {
  const dt = Math.min((now - last) / 1000, PHYS.maxFrame);
  last = now;
  if (game && game.replica) {
    if (state === 'PLAYING' || state === 'GAME_OVER') guestFrame(now, dt);
  } else if (state === 'PLAYING') {
    const rate = slow ? FX.slowMo : 1;
    acc += dt * rate;
    // Pausa de impacto: conta a partir do passo da rebatida (o resto do quadro já é pausa), não do próximo quadro.
    // Online, a outra tela para exatamente esse tanto.
    while (acc >= PHYS.step && state === 'PLAYING') {
      if (hitStop > 0) {
        const h = Math.min(hitStop, acc / rate);
        hitStop -= h; acc -= h * rate;
        if (game) moveHumans(game, h);
        continue;
      }
      stepTs = now - ((acc - PHYS.step) / rate) * 1000;
      simClock.t = stepTs;
      stepGame(game, PHYS.step, true);
      acc -= PHYS.step;
    }
    if (game) { updateSlowMo(); ui.updateHud(game.m, game.pw, hudFlags(game), coopStats); }
  } else if (state === 'MENU' || state === 'BOOT') {
    if (!demo || (demo.restartAt && now > demo.restartAt)) demo = newDemo();
    if (Math.random() < dt * 1.6) fx.floatHeart(); // coraçõezinhos subindo no fundo do menu
    acc += dt;
    while (acc >= PHYS.step) { stepGame(demo, PHYS.step, false); acc -= PHYS.step; }
  } else acc = 0;
  if (state === 'GAME_OVER' && Math.random() < dt * 3) fx.floatHeart(C.hearts);
  if (game && game.out) hostSend(now);
  if (onlineGame() && now - lastPingUi > 500) { lastPingUi = now; ui.setPing(net.getPing(), net.isRelay()); }
  const shown = state === 'MENU' || state === 'BOOT' ? demo : game;
  const ready = shown && !(shown.replica && shown.off == null); // convidada: espera o 1º snapshot
  draw(ready ? shown.m : null, dt, state === 'GAME_OVER' && !meeting); // no encontro da ponte, sem escurecer
  if (CONFIG.DEBUG) {
    fpsT += dt; fpsN++;
    if (fpsT >= 0.5) { ui.setFps(Math.round(fpsN / fpsT)); fpsT = 0; fpsN = 0; }
  }
  requestAnimationFrame(frame);
}

// ---------- Orientação e visibilidade ----------
const touchDevice = matchMedia('(pointer: coarse)').matches;
function isLandscape() { return touchDevice && innerWidth > innerHeight; }
function checkOrientation() {
  const land = isLandscape();
  ui.setRotate(land);
  if (land && state === 'PLAYING') { pause(); pausedByRotate = true; }
  if (!land && pausedByRotate) pausedByRotate = false; // continua pausado; ela toca em Continuar
}
addEventListener('resize', checkOrientation);
addEventListener('orientationchange', () => setTimeout(checkOrientation, 100));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { pause(); audio.suspend(); } else net.wake();
});

// ---------- Boot ----------
initRender(document.getElementById('game'));
initInput(toLogical, usePower);
// ?debug=1: gameDebug.give(1, 'smash') dá um poder pra P2 (usado pelo tools/test.py).
// gameDebug.coop() mostra o placar do Modo Conexão; gameDebug.ai(1, { miss: 1 }) muda a CPU de um lado.
if (CONFIG.DEBUG) {
  window.gameDebug = {
    give: (side, p) => { if (game) game.pw.stored[side] = p; },
    coop: () => (game && game.m.coop ? { state, phase: game.m.phase, streak: game.m.rally, score: game.m.coop.score, level: game.m.coop.level,
      mission: game.m.coop.mi, blocks: game.m.coop.blocks.length, time: game.m.coop.time,
      owners: game.m.coop.objs.filter((o) => o.p >= 0).length, goal: game.m.coop.goal, hearts: progress.hearts(), ...coopStats } : null),
    ai: (side, cfg) => { const ai = game && game.ais[side]; if (ai) ai.cfg = { ...ai.cfg, ...cfg }; },
    cards: () => cardPool.length,
    time: (s) => { if (game && game.m.coop) game.m.coop.time = s; },
    progress: progress.debugState,
    hearts: (n) => progress.addHearts(n),
    music: audio.debugMusic,
    chest: (quick) => { if (game && game.m.coop && !game.replica) { game.m.coop.chests = 0; spawnChest(game.m, game.m.coop, !!quick); } },
    // Online: vereditos aceitos, velhos, decididos aqui por falta de veredito (timeouts) e a maior espera (s).
    // Na convidada: rebatidas do host recebidas, correções do host (overrides), destravadas e ressincronizadas.
    state: () => ({ state, phase: game && game.m.phase, score: game && game.m.score, server: game && game.m.server,
      queue: game && game.queue && game.queue.length, ball: game && [Math.round(game.m.ball.x), Math.round(game.m.ball.y), game.m.ball.wait, game.m.ball.n] }),
    net: () => (game && game.replica ? { ...game.stats, n: game.m.ball.n, phase: game.m.phase } : { ...netStats, n: game && game.m.ball.n }),
  };
}
ui.initUI({
  boot: () => { audio.unlock(); toMenu(); ui.maybeInstallHint(); },
  start: startMatch,
  coop: startCoop,
  pause: () => pause(), resume: () => resume(), menu: () => toMenu(),
  closeCard: () => closeCard(),
  rematch,
  power: usePower,
  warm: () => net.warm(), // abriu o Online ou o Modo Conexão: já pede as credenciais do TURN
  turnState: net.turnState, turnKey: net.turnKey, setTurnKey: net.setTurnKey, // servidor rápido (chave do Worker)
  onlineHost: (kind = null, lvl = 1) => { hostCoop = kind ? { kind, lvl } : null; net.host(netHandlers('host')); },
  onlineJoin: (code) => net.join(code, netHandlers('join')),
  onlineCancel: () => net.leave(),
  update: pwa.applyUpdate,
  mute: audio.toggleMute,
  getVolume: audio.getVolume,
  setVolume: audio.setVolume,
  preview: (kind) => { if (kind === 'sfx') sfx.hit(); },
  soundPanel: (open) => audio.duck(!open && state === 'PAUSED'), // sem abafar a música enquanto ajusta
  click: sfx.click,
  look: () => refreshBackground(), // mesa nova escolhida nas recompensas (o fundo do menu já mostra)
  wipe: () => { progress.wipe(); location.reload(); }, // resetar progresso: recarrega como se fosse a primeira vez
});
ui.setMuteIcon(audio.isMuted());
progress.retro(Object.fromEntries(['sintonia', 'bridge', 'letters', 'rally'].map((k) => [k, ui.loadCoopStats(k).best])));
// Versão nova baixada: na abertura (ainda em "Toque para jogar") aplica direto; no menu, mostra o aviso.
pwa.initPWA(() => {
  if (state === 'BOOT') pwa.applyUpdate();
  else if (state === 'MENU') ui.showUpdate(true);
});
// Pixel art (Fase 3): sem os arquivos, fica tudo no desenho por código.
loadSprites().then((any) => { if (any) { refreshBackground(); ui.refreshPortraits(); } });
// iOS pode suspender o áudio ao sair do app: retoma no próximo toque.
addEventListener('pointerdown', audio.unlock);
checkOrientation();
if (BOT && !PARAMS.has('online')) { if (BOT_COOP) startCoop(BOT_COOP, BOT_LVL); else startMatch('cpu', BOT_LEVEL); }
last = performance.now();
requestAnimationFrame(frame);
