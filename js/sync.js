// Online: o que o host manda (snapshots e eventos) e a réplica que a convidada desenha.
// A convidada vê tudo girado 180° (x → W−x, y → H−y) e com os lados trocados, pra se ver embaixo:
// o lado 0 da réplica é ela (lado 1 no host).
// "Cada uma decide a própria rebatida" (sem atraso nas duas telas): a bola roda nos dois celulares com a mesma
// física. Quem rebate (ou deixa passar) decide no próprio celular, na hora, com a raquete de verdade, e manda o
// veredito com o estado da bola. A outra tela segura a bola na raquete de lá até o veredito chegar e depois
// adianta o tempo que a mensagem levou (relógio sincronizado, net.js), correndo em dobro por um instante.
// O resto (placar, poderes, objetos, cartas e regras) continua com o host, que manda snapshots e eventos.
import { CONFIG } from './config.js';
import { createBall, createPaddle, clamp, stepBall, stepPaddle, placeServe, launchBall, packBall, mirrorBall, setBall,
  holdOf, debtSteps, simClock, CENTER_X } from './physics.js';
import { createCoop, BLOCK, hitBlocks } from './coop.js';

const { WORLD: { w: W, h: H }, RULES, PHYS } = CONFIG;
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const flip = (s) => (s >= 0 ? 1 - s : s);
const FOLLOW = 2000; // px/s: a cópia da raquete do host segue a posição que chega nos snapshots

// ---------- Host ----------
// id: partida (snapshot velho de outra partida não entra na revanche).
export function snapshot(g, ts) {
  const m = g.m, b = m.ball;
  return {
    t: 's', id: g.id, ts: Math.round(ts), ph: m.phase, tm: r2(m.timer), sv: m.server, sc: m.score,
    ls: m.lastScorer, wn: m.winner, ra: m.rally,
    b: [...packBall(b), b.n, b.wait >= 0 || b.debt > 0 || b.hold > 0 ? 1 : 0],
    p: m.paddles.map((p) => [r1(p.x), r2(p.frozen), p.armed || 0]),
    bar: g.pw.bar, st: g.pw.stored,
    ...(m.coop ? coopSnap(m.coop) : {}),
  };
}

// Modo Conexão: placar, objetos (com cadeado, dona e, no baú da missão rápida, o tempo), missão, tempo e obstáculos.
function coopSnap(c) {
  const o = { cs: c.score, ob: c.objs.map((ob) => (ob.life ? [ob.k, r1(ob.x), r1(ob.y), ob.n, ob.p, r1(ob.life)] : [ob.k, r1(ob.x), r1(ob.y), ob.n, ob.p])) };
  if (c.missions || c.time) o.co = [c.mi, c.mp.k, c.mp.a, c.mp.b, r1(c.time)];
  if (c.blocks.length) o.bl = c.blocks.map((k) => [k.x, k.y]);
  return o;
}

// Evento da partida pra mandar, com a hora do passo (menos o atraso da bola, se ela estava alcançando a outra tela).
// Paredes e quiques não vão: a convidada calcula na bola dela.
export function packEvent(e, ts) {
  if (e.type === 'wall' || e.type === 'bounce') return null;
  const o = { ...e, ts: Math.round(ts - (e.lag || 0) * 1000) };
  delete o.lag;
  return o;
}

// ---------- Convidada ----------
// keys: personagens [host, convidada], como o host mandou. coop: desafio do Modo Conexão ou null (lvl: nível).
// sv: quem saca primeiro (lado do host) · id: partida · mi: missão em que o nível começa (a do host).
export function createReplica(keys, coop = null, lvl = 1, sv = 0, id = 0, mi = 0) {
  const m = {
    mode: 'online', keys: [keys[1], keys[0]], level: 'normal',
    score: [0, 0], firstServer: flip(sv), server: flip(sv), phase: 'serve', timer: RULES.serveDelay,
    lastScorer: -1, winner: -1, ball: createBall(), paddles: [createPaddle(0), createPaddle(1)], events: [], rally: 0,
  };
  if (coop) { m.coop = createCoop(coop, lvl, mi); m.ball.tune = m.coop.tune; }
  const host = m.paddles[1];
  host.remote = true; host.maxWait = Infinity; // a rebatida do host é decidida lá: aqui a bola espera o veredito
  return {
    m, pw: { bar: [0, 0], stored: [null, null] }, ais: [null, null], remote: [false, true], replica: true, id,
    snap: null, used: null, off: null, queue: [], acc: 0, evTs: -Infinity, pending: 0, now: null,
    serveLeft: RULES.serveDelay, hostX: CENTER_X, mism: 0,
    stats: { verdicts: 0, overrides: 0, unstuck: 0, resync: 0, waitMax: 0, dev: 0, devAvg: 0, devN: 0 },
    hist: [], // ?debug=1: posições da bola daqui, pra medir a distância da bola do host no mesmo instante
  };
}

