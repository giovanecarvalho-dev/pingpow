// Modo Conexão (cooperativo): as duas contra o jogo. Ninguém marca ponto contra a outra:
// a bola que cai zera a sequência e sai de novo, com quem deixou cair sacando.
// Desafios: 'rally' = "Não deixa cair!" · 'letters' = "Cartas que atravessam a distância" ·
// 'sintonia' = "Nossa Sintonia" (níveis: os objetos da mesa enchem a barra ou cumprem as missões) ·
// 'bridge' = "Distância não separa" (cada rebatida constrói a ponte entre as duas cidades, contra o tempo).
import { CONFIG } from './config.js';
import { stepBall, stepPaddle, restartFlight, clamp } from './physics.js';
import { serveStep, rallySteps } from './match.js';

const { COOP, RULES, TABLE: T, BALL, DEBUG, CHEST } = CONFIG;
const rand = ([a, b]) => a + Math.random() * (b - a);
const NET_Y = T.y + T.h / 2;
export const BLOCK = { w: 22, h: 16 }; // obstáculo (caixinha de presente)

export const levelOf = (c) => (c.kind === 'sintonia' ? COOP.sintonia.levels[c.level - 1] : null);
// Distância pra pegar cada tipo de objeto (o nível pode ter uma só ou uma por tipo).
export const radiusOf = (lv, k) => (k === 'chest' ? CHEST.radius : !lv ? COOP.letters.radius : typeof lv.radius === 'number' ? lv.radius : lv.radius[k] || 12);

// objs: objetos na mesa ({ k: tipo, x, y, n: rebatidas seguidas pra abrir, p: de quem é (assistência); bx/t/a: movimento;
//   extra: posto pela missão, não volta quando pegam) · score: placar (cartas abertas, pontos) · goal: pontos pra completar
// missions/mi/mp: missões, a atual e o progresso (mp.w: quem pegou a última alternada)
// time: segundos que faltam (0 = sem tempo; nos níveis com missões, os da missão atual) · blocks: obstáculos ({ x, y, w, h })
// mi: missão em que começa (as anteriores já foram cumpridas numa tentativa que acabou no tempo).
export function createCoop(kind, level = 1, mi = 0) {
  const c = { kind, level, tune: COOP[kind].ball, streak: 0, hearts: 0, score: 0, goal: 0, objs: [], wait: [], last: 0,
    letters: 0, missions: null, mi: 0, mp: blankMp(), time: 0, blocks: [], owner: Math.random() < 0.5 ? 0 : 1, won: false,
    chestIn: CHEST.kinds.includes(kind) ? rand(CHEST.first) : 0, chests: 0 }; // baú surpresa: s de bola em jogo até o próximo
  const half = DEBUG ? 0.5 : 1; // ?debug=1: metade, pros testes
  if (kind === 'rally') { const mt = COOP.rally.metas[level - 1]; c.goal = mt ? Math.ceil(mt.n * half) : 0; } // sem meta: modo livre
  if (kind === 'letters') { c.objs.push(newObj(c, 'letter')); c.goal = Math.ceil(COOP.letters.perRound * half); }
  if (kind === 'bridge') { c.goal = Math.round(COOP.bridge.goal * half); c.time = COOP.bridge.time; }
  if (kind === 'sintonia') {
    const lv = levelOf(c);
    c.tune = lv.ball;
    c.time = lv.time || 0;
    if (lv.missions) {
      c.missions = lv.missions.map((ms) => ({ ...ms, n: Math.max(1, Math.ceil(ms.n * half)) }));
      c.mi = Math.max(0, Math.min(Math.floor(+mi) || 0, c.missions.length - 1));
    } else c.goal = Math.round(lv.goal * half);
    for (let i = 0; i < (lv.obstacles || 0); i++) c.blocks.push({ ...spot(c, 40), ...BLOCK });
    for (let i = 0; i < lv.objs; i++) c.objs.push(newObj(c));
    ensureNeeded(c);
  }
  return c;
}
const blankMp = () => ({ k: 0, a: 0, b: 0, w: -1 });
const WANT = { hearts: 'heart', stars: 'star' }; // missões que pedem um tipo de objeto
const missionOf = (c) => (c.missions ? c.missions[c.mi] || null : null);
// Estrelas que ainda faltam pra cada uma (lado 0 e 1), descontando as delas que já estão na mesa.
function starsMissing(c, ms) {
  const on = (s) => c.objs.filter((o) => o.k === 'star' && o.p === s).length;
  return [ms.n - c.mp.a - on(0), ms.n - c.mp.b - on(1)];
}

