// Bola, raquetes e colisões.
import { CONFIG } from './config.js';

const { BALL, PADDLE, TABLE, POWERS, RULES, FX } = CONFIG;
const DEG = Math.PI / 180;
export const LEFT = TABLE.x, RIGHT = TABLE.x + TABLE.w, CENTER_X = TABLE.x + TABLE.w / 2;
// lado 0 = P1 (embaixo), lado 1 = P2 (em cima)
export const PADDLE_Y = [TABLE.y + TABLE.h + PADDLE.gap, TABLE.y - PADDLE.gap];
export const OUT_Y = [PADDLE_Y[0] + PADDLE.outMargin, PADDLE_Y[1] - PADDLE.outMargin];
const PMIN = LEFT + 6, PMAX = RIGHT - 6;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// Velocidades da bola: o padrão do competitivo ou as de um desafio do Modo Conexão (ball.tune).
const TUNE = { start: BALL.startSpeed, up: BALL.speedUp, max: BALL.maxSpeed };
const tuneOf = (b) => b.tune || TUNE;

// remote: raquete da outra jogadora no online (ela decide a própria rebatida no celular dela; ver stepBall).
// verdict: o que ela decidiu e ainda não foi aplicado · maxWait: s esperando o veredito antes de decidir aqui.
export function createPaddle(side) {
  return { side, x: CENTER_X, y: PADDLE_Y[side], vx: 0, target: CENTER_X, speedMul: 1, frozen: 0, armed: null, swing: 0, touch: false,
           remote: false, verdict: null, maxWait: 0.5, closed: -1 };
}

export function stepPaddle(p, dt) {
  if (p.frozen > 0) p.frozen = Math.max(0, p.frozen - dt);
  if (p.swing > 0) p.swing = Math.max(0, p.swing - dt * 5); // animação da rebatida
  // touch: controlada pelo dedo (mais rápida, quase colada nele). Congelada, fica igual pra todas: freezeFactor × maxSpeed.
  const base = p.frozen > 0 ? PADDLE.maxSpeed * POWERS.freezeFactor : p.touch ? PADDLE.touchSpeed : PADDLE.maxSpeed;
  const max = base * p.speedMul * dt;
  const d = clamp(clamp(p.target, PMIN, PMAX) - p.x, -max, max);
  p.x += d;
  p.vx = d / dt;
}

export function createBall() {
  return { x: CENTER_X, y: 0, vx: 0, vy: 0, speed: BALL.startSpeed, curve: 0, smash: false,
           z: 0, y0: 0, ty: 0, arc: 0, bounced: true, // z = altura falsa (só visual)
           // Online: n = número do voo (sobe a cada saque e rebatida) · wait = lado cujo veredito a bola espera (-1 = nenhum)
           // hold = s parada (pausa de impacto) · debt = s de atraso em relação à outra tela (corre em dobro até zerar)
           n: 0, wait: -1, waitT: 0, hold: 0, debt: 0, passed: false, forced: -1 };
}

// Pausa de impacto de cada rebatida (s). As duas telas param o mesmo tanto.
export const holdOf = (power) => (power === 'smash' ? FX.smashStop : power === 'curve' ? FX.hitStop * 2 : FX.hitStop);

// Estado da bola que vai pela rede (veredito/evento) e volta pra bola. mirror: visto da outra ponta (girado 180°).
const W = CONFIG.WORLD.w, H = CONFIG.WORLD.h;
const q = (v) => Math.round(v * 100) / 100;
export function packBall(b) {
  return [q(b.x), q(b.y), q(b.vx), q(b.vy), q(b.speed), q(b.curve), b.smash ? 1 : 0, q(b.y0), q(b.ty), q(b.arc), b.bounced ? 1 : 0, q(b.z)];
}
export function mirrorBall(s) {
  return [W - s[0], H - s[1], -s[2], -s[3], s[4], -s[5], s[6], H - s[7], H - s[8], s[9], s[10], s[11]];
}
export function setBall(b, s) {
  [b.x, b.y, b.vx, b.vy, b.speed, b.curve] = s;
  b.smash = !!s[6]; b.y0 = s[7]; b.ty = s[8]; b.arc = s[9]; b.bounced = !!s[10]; b.z = s[11];
  b.wait = -1; b.waitT = 0; b.passed = false; b.forced = -1;
}

