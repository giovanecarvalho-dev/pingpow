// Modo Conexão (cooperativo): as duas contra o jogo. Ninguém marca ponto contra a outra:
// a bola que cai zera a sequência e sai de novo, com quem deixou cair sacando.
// Desafios: 'rally' = "Não deixa cair!" · 'letters' = "Cartas que atravessam a distância" ·
// 'sintonia' = "Nossa Sintonia" (níveis: os objetos da mesa enchem a barra de sintonia).
import { CONFIG } from './config.js';
import { stepBall, stepPaddle, launchBall, placeServe } from './physics.js';

const { COOP, RULES, TABLE: T, DEBUG } = CONFIG;
const NET_Y = T.y + T.h / 2;

export const levelOf = (c) => (c.kind === 'sintonia' ? COOP.sintonia.levels[c.level - 1] : null);

// objs: objetos na mesa ({ k: tipo, x, y, n: rebatidas seguidas pra abrir; bx/t/a: movimento })
// score: placar do desafio (cartas abertas, pontos de sintonia) · goal: pontos pra completar o nível
export function createCoop(kind, level = 1) {
  const c = { kind, level, tune: COOP[kind].ball, streak: 0, hearts: 0, score: 0, goal: 0, objs: [], wait: [], last: 0, letters: 0 };
  if (kind === 'letters') c.objs.push(newObj(c, 'letter'));
  if (kind === 'sintonia') {
    const lv = levelOf(c);
    c.tune = lv.ball;
    c.goal = Math.round(lv.goal * (DEBUG ? 0.5 : 1)); // ?debug=1: metade, pros testes
    for (let i = 0; i < lv.objs; i++) c.objs.push(newObj(c));
  }
  return c;
}

// Lugar sorteado na mesa, longe das raquetes, da rede e dos outros objetos.
function spot(c) {
  let best = null, bestD = -1;
  for (let i = 0; i < 12; i++) {
    const x = Math.round(T.x + 24 + Math.random() * (T.w - 48)), y = Math.round(T.y + 50 + Math.random() * (T.h - 100));
    if (Math.abs(y - NET_Y) < 18) continue;
    const d = Math.min(99, ...c.objs.map((o) => Math.hypot(o.x - x, o.y - y)));
    if (d > bestD) { best = { x, y }; bestD = d; }
    if (d > 44) break;
  }
  return best || { x: T.x + T.w / 2, y: T.y + 70 };
}

// Sorteia o tipo pelo peso do nível (na mesa, no máximo uma carta e um aviãozinho).
function pickKind(c, lv) {
  const has = (k) => c.objs.some((o) => o.k === k);
  const opts = Object.entries(lv.kinds).filter(([k]) => !((k === 'letter' || k === 'plane') && has(k))
    && !(k === 'letter' && c.letters >= COOP.sintonia.maxLetters));
  let r = Math.random() * opts.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of opts) if ((r -= w) <= 0) return k;
  return 'heart';
}

function newObj(c, k) {
  const lv = levelOf(c);
  if (!k) k = pickKind(c, lv);
  const o = { k, ...spot(c), n: (lv && lv.lock && lv.lock[k]) || 0 };
  if (lv && lv.move) { // anda de um lado pro outro, sem sair da mesa
    o.bx = o.x; o.t = Math.random() * 6;
    o.a = Math.max(0, Math.min(lv.move, o.x - T.x - 14, T.x + T.w - 14 - o.x));
  }
  return o;
}

function updateObjs(c, dt) {
  for (const o of c.objs) if (o.a) { o.t += dt; o.x = o.bx + Math.sin(o.t * 1.4) * o.a; }
  for (let i = c.wait.length - 1; i >= 0; i--) {
    if ((c.wait[i] -= dt) > 0) continue;
    c.wait.splice(i, 1);
    c.objs.push(newObj(c));
  }
}

// Nível completo: a barra encheu.
function levelDone(m, c) {
  if (c.kind !== 'sintonia' || c.score < c.goal) return false;
  c.score = c.goal;
  c.objs = []; c.wait = [];
  m.phase = 'over';
  m.events.push({ type: 'levelup', level: c.level });
  return true;
}

// A bola passou por cima de um objeto aberto: pega. Retorna true se a jogada parou (carta ou nível completo).
function touchObj(m, c) {
  const b = m.ball, lv = levelOf(c), r = lv ? lv.radius : COOP.letters.radius;
  const o = c.objs.find((ob) => m.rally >= ob.n && Math.hypot(b.x - ob.x, b.y - ob.y) < r);
  if (!o) return false;
  c.objs = c.objs.filter((ob) => ob !== o);
  if (lv) c.wait.push(COOP.sintonia.respawn);
  if (o.k === 'letter') { // carta: para o jogo e mostra a mensagem; depois sai de novo
    c.letters++;
    if (c.kind === 'letters') { c.score++; c.hearts += COOP.letters.hearts; }
    m.events.push({ type: 'letter', side: c.last, x: o.x, y: o.y });
    m.rally = c.streak = 0;
    m.server = b.vy > 0 ? 0 : 1; // saca quem ia receber
    m.phase = 'point';
    m.timer = COOP.letters.afterCard; // conta depois que a carta fecha (o jogo fica parado nela)
    return true;
  }
  const pts = COOP.sintonia.points[o.k] || 0;
  c.score += pts;
  m.events.push({ type: 'collect', k: o.k, side: c.last, x: o.x, y: o.y, pts });
  return levelDone(m, c);
}

export function updateCoop(m, dt) {
  const c = m.coop, cfg = COOP[c.kind];
  for (const p of m.paddles) stepPaddle(p, dt);
  if (c.kind === 'sintonia' && m.phase !== 'over') updateObjs(c, dt);

  if (m.phase === 'serve') {
    placeServe(m.ball, m.paddles[m.server]);
    m.timer -= dt;
    if (m.timer <= 0) {
      launchBall(m.ball, m.server);
      m.phase = 'rally';
      m.events.push({ type: 'launch', side: m.server });
    }
  } else if (m.phase === 'rally') {
    const from = m.events.length, b = m.ball;
    const lost = stepBall(b, m.paddles, dt, m.events);
    for (let i = from, n = m.events.length; i < n; i++) {
      const e = m.events[i];
      if (e.type !== 'hit') continue;
      e.rally = c.streak = ++m.rally;
      c.last = e.side;
      if (c.kind !== 'rally') continue;
      if (c.streak % cfg.heartEvery === 0) { c.hearts++; m.events.push({ type: 'heart', n: 1, ...spot(c) }); }
      if (c.streak % cfg.bonusEvery === 0) { c.hearts += cfg.bonusHearts; m.events.push({ type: 'bonus', n: cfg.bonusHearts }); }
    }
    // Objetos (cartas e sintonia): só contam depois de pelo menos uma rebatida.
    if (m.rally >= 1 && c.objs.length && touchObj(m, c)) return;
    if (lost >= 0) {
      m.events.push({ type: 'drop', side: lost, x: b.x, y: b.y, streak: m.rally });
      m.rally = c.streak = 0;
      m.server = lost; // quem deixou cair saca
      m.phase = 'point';
      m.timer = COOP.dropPause;
    }
  } else if (m.phase === 'point') {
    m.timer -= dt;
    if (m.timer <= 0) {
      if (c.kind === 'letters' && !c.objs.length) c.objs.push(newObj(c, 'letter'));
      m.phase = 'serve';
      m.timer = RULES.serveDelay;
      m.ball.curve = 0; m.ball.smash = false;
      m.events.push({ type: 'serve', side: m.server, mp: -1 });
    }
  }
}