// Lugar sorteado na mesa, longe das raquetes, da rede, dos objetos e dos obstáculos.
function spot(c, margin = 50) {
  let best = null, bestD = -1;
  for (let i = 0; i < 14; i++) {
    const x = Math.round(T.x + 24 + Math.random() * (T.w - 48)), y = Math.round(T.y + margin + Math.random() * (T.h - 2 * margin));
    if (Math.abs(y - NET_Y) < 20) continue;
    const d = Math.min(99, ...c.objs.map((o) => Math.hypot(o.x - x, o.y - y)), ...c.blocks.map((k) => Math.hypot(k.x - x, k.y - y) - 8));
    if (d > bestD) { best = { x, y }; bestD = d; }
    if (d > 44) break;
  }
  return best || { x: T.x + T.w / 2, y: T.y + 70 };
}

// Sorteia o tipo pelo peso do nível (na mesa, no máximo uma carta e um aviãozinho). O tipo que a missão atual pede
// (corações, estrelas) sai missionBias vezes mais.
function pickKind(c, lv) {
  const has = (k) => c.objs.some((o) => o.k === k);
  const ms = missionOf(c), want = ms && WANT[ms.t];
  const opts = Object.entries(lv.kinds).filter(([k]) => !((k === 'letter' || k === 'plane') && has(k))
    && !(k === 'letter' && c.letters >= COOP.sintonia.maxLetters)).map(([k, w]) => [k, k === want ? w * COOP.sintonia.missionBias : w]);
  let r = Math.random() * opts.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of opts) if ((r -= w) <= 0) return k;
  return 'heart';
}

// Dona do objeto novo (assistência): os donos se alternam. Na missão das estrelas, a estrela vai pra quem ainda
// precisa de mais (uma que já fez as dela não recebe estrela que não serve pra nada).
function ownerOf(c, k) {
  const ms = missionOf(c);
  if (k === 'star' && ms && ms.t === 'stars') {
    const [a, b] = starsMissing(c, ms);
    if (a !== b && (a > 0 || b > 0)) return a > b ? 0 : 1;
  }
  const s = c.owner;
  c.owner = 1 - c.owner;
  return s;
}

function newObj(c, k, owner = -1) {
  const lv = levelOf(c);
  if (!k) k = pickKind(c, lv);
  const o = { k, ...spot(c), n: (lv && lv.lock && lv.lock[k]) || 0, p: -1 };
  if (lv && lv.assist) o.p = owner >= 0 ? owner : ownerOf(c, k); // uma prepara, a outra acerta
  if (lv && lv.move) { // anda de um lado pro outro, sem sair da mesa
    o.bx = o.x; o.t = Math.random() * 6;
    o.a = Math.max(0, Math.min(lv.move, o.x - T.x - 14, T.x + T.w - 14 - o.x));
  }
  return o;
}

// Missão que pede um tipo (corações, estrelas): se não tem nenhum na mesa (na das estrelas com assistência, nenhuma
// de quem ainda precisa), põe um a mais na hora. Ele não volta quando pegam (a mesa não fica cheia).
function ensureNeeded(c) {
  const ms = missionOf(c), k = ms && WANT[ms.t], lv = levelOf(c);
  if (!k || !lv) return;
  const sides = ms.t === 'stars' && lv.assist ? [0, 1].filter((s) => starsMissing(c, ms)[s] > 0) : [-1];
  for (const s of sides) {
    if (c.objs.some((o) => o.k === k && (s < 0 || o.p === s))) continue;
    const o = newObj(c, k, s);
    o.extra = 1;
    c.objs.push(o);
  }
}