// Hora (ms, performance.now) do passo de física que está rodando. Os passos de um quadro rodam juntos no começo
// dele, mas cada um representa um instante: o veredito entra com a hora do passo, não a do relógio.
export const simClock = { t: 0 };

// Veredito da outra jogadora (rebateu, passou ou sacou): a bola vai pro estado que a outra tela calculou e
// fica devendo o tempo que a mensagem levou (menos a pausa de impacto de lá), que paga correndo em dobro.
// v: { k: 'hit'|'pass'|'serve', s: estado, n: voo, pw: poder usado, hs: pausa de impacto, at: hora local do veredito (ms), ev: evento }
export function takeVerdict(b, p, ev) {
  const v = p.verdict;
  p.verdict = null;
  setBall(b, v.s);
  b.n = v.n;
  const late = clamp(((simClock.t || performance.now()) - v.at) / 1000, 0, 0.5) - (v.hs || 0);
  // O estado novo vale a partir de v.at: o atraso é recalculado do zero (o da trajetória velha não conta mais).
  if (late >= 0) { b.debt = Math.min(0.6, late); b.hold = 0; } else { b.debt = 0; b.hold = -late; }
  if (v.k === 'hit') {
    p.armed = null; p.swing = 1;
    ev.push({ ...(v.ev || {}), type: 'hit', side: p.side, power: v.pw || null, x: b.x, y: p.y, speed: b.speed, v: 1 });
  }
  return v.k;
}

// Passos extras da bola pra pagar o atraso (0 = normal). Em dobro; bem atrasada, em triplo.
export function debtSteps(b, dt) {
  if (b.debt <= 0) return 0;
  const k = b.debt > 0.15 ? 2 : 1;
  b.debt = Math.max(0, b.debt - k * dt);
  return k;
}

// Começa um voo: a bola sobe em arco, quica uma vez no lado da recebedora e sobe até a raquete dela.
function startFlight(b, from) {
  b.y0 = b.y;
  b.ty = PADDLE_Y[1 - from];
  const k = clamp((b.speed - BALL.startSpeed) / (BALL.maxSpeed - BALL.startSpeed), 0, 1);
  b.arc = FX.arc[0] + (FX.arc[1] - FX.arc[0]) * k;
  b.bounced = false;
  b.passed = false; b.forced = -1;
}

// Recomeça o voo na direção em que a bola está indo (depois de bater num obstáculo do Modo Conexão).
export function restartFlight(b) { startFlight(b, b.vy < 0 ? 0 : 1); }

function updateHeight(b, ev) {
  const span = b.ty - b.y0, a = FX.bounceAt;
  const u = span ? (b.y - b.y0) / span : 1;
  if (u < a) { const s = u / a; b.z = 5 * (1 - s) + b.arc * 4 * s * (1 - s); return; }
  if (!b.bounced) { b.bounced = true; ev.push({ type: 'bounce', x: b.x, y: b.y }); }
  const s = (u - a) / (1 - a);
  b.z = s <= 1 ? 6 * (1 - (1 - s) * (1 - s)) : Math.max(0, 6 - (s - 1) * 30);
}

// Garante componente vertical mínima, pra bola não ficar presa entre as laterais.
function keepVertical(b) {
  const min = b.speed * BALL.minVyFrac;
  if (Math.abs(b.vy) < min) {
    b.vy = (Math.sign(b.vy) || 1) * min;
    b.vx = (Math.sign(b.vx) || 1) * Math.sqrt(Math.max(0, b.speed * b.speed - min * min));
  }
}

// Bola parada na frente de quem saca.
export function placeServe(b, p) {
  b.debt = b.hold = 0; b.wait = -1; // nada a alcançar enquanto a bola está na mão
  b.x = p.x;
  b.y = PADDLE_Y[p.side] + (p.side === 0 ? -1 : 1) * (PADDLE.h / 2 + BALL.radius + 6);
  b.vx = b.vy = 0;
}

// Saque: sai em direção à adversária de quem saca.
export function launchBall(b, server) {
  const ang = (Math.random() * 2 - 1) * RULES.serveMaxDeg * DEG;
  const dir = server === 0 ? -1 : 1;
  b.speed = tuneOf(b).start;
  b.vx = Math.sin(ang) * b.speed;
  b.vy = dir * Math.cos(ang) * b.speed;
  b.curve = 0; b.smash = false;
  b.n++;
  startFlight(b, server);
}