// clock: { toLocal(ts) } do net.js (hora do host → hora daqui).
export function pushSnap(R, s, clock) {
  if (s.id !== R.id || (R.snap && s.ts <= R.snap.ts)) return; // de outra partida ou atrasado (o canal rápido não tem ordem)
  s.at = clock.toLocal(s.ts);
  R.snap = s;
  if (R.off == null) R.off = 0; // já dá pra desenhar
}

export function pushEvents(R, list) {
  for (const e of list) R.queue.push(e);
}

function mirrorEvent(e) {
  const o = { ...e };
  if (o.side != null) o.side = flip(o.side);
  if (o.mp != null) o.mp = flip(o.mp);
  if (o.x != null) o.x = W - o.x;
  if (o.y != null) o.y = H - o.y;
  if (o.st) o.st = mirrorBall(o.st);
  return o;
}

// Eventos do host que chegaram: aplica na bola e na fase daqui e devolve os que têm efeito, som ou aviso.
export function takeEvents(R, clock) {
  const out = [];
  for (const raw of R.queue.splice(0)) {
    const e = mirrorEvent(raw);
    if (raw.ts > R.evTs) R.evTs = raw.ts;
    if (hostEvent(R, e, clock.toLocal(raw.ts))) out.push(e);
  }
  return out;
}

// A bola vai pro estado que o host mandou, adiantada pelo tempo que a mensagem levou. Entra no começo dos
// passos do próximo quadro, com a hora daquele instante (stepReplica).
function applyNow(R, e, at) {
  R.now = { e, at };
  R.m.paddles[1].verdict = null;
  if (e.type === 'hit') R.m.paddles[e.side].swing = 1;
}

function applyPending(R, t) {
  const { e, at } = R.now, b = R.m.ball;
  R.now = null;
  setBall(b, e.st);
  b.n = e.n;
  const late = clamp((t - at) / 1000, 0, 0.5) - (e.type === 'hit' ? holdOf(e.power) : 0);
  b.debt = late > 0 ? Math.min(0.6, late) : 0;
  b.hold = late < 0 ? -late : 0;
}

// Retorna true se o evento tem efeito/som pra mostrar agora.
function hostEvent(R, e, at) {
  const m = R.m, b = m.ball, host = m.paddles[1];
  switch (e.type) {
    case 'serve':
      R.now = null;
      m.phase = 'serve'; m.server = e.side;
      if (e.n != null) b.n = e.n;
      b.curve = 0; b.smash = false; b.wait = -1; b.hold = b.debt = 0; host.verdict = null;
      R.serveLeft = RULES.serveDelay - clamp((performance.now() - at) / 1000, 0, 0.5);
      m.timer = R.serveLeft;
      return true;
    case 'launch':
      if (e.v) return false; // eco do saque dela: aqui a bola já saiu
      applyNow(R, e, at); // saque do host (ou o host sacou por ela: o veredito dela não chegou)
      m.phase = 'rally';
      if (e.o) R.stats.overrides++;
      return true;
    case 'hit':
      if (e.v) { e.echo = 1; return true; } // eco da rebatida dela: só o que o host sabe (poder, sequência)
      if (e.o || e.side === 0) { applyNow(R, e, at); R.stats.overrides++; return true; } // o host decidiu por ela
      if (e.n <= b.n) return false;
      // Rebatida do host: os efeitos saem quando a bola daqui chega na raquete dele (takeVerdict).
      host.verdict = { k: 'hit', s: e.st, n: e.n, pw: e.power, hs: holdOf(e.power), at, ev: e };
      if (!(b.vy < 0) || m.phase !== 'rally') { m.phase = 'rally'; b.wait = 1; } // a bola daqui não ia pra lá
      R.stats.verdicts++;
      return false;
    case 'pass':
      if (e.o || e.side === 0) { applyNow(R, e, at); R.stats.overrides++; return false; }
      if (e.n !== b.n || m.phase !== 'rally') return false;
      host.verdict = { k: 'pass', s: e.st, n: e.n, hs: 0, at };
      if (!(b.vy < 0)) b.wait = 1;
      R.stats.verdicts++;
      return false;
    case 'point': m.phase = 'point'; m.lastScorer = e.side; m.score[e.side]++; host.verdict = null; return true;
    case 'drop': case 'chest': m.phase = 'point'; host.verdict = null; return true;
    case 'letter': m.phase = e.last ? 'over' : 'point'; host.verdict = null; return true;
    case 'win': m.phase = 'over'; m.winner = e.side; return true;
    case 'goal': case 'levelup': case 'built': case 'timeup': m.phase = 'over'; return true;
    case 'wall': case 'bounce': return false;
    case 'power': return e.side !== 0; // o poder dela já apareceu na hora do toque
    default: return true;
  }
}