function updateObjs(c, dt) {
  for (const o of c.objs) if (o.a) { o.t += dt; o.x = o.bx + Math.sin(o.t * 1.4) * o.a; }
  for (let i = c.wait.length - 1; i >= 0; i--) {
    if ((c.wait[i] -= dt) > 0) continue;
    c.wait.splice(i, 1);
    c.objs.push(newObj(c));
  }
}

// Baú com missão surpresa: "seguidas" (abre com N rebatidas seguidas, contando a sequência atual) ou "rápida"
// (já aberto, mas some em quickSecs). Um por vez, no máximo CHEST.max por partida.
export function spawnChest(m, c, quick = Math.random() < CHEST.quick) {
  if (c.objs.some((o) => o.k === 'chest') || c.chests >= CHEST.max || m.phase === 'over') return;
  c.chests++;
  const n = quick ? 0 : Math.max(Math.round(rand(CHEST.streak)), m.rally + 3);
  const o = { k: 'chest', ...spot(c), n, p: -1, life: quick ? CHEST.quickSecs : 0 };
  c.objs.push(o);
  m.events.push({ type: 'chestSpawn', x: o.x, y: o.y, n, quick: o.life });
}

function updateChest(m, c, dt) {
  if (m.phase !== 'rally') return;
  if (c.chestIn > 0 && (c.chestIn -= dt) <= 0) spawnChest(m, c);
  const o = c.objs.find((ob) => ob.k === 'chest' && ob.life > 0);
  if (o && (o.life -= dt) <= 0) { // missão rápida: não deu tempo
    c.objs = c.objs.filter((ob) => ob !== o);
    c.chestIn = rand(CHEST.every);
    m.events.push({ type: 'chestGone', x: o.x, y: o.y });
  }
}

// Bola nos obstáculos: rebate como numa parede. (Online, a convidada também roda, na bola dela.)
export function hitBlocks(m, c) {
  const b = m.ball, r = BALL.radius;
  for (const k of c.blocks) {
    const nx = clamp(b.x, k.x - k.w / 2, k.x + k.w / 2), ny = clamp(b.y, k.y - k.h / 2, k.y + k.h / 2);
    if ((b.x - nx) ** 2 + (b.y - ny) ** 2 >= r * r) continue;
    const px = k.w / 2 + r - Math.abs(b.x - k.x), py = k.h / 2 + r - Math.abs(b.y - k.y);
    if (px < py) { b.x += (Math.sign(b.x - k.x) || 1) * px; b.vx = -b.vx; b.curve = -b.curve; }
    else { b.y += (Math.sign(b.y - k.y) || 1) * py; b.vy = -b.vy; restartFlight(b); }
    m.events.push({ type: 'wall', x: b.x, y: b.y });
  }
}

// Progresso (0 a 1) do nível: barra de pontos ou missões (as feitas + o pedaço da atual).
export function progressOf(c) {
  if (c.kind === 'rally') return c.goal ? Math.min(1, c.streak / c.goal) : 0; // meta: a sequência atual
  if (!c.missions) return c.goal ? Math.min(1, c.score / c.goal) : 0;
  const ms = c.missions[c.mi], p = c.mp;
  if (!ms) return 1;
  const part = ms.t === 'stars' ? (Math.min(p.a, ms.n) + Math.min(p.b, ms.n)) / (2 * ms.n)
    : ms.t === 'streak' ? 0.8 * Math.min(1, c.streak / ms.n) : Math.min(1, p.k / ms.n); // seguidas: falta ainda o objeto
  return (c.mi + part) / c.missions.length;
}

