// Regras, placar, saque e fluxo da partida.
import { CONFIG } from './config.js';
import { createBall, createPaddle, stepBall, stepPaddle, launchBall, placeServe, takeVerdict, debtSteps, packBall } from './physics.js';
import { createCoop, updateCoop } from './coop.js';

const { RULES } = CONFIG;

// mode: 'local' | 'cpu' | 'online'. keys: [personagem da P1, personagem da P2]
// coop: desafio do Modo Conexão ('rally' | 'letters' | 'sintonia') ou null (competitivo); lvl: nível do desafio;
// mi: missão em que o nível começa (Sintonia: as anteriores ficaram salvas numa tentativa que acabou no tempo).
export function createMatch(mode, keys, level = 'normal', coop = null, lvl = 1, mi = 0) {
  const first = Math.random() < 0.5 ? 0 : 1;
  const m = {
    mode, keys, level,
    score: [0, 0], firstServer: first, server: first,
    phase: 'serve', timer: RULES.serveDelay, // serve | rally | point | over
    lastScorer: -1, winner: -1,
    ball: createBall(),
    paddles: [createPaddle(0), createPaddle(1)],
    events: [], rally: 0,
  };
  if (coop) { m.coop = createCoop(coop, lvl, mi); m.ball.tune = m.coop.tune; }
  m.events.push({ type: 'serve', side: first, mp: -1, n: 0 });
  return m;
}

// Saque (competitivo e Conexão): a bola fica na frente de quem saca e sai depois do serveDelay.
// Online, se quem saca é a outra (raquete remote), ela solta a bola no celular dela e manda o veredito;
// aqui a bola espera por ele (ou sai daqui mesmo, se não chegar).
export function serveStep(m, dt) {
  const p = m.paddles[m.server], b = m.ball;
  placeServe(b, p);
  m.timer -= dt;
  if (m.timer > 0) return;
  let o = 0;
  if (p.remote) {
    if (p.verdict) {
      takeVerdict(b, p, m.events);
      m.phase = 'rally';
      m.events.push({ type: 'launch', side: m.server, v: 1 });
      return;
    }
    if (m.timer > -(p.maxWait + 0.6)) return; // esperando o saque dela
    o = 1;
  }
  launchBall(b, m.server);
  m.phase = 'rally';
  m.events.push({ type: 'launch', side: m.server, st: packBall(b), n: b.n, lag: b.debt, o });
}

// Passos da bola num passo de física: 1 e, se ela está atrasada em relação à outra tela (online), mais 1 ou 2.
export function rallySteps(m, dt, step) {
  for (let k = debtSteps(m.ball, dt); k >= 0 && m.phase === 'rally'; k--) step(m, dt);
}

export function isWin(a, b) {
  return a >= RULES.pointsToWin && (a - b >= RULES.winBy || a >= RULES.maxPoints);
}

// Lado que fecha a partida se marcar o próximo ponto (-1 = ninguém).
export function matchPointSide(m) {
  const [a, b] = m.score;
  return isWin(a + 1, b) ? 0 : isWin(b + 1, a) ? 1 : -1;
}

export function updateMatch(m, dt) {
  if (m.coop) { updateCoop(m, dt); return; }
  for (const p of m.paddles) stepPaddle(p, dt);

  if (m.phase === 'serve') serveStep(m, dt);
  else if (m.phase === 'rally') rallySteps(m, dt, rallyStep);
  else if (m.phase === 'point') {
    m.timer -= dt;
    if (m.timer <= 0) {
      const [a, b] = m.score;
      if (isWin(a, b) || isWin(b, a)) {
        m.winner = a > b ? 0 : 1;
        m.phase = 'over';
        m.events.push({ type: 'win', side: m.winner });
      } else {
        const total = a + b;
        m.server = (m.firstServer + Math.floor(total / RULES.serveEvery)) % 2;
        m.phase = 'serve';
        m.timer = RULES.serveDelay;
        m.ball.curve = 0; m.ball.smash = false;
        m.events.push({ type: 'serve', side: m.server, mp: matchPointSide(m), n: m.ball.n });
      }
    }
  }
}

// Um passo da bola em jogo: rebatidas contam na sequência; passou da linha de fundo, ponto.
function rallyStep(m, dt) {
  const from = m.events.length;
  const lost = stepBall(m.ball, m.paddles, dt, m.events);
  for (let i = from; i < m.events.length; i++) if (m.events[i].type === 'hit') m.events[i].rally = ++m.rally;
  if (lost < 0) return;
  const scorer = 1 - lost;
  m.score[scorer]++;
  m.lastScorer = scorer;
  const rally = m.rally;
  m.rally = 0;
  const final = isWin(m.score[scorer], m.score[lost]);
  m.phase = 'point';
  m.timer = final ? RULES.finalPause : RULES.pointPause;
  m.events.push({ type: 'point', side: scorer, x: m.ball.x, y: m.ball.y, final, rally });
}
