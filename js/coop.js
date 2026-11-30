// Modo Conexão (cooperativo): as duas contra o jogo. Ninguém marca ponto contra a outra:
// a bola que cai zera a sequência e sai de novo, com quem deixou cair sacando.
// Desafios: 'rally' = "Não deixa cair!" · 'letters' = "Cartas que atravessam a distância".
import { CONFIG } from './config.js';
import { stepBall, stepPaddle, launchBall, placeServe } from './physics.js';

const { COOP, RULES, TABLE: T } = CONFIG;
const NET_Y = T.y + T.h / 2;

// objs: objetos na mesa ({ k: tipo, x, y }) · score: placar do desafio (cartas abertas…)
export function createCoop(kind) {
  const c = { kind, tune: COOP[kind].ball, streak: 0, hearts: 0, score: 0, objs: [], last: 0 };
  if (kind === 'letters') spawnLetter(c);
  return c;
}

// Lugar sorteado na mesa, longe das raquetes e da rede.
function spot() {
  for (;;) {
    const x = Math.round(T.x + 24 + Math.random() * (T.w - 48)), y = Math.round(T.y + 50 + Math.random() * (T.h - 100));
    if (Math.abs(y - NET_Y) > 18) return { x, y };
  }
}

function spawnLetter(c) { c.objs = [{ k: 'letter', ...spot() }]; }

export function updateCoop(m, dt) {
  const c = m.coop, cfg = COOP[c.kind];
  for (const p of m.paddles) stepPaddle(p, dt);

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
      if (c.streak % cfg.heartEvery === 0) { c.hearts++; m.events.push({ type: 'heart', n: 1, ...spot() }); }
      if (c.streak % cfg.bonusEvery === 0) { c.hearts += cfg.bonusHearts; m.events.push({ type: 'bonus', n: cfg.bonusHearts }); }
    }
    // Cartas: depois de pelo menos uma rebatida, a bola que passa por cima do envelope abre a carta.
    if (c.kind === 'letters' && m.rally >= 1) {
      const o = c.objs.find((ob) => Math.hypot(b.x - ob.x, b.y - ob.y) < cfg.radius);
      if (o) {
        c.objs = c.objs.filter((ob) => ob !== o);
        c.score++;
        c.hearts += cfg.hearts;
        m.events.push({ type: 'letter', side: c.last, x: o.x, y: o.y });
        m.rally = c.streak = 0;
        m.server = b.vy > 0 ? 0 : 1; // saca quem ia receber
        m.phase = 'point';
        m.timer = cfg.afterCard; // conta depois que a carta fecha (o jogo fica parado nela)
        return;
      }
    }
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
      if (c.kind === 'letters' && !c.objs.length) spawnLetter(c);
      m.phase = 'serve';
      m.timer = RULES.serveDelay;
      m.ball.curve = 0; m.ball.smash = false;
      m.events.push({ type: 'serve', side: m.server, mp: -1 });
    }
  }
}