function levelDone(m, c) {
  const done = c.missions ? c.mi >= c.missions.length : c.goal && c.score >= c.goal;
  if (c.kind !== 'sintonia' || !done) return false;
  if (c.goal) c.score = c.goal;
  c.objs = []; c.wait = [];
  c.won = true;
  m.phase = 'over';
  m.events.push({ type: 'levelup', level: c.level });
  return true;
}

// Missões da "Uma só missão": corações sem deixar cair, estrelas de cada uma, objetos alternados, objeto depois de N seguidas.
// Cumpriu: a próxima começa com o tempo cheio (e o tipo de objeto que ela pede, se faltar na mesa).
function missionStep(m, c, o) {
  const ms = missionOf(c);
  if (!ms) return;
  const p = c.mp, who = c.last;
  if (ms.t === 'hearts' && o.k === 'heart') p.k++;
  else if (ms.t === 'stars' && o.k === 'star') { if (who === 0) p.a++; else p.b++; }
  else if (ms.t === 'alternate') {
    // Só conta quando é a vez da outra: a mesma pegar de novo não conta, mas também não zera (antes zerava, e com
    // CPUs "humanas" a missão fechava 1 vez em 3 no tempo; a cliente via o contador "zerar" sem entender por quê).
    if (p.w === who) return;
    p.k++; p.w = who;
  }
  else if (ms.t === 'streak' && m.rally >= ms.n) p.k = 1;
  const done = ms.t === 'stars' ? p.a >= ms.n && p.b >= ms.n : ms.t === 'streak' ? p.k >= 1 : p.k >= ms.n;
  if (!done) return;
  c.mi++;
  c.mp = blankMp();
  const lv = levelOf(c);
  if (lv && lv.time && c.mi < c.missions.length) c.time = lv.time;
  ensureNeeded(c);
  m.events.push({ type: 'mission', i: c.mi });
}

// A bola passou por cima de um objeto aberto (e, na assistência, de quem deve pegar): pega.
// Retorna true se a jogada parou (carta ou nível completo).
function touchObj(m, c) {
  const b = m.ball, lv = levelOf(c);
  const o = c.objs.find((ob) => m.rally >= ob.n && (ob.p < 0 || ob.p === c.last) && Math.hypot(b.x - ob.x, b.y - ob.y) < radiusOf(lv, ob.k));
  if (!o) return false;
  c.objs = c.objs.filter((ob) => ob !== o);
  if (o.k === 'chest') { // baú: para pra mostrar o que tinha dentro; a sequência continua depois do saque
    c.chestIn = rand(CHEST.every);
    m.events.push({ type: 'chest', side: c.last, x: o.x, y: o.y });
    m.server = b.vy > 0 ? 0 : 1; // saca quem ia receber
    m.phase = 'point';
    m.timer = COOP.letters.afterCard; // conta depois que fecham o baú
    return true;
  }
  if (lv && !o.extra) c.wait.push(COOP.sintonia.respawn);
  if (o.k === 'letter') { // carta: para o jogo e mostra a mensagem; depois sai de novo
    c.letters++;
    if (c.kind === 'letters') { c.score++; c.hearts += COOP.letters.hearts; }
    const last = c.kind === 'letters' && c.score >= c.goal; // última carta da rodada: depois dela, o correio está entregue
    m.events.push({ type: 'letter', side: c.last, x: o.x, y: o.y, last });
    m.rally = c.streak = 0;
    if (last) { c.won = true; c.objs = []; m.phase = 'over'; return true; }
    m.server = b.vy > 0 ? 0 : 1; // saca quem ia receber
    m.phase = 'point';
    m.timer = COOP.letters.afterCard; // conta depois que a carta fecha (o jogo fica parado nela)
    return true;
  }
  const pts = ((lv && lv.points) || COOP.sintonia.points)[o.k] || 0;
  c.score += pts;
  m.events.push({ type: 'collect', k: o.k, side: c.last, x: o.x, y: o.y, pts });
  missionStep(m, c, o);
  if (levelDone(m, c)) return true;
  ensureNeeded(c); // estrelas: a que ainda precisa ganha uma, se não tiver nenhuma dela na mesa
  return false;
}

