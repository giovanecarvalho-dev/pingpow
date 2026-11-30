// Modo Conexão (cooperativo): as duas contra o jogo. Ninguém marca ponto contra a outra:
// a bola que cai zera a sequência e sai de novo, com quem deixou cair sacando.
// Desafios: 'rally' = "Não deixa cair!".
import { CONFIG } from './config.js';
import { stepBall, stepPaddle, launchBall, placeServe } from './physics.js';

const { COOP, RULES, TABLE: T } = CONFIG;

export function createCoop(kind) {
  return { kind, tune: COOP[kind].ball, streak: 0, hearts: 0 };
}

// Lugar sorteado na mesa, longe das raquetes (pros corações que aparecem).
function spot() {
  return { x: Math.round(T.x + 24 + Math.random() * (T.w - 48)), y: Math.round(T.y + 50 + Math.random() * (T.h - 100)) };
}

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
    const from = m.events.length;
    const lost = stepBall(m.ball, m.paddles, dt, m.events);
    for (let i = from, n = m.events.length; i < n; i++) {
      const e = m.events[i];
      if (e.type !== 'hit') continue;
      e.rally = c.streak = ++m.rally;
      if (c.streak % cfg.heartEvery === 0) { c.hearts++; m.events.push({ type: 'heart', n: 1, ...spot() }); }
      if (c.streak % cfg.bonusEvery === 0) { c.hearts += cfg.bonusHearts; m.events.push({ type: 'bonus', n: cfg.bonusHearts }); }
    }
    if (lost >= 0) {
      m.events.push({ type: 'drop', side: lost, x: m.ball.x, y: m.ball.y, streak: m.rally });
      m.rally = c.streak = 0;
      m.server = lost; // quem deixou cair saca
      m.phase = 'point';
      m.timer = COOP.dropPause;
    }
  } else if (m.phase === 'point') {
    m.timer -= dt;
    if (m.timer <= 0) {
      m.phase = 'serve';
      m.timer = RULES.serveDelay;
      m.ball.curve = 0; m.ball.smash = false;
      m.events.push({ type: 'serve', side: m.server, mp: -1 });
    }
  }
}