// Último snapshot: placar, raquete do host, poderes e o Modo Conexão. A bola e a fase são daqui
// (só se o host ficar muito tempo numa fase diferente, por exemplo depois de uma queda da conexão, vale a dele).
export function applySnap(R, now, dt) {
  const s = R.snap, m = R.m;
  if (s && s !== R.used) {
    R.used = s;
    if (CONFIG.DEBUG) measure(R, s);
    if (s.ts >= R.evTs) { // mais novo que o último evento: o placar dele vale
      m.score[0] = s.sc[1]; m.score[1] = s.sc[0];
      m.lastScorer = flip(s.ls); m.winner = flip(s.wn);
    }
    m.rally = s.ra;
    if (m.coop) { // Modo Conexão: placar do desafio e objetos da mesa (espelhados)
      m.coop.streak = s.ra;
      m.coop.score = s.cs || 0;
      m.coop.objs = (s.ob || []).map(([k, x, y, n, p, life]) => ({ k, x: W - x, y: H - y, n: n || 0, p: p == null ? -1 : flip(p), life: life || 0 }));
      if (s.co) { // lados trocados: as estrelas "a" (lado 0) do host são as "b" dela
        m.coop.mi = s.co[0];
        m.coop.mp = { k: s.co[1], a: s.co[3], b: s.co[2], w: -1 };
        m.coop.time = s.co[4];
      }
      m.coop.blocks = (s.bl || []).map(([x, y]) => ({ x: W - x, y: H - y, ...BLOCK }));
    }
    const [ph, mine] = [s.p[0], s.p[1]], host = m.paddles[1];
    R.hostX = W - ph[0]; host.frozen = ph[1]; host.armed = ph[2] || null;
    m.paddles[0].frozen = mine[1]; // o armado dela é daqui (a rebatida é decidida aqui)
    R.pw.bar[0] = s.bar[1]; R.pw.bar[1] = s.bar[0];
    R.pw.stored[0] = s.st[1]; R.pw.stored[1] = s.st[0];
  }
  // Tocou no poder: o botão some na hora, sem esperar o host confirmar.
  if (R.pending && (!R.pw.stored[0] || now - R.pending > 1500)) R.pending = 0;
  if (R.pending) R.pw.stored[0] = null;
  // Fase diferente da do host por muito tempo (perdeu eventos numa queda): volta pra fase e a bola dele.
  if (!s) return;
  R.mism = s.ph !== m.phase ? R.mism + dt : 0;
  if (R.mism > 1.5) resync(R, s);
}

// ?debug=1: distância entre a bola do host (snapshot) e a daqui no mesmo instante (relógio sincronizado),
// quando as duas estão no mesmo voo e nenhuma está esperando veredito ou alcançando a outra.
function measure(R, s) {
  const H0 = R.hist;
  if (!H0.length || s.ph !== 'rally' || s.b[13]) return;
  let best = null;
  for (const h of H0) if (!best || Math.abs(h.t - s.at) < Math.abs(best.t - s.at)) best = h;
  if (!best || Math.abs(best.t - s.at) > 10 || !best.ok || best.n !== s.b[12]) return;
  const dx = best.x - (W - s.b[0]), dy = best.y - (H - s.b[1]), d = Math.hypot(dx, dy), st = R.stats;
  const along = (dx * -s.b[2] + dy * -s.b[3]) / (Math.hypot(s.b[2], s.b[3]) || 1); // + = a bola daqui está à frente
  st.dev = Math.max(st.dev, Math.round(d * 10) / 10);
  st.devAvg = Math.round(((st.devAvg * st.devN + d) / (st.devN + 1)) * 100) / 100;
  st.ahead = Math.round((((st.ahead || 0) * st.devN + along) / (st.devN + 1)) * 100) / 100; st.devN++;
}