export function updateCoop(m, dt) {
  const c = m.coop;
  for (const p of m.paddles) stepPaddle(p, dt);
  if (m.phase === 'over') return;
  if (c.kind === 'sintonia') updateObjs(c, dt);
  if (c.chestIn > 0 || c.objs.some((o) => o.k === 'chest')) updateChest(m, c, dt);
  if (c.time > 0) { // nível com tempo: acabou, tenta de novo
    c.time = Math.max(0, c.time - dt);
    if (c.time === 0) {
      c.objs = []; c.wait = [];
      m.phase = 'over';
      m.events.push({ type: 'timeup', level: c.level, mi: c.mi });
      return;
    }
  }

  if (m.phase === 'serve') serveStep(m, dt);
  else if (m.phase === 'rally') rallySteps(m, dt, coopStep);
  else if (m.phase === 'point') {
    m.timer -= dt;
    if (m.timer <= 0) {
      if (c.kind === 'letters' && !c.objs.length) c.objs.push(newObj(c, 'letter'));
      m.phase = 'serve';
      m.timer = RULES.serveDelay;
      m.ball.curve = 0; m.ball.smash = false;
      m.events.push({ type: 'serve', side: m.server, mp: -1, n: m.ball.n });
    }
  }
}

// Um passo da bola em jogo no Modo Conexão: obstáculos, rebatidas (sequência, ponte, corações, meta), objetos e queda.
function coopStep(m, dt) {
  const c = m.coop, cfg = COOP[c.kind];
  const from = m.events.length, b = m.ball;
  const lost = stepBall(b, m.paddles, dt, m.events);
  if (c.blocks.length) hitBlocks(m, c);
  for (let i = from, n = m.events.length; i < n; i++) {
    const e = m.events[i];
    if (e.type !== 'hit') continue;
    e.rally = c.streak = ++m.rally;
    c.last = e.side;
    if (c.kind === 'bridge') { // a ponte cresce a cada rebatida, mais rápido com sequência maior
      const before = Math.floor(progressOf(c) * cfg.planks);
      c.score = Math.min(c.goal, c.score + cfg.perHit * Math.min(cfg.maxMult, 1 + c.streak * cfg.streakBonus));
      if (Math.floor(progressOf(c) * cfg.planks) > before) m.events.push({ type: 'plank', x: T.x + T.w / 2, y: NET_Y });
      if (c.score >= c.goal) { c.won = true; m.phase = 'over'; m.events.push({ type: 'built' }); return; }
      continue;
    }
    if (c.kind !== 'rally') continue;
    if (c.streak % cfg.heartEvery === 0) { c.hearts++; m.events.push({ type: 'heart', n: 1, ...spot(c) }); }
    if (c.streak % cfg.bonusEvery === 0) { c.hearts += cfg.bonusHearts; m.events.push({ type: 'bonus', n: cfg.bonusHearts }); }
    if (c.goal && c.streak >= c.goal) { c.won = true; m.phase = 'over'; m.events.push({ type: 'goal', level: c.level, n: c.streak }); return; }
  }
  // Objetos (cartas e sintonia): só contam depois de pelo menos uma rebatida.
  if (m.rally >= 1 && c.objs.length && touchObj(m, c)) return;
  if (lost >= 0) {
    m.events.push({ type: 'drop', side: lost, x: b.x, y: b.y, streak: m.rally });
    m.rally = c.streak = 0;
    // Só a dos corações é "sem deixar cair". As alternadas continuam (o texto da missão não pede sequência).
    if ((missionOf(c) || {}).t === 'hearts') c.mp = { ...blankMp(), a: c.mp.a, b: c.mp.b };
    m.server = lost; // quem deixou cair saca
    m.phase = 'point';
    m.timer = COOP.dropPause;
  }
}