function hit(b, p) {
  const armed = p.armed;
  p.armed = null;
  const off = clamp((b.x - p.x) / (PADDLE.w / 2), -1, 1);
  const ang = off * PADDLE.maxBounceDeg * DEG;
  const t = tuneOf(b);
  let speed = Math.min(b.speed * t.up, t.max);
  let cap = t.max;
  b.smash = false; b.curve = 0;
  if (armed === 'smash') {
    cap = BALL.maxSpeed * POWERS.smashCapMult;
    speed = Math.min(b.speed * POWERS.smashMult, cap);
    b.smash = true;
  }
  const up = p.side === 0 ? -1 : 1;
  let vx = Math.sin(ang) * speed + PADDLE.spin * clamp(p.vx, -PADDLE.maxSpeed, PADDLE.maxSpeed); // efeito igual ao de antes da raquete rápida
  let vy = up * Math.cos(ang) * speed;
  const s = Math.hypot(vx, vy), ns = Math.min(s, cap);
  b.vx = vx * ns / s; b.vy = vy * ns / s; b.speed = ns;
  if (armed === 'curve') {
    const dir = Math.sign(p.vx) || (Math.random() < 0.5 ? -1 : 1);
    b.curve = dir * POWERS.curveAccel;
  }
  keepVertical(b);
  b.y = p.y + up * (PADDLE.h / 2 + BALL.radius + 0.5);
  p.swing = 1;
  b.n++;
  startFlight(b, p.side);
  return armed;
}

// Avança a bola um passo. Empurra eventos em `ev`. Retorna o lado que perdeu o ponto, ou -1.
// Online: a raquete `remote` (a da outra, em outro celular) não rebate aqui. Quando a bola chega na faixa dela,
// espera o veredito (rebateu ou passou), que ela decidiu na hora, com a raquete dela de verdade. Se não chegar
// em p.maxWait, decide aqui com a cópia da raquete dela (forced) e a outra tela se corrige.
export function stepBall(b, paddles, dt, ev) {
  const r = BALL.radius, band = PADDLE.h / 2 + r;
  if (b.wait >= 0) {
    const p = paddles[b.wait];
    if (p.verdict) takeVerdict(b, p, ev);
    else if ((b.waitT += dt) < p.maxWait) return -1;
    else { b.wait = -1; b.forced = p.side; p.closed = b.n; }
  }
  if (b.hold > 0) { b.hold = Math.max(0, b.hold - dt); return -1; }
  if (b.curve) {
    b.vx += b.curve * dt;
    const s = Math.hypot(b.vx, b.vy);
    b.vx *= b.speed / s; b.vy *= b.speed / s;
    keepVertical(b);
  }
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  if (b.x - r < LEFT) { b.x = LEFT + r; b.vx = Math.abs(b.vx); if (b.curve < 0) b.curve = -b.curve; ev.push({ type: 'wall', x: LEFT, y: b.y }); }
  else if (b.x + r > RIGHT) { b.x = RIGHT - r; b.vx = -Math.abs(b.vx); if (b.curve > 0) b.curve = -b.curve; ev.push({ type: 'wall', x: RIGHT, y: b.y }); }
  updateHeight(b, ev);

  for (const p of paddles) {
    const toward = p.side === 0 ? b.vy > 0 : b.vy < 0; // só conta indo na direção dela
    if (!toward) continue;
    const o = b.forced === p.side ? 1 : 0; // decidido aqui porque o veredito não chegou
    if (p.remote && !o) {
      if (Math.abs(b.y - p.y) <= band) { b.wait = p.side; b.waitT = 0; }
      continue;
    }
    if (Math.abs(b.x - p.x) <= PADDLE.w / 2 + r && Math.abs(b.y - p.y) <= band) {
      const power = hit(b, p);
      ev.push({ type: 'hit', side: p.side, power, x: b.x, y: p.y, speed: b.speed, st: packBall(b), n: b.n, lag: b.debt, o });
    } else if (!b.passed && (p.side === 0 ? b.y - p.y : p.y - b.y) > band) {
      b.passed = true; // passou da raquete sem rebater (online: a outra tela fica sabendo na hora)
      ev.push({ type: 'pass', side: p.side, st: packBall(b), n: b.n, lag: b.debt, o });
    }
  }
  if (b.y > OUT_Y[0]) return 0;
  if (b.y < OUT_Y[1]) return 1;
  return -1;
}