function resync(R, s) {
  const m = R.m, b = m.ball;
  R.mism = 0; R.stats.resync++; R.now = null;
  m.phase = s.ph; m.server = flip(s.sv);
  m.timer = R.serveLeft = s.tm;
  setBall(b, mirrorBall(s.b));
  b.n = s.b[12]; b.hold = b.debt = 0;
  m.paddles[1].verdict = null;
}

// Um quadro da convidada: a raquete dela (o alvo já veio do dedo ou da CPU), a cópia da raquete do host e a bola.
// Os eventos daqui (rebatida, erro e saque dela, paredes, quique) ficam em m.events com a hora de cada um (t).
export function stepReplica(R, dt, now, rate) {
  const m = R.m, b = m.ball, own = m.paddles[0], host = m.paddles[1], step = PHYS.step;
  R.acc = Math.min(R.acc + dt * rate, 0.25);
  if (R.now) applyPending(R, now - (R.acc / rate) * 1000); // estado do host no instante antes do 1º passo
  while (R.acc >= step) {
    R.acc -= step;
    const t = now - (R.acc / rate) * 1000, from = m.events.length;
    simClock.t = t;
    stepPaddle(own, step);
    follow(host, R.hostX, step);
    if (m.phase === 'serve') serveReplica(R, step);
    else if (m.phase === 'rally') {
      for (let k = debtSteps(b, step); k >= 0 && m.phase === 'rally'; k--) {
        const n0 = m.events.length;
        stepBall(b, m.paddles, step, m.events);
        if (m.coop && m.coop.blocks.length) hitBlocks(m, m.coop);
        for (let i = n0; i < m.events.length; i++) {
          const e = m.events[i];
          if (e.type === 'hit' && e.side === 0 && !e.v) b.hold = holdOf(e.power); // pausa de impacto da rebatida dela
        }
      }
      if (b.wait === 1) {
        R.stats.waitMax = Math.max(R.stats.waitMax, b.waitT);
        if (b.waitT > 1.2) unstick(R); // o veredito do host não veio: fica com a bola do último snapshot
      }
    }
    for (let i = from; i < m.events.length; i++) m.events[i].t = t;
    if (CONFIG.DEBUG) {
      R.hist.push({ t, x: b.x, y: b.y, n: b.n, ok: m.phase === 'rally' && b.wait < 0 && b.debt <= 0 && b.hold <= 0 });
      if (R.hist.length > 360) R.hist.splice(0, 120);
    }
  }
}

// Saque: a bola fica na frente de quem saca. Se é ela, sai daqui no fim da contagem (e o veredito vai pro host).
function serveReplica(R, step) {
  const m = R.m, b = m.ball;
  placeServe(b, m.paddles[m.server]);
  R.serveLeft -= step;
  m.timer = Math.max(0, R.serveLeft);
  if (m.server !== 0 || R.serveLeft > 0) return;
  launchBall(b, 0);
  m.phase = 'rally';
  m.events.push({ type: 'launch', side: 0, st: packBall(b), n: b.n, lag: b.debt });
}

function unstick(R) {
  const s = R.snap, b = R.m.ball;
  b.wait = -1;
  if (!s) return;
  R.stats.unstuck++;
  setBall(b, mirrorBall(s.b));
  b.n = s.b[12];
  b.debt = clamp((performance.now() - s.at) / 1000, 0, 0.5);
}

// A cópia da raquete do host anda até a posição que chegou (rápido, sem teletransporte: fica lisa entre snapshots).
function follow(p, x, dt) {
  const d = clamp(x - p.x, -FOLLOW * dt, FOLLOW * dt);
  p.x += d; p.vx = d / dt;
  if (p.swing > 0) p.swing = Math.max(0, p.swing - dt * 5);
}

// Veredito da convidada (rebateu, passou ou sacou), no relógio e nas coordenadas do host.
// toRemote: hora daqui → hora do host (net.js).
export function verdictOf(R, e, toRemote) {
  const ts = Math.round(toRemote(e.t) - (e.lag || 0) * 1000), s = mirrorBall(e.st);
  if (e.type === 'hit') return { t: 'v', id: R.id, k: 'hit', a: e.n - 1, n: e.n, s, pw: e.power || null, hs: holdOf(e.power), ts };
  if (e.type === 'pass') return { t: 'v', id: R.id, k: 'pass', a: e.n, n: e.n, s, hs: 0, ts };
  return { t: 'v', id: R.id, k: 'serve', a: e.n - 1, n: e.n, s, hs: 0, ts };
}
