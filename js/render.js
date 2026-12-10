// Canvas: mundo em 270×480 desenhado num buffer e escalado sem suavização.
import { CONFIG } from './config.js';
import { clamp } from './physics.js';
import * as fx from './fx.js';
import * as spr from './sprites.js';
import { levelOf, radiusOf, progressOf } from './coop.js';
import * as progress from './progress.js';

const { WORLD: { w: W, h: H }, TABLE: T, COLORS: C, PADDLE, BALL, PLAYERS, RULES, SPRITES } = CONFIG;
const buf = document.createElement('canvas');
buf.width = W; buf.height = H;
const g = buf.getContext('2d');
g.imageSmoothingEnabled = false;
const bg = document.createElement('canvas'); // cenário estático, desenhado uma vez
bg.width = W; bg.height = H;
let canvas, ctx;
const view = { scale: 1, ox: 0, oy: 0, dpr: 1 };
const trail = [];
let time = 0;
let barTop = C.floor, barBottom = C.floor; // faixas que sobram da tela (letterbox): cor das bordas do cenário
let dimA = 0, dimGrad = null; // escurecido da tela de vitória

export function initRender(c) {
  canvas = c;
  ctx = c.getContext('2d');
  drawBackground(bg.getContext('2d'));
  resize();
  addEventListener('resize', resize);
  addEventListener('orientationchange', () => setTimeout(resize, 100));
  if (window.visualViewport) visualViewport.addEventListener('resize', resize);
  if (document.fonts) document.fonts.load(`27px "${CONFIG.FONT}"`).catch(() => {});
}

export function resize() {
  const vw = innerWidth, vh = innerHeight, dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(vw * dpr);
  canvas.height = Math.round(vh * dpr);
  view.dpr = dpr;
  view.scale = Math.min(vw / W, vh / H);
  document.documentElement.style.setProperty('--px', view.scale.toFixed(3) + 'px'); // pixel do jogo na tela: tamanho dos ícones da interface
  view.ox = (vw - W * view.scale) / 2;
  view.oy = (vh - H * view.scale) / 2;
  // Mesmo gradiente que era o fundo CSS da vitória (circle at 50% 38%, farthest-corner).
  const cw = canvas.width, ch = canvas.height, cx = cw / 2, cy = ch * 0.38;
  dimGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(cx, Math.max(cy, ch - cy)));
  dimGrad.addColorStop(0, C.overDim[0]);
  dimGrad.addColorStop(0.7, C.overDim[1]);
  dimGrad.addColorStop(1, C.overDim[1]);
}

// Os sprites terminaram de carregar: redesenha o cenário (pode ter o arena_bg).
export function refreshBackground() { drawBackground(bg.getContext('2d')); }

// Visual de cada desafio: null = mesa normal · 'bridge' = duas cidades à noite com um rio no meio.
let theme = null;
export function setTheme(t) {
  if (t === theme) return;
  theme = t;
  drawBackground(bg.getContext('2d'));
}

// Coordenadas da tela (CSS px) -> coordenadas lógicas, limitadas ao mundo.
export function toLogical(cx, cy) {
  return { x: clamp((cx - view.ox) / view.scale, 0, W), y: clamp((cy - view.oy) / view.scale, 0, H) };
}

// Disco "pixelado" (sem anti-aliasing).
function disc(x, y, r, color, c = g) {
  c.fillStyle = color;
  x = Math.round(x); y = Math.round(y);
  for (let dy = -r; dy <= r; dy++) {
    const hw = Math.floor(Math.sqrt(r * r - dy * dy) + 0.3);
    c.fillRect(x - hw, y + dy, hw * 2 + 1, 1);
  }
}

// ---------- Cenário (estático) ----------
// Cor média da primeira e da última linha da arte (pras faixas da tela combinarem com ela).
function edgeColors(img) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const t = c.getContext('2d', { willReadFrequently: true });
  t.drawImage(img, 0, 0, W, H);
  return [0, H - 1].map((y) => {
    const d = t.getImageData(0, y, W, 1).data, n = d.length / 4;
    let r = 0, gr = 0, bl = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; gr += d[i + 1]; bl += d[i + 2]; }
    return `rgb(${Math.round(r / n)},${Math.round(gr / n)},${Math.round(bl / n)})`;
  });
}

// ---------- "Distância não separa" ----------
const RIVER = 20; // metade da altura do rio (a distância) no meio da mesa
const NY = T.y + T.h / 2, CX = T.x + T.w / 2;

// Prédios com janelas acesas. base: borda da tela (0 = topo, H = pé) · dir: +1 cresce pra baixo, -1 pra cima.
function skyline(b, rnd, base, dir, color, light) {
  for (let x = 0; x < W;) {
    const w = 14 + Math.floor(rnd() * 18), h = 18 + Math.floor(rnd() * 44);
    b.fillStyle = color;
    b.fillRect(x, dir > 0 ? base : base - h, w - 2, h);
    b.fillStyle = light;
    for (let wy = 4; wy < h - 3; wy += 6) {
      for (let wx = 3; wx < w - 5; wx += 5) if (rnd() < 0.45) b.fillRect(x + wx, dir > 0 ? base + wy : base - wy - 2, 2, 2);
    }
    x += w;
  }
}

// Cada uma na sua cidade (a de cima de cabeça pra baixo: com o celular na mesa, cada uma vê a sua de pé),
// a mesa de duas cores e o rio no meio, onde a ponte vai ser construída.
function drawCities(b) {
  const sky = b.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#120c33'); sky.addColorStop(0.5, '#3a1d5c'); sky.addColorStop(1, '#120c33');
  b.fillStyle = sky;
  b.fillRect(0, 0, W, H);
  barTop = barBottom = '#120c33';
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  b.fillStyle = '#fff';
  for (let i = 0; i < 70; i++) {
    const x = Math.floor(rnd() * W), y = Math.floor(rnd() * H);
    if (y > T.y - 6 && y < T.y + T.h + 6 && x > T.x - 6 && x < T.x + T.w + 6) continue;
    b.globalAlpha = 0.3 + rnd() * 0.6;
    b.fillRect(x, y, 1, 1);
  }
  b.globalAlpha = 1;
  const top = spr.anim('city_top'), bottom = spr.anim('city_bottom');
  if (top) b.drawImage(top.img, 0, 0); else skyline(b, rnd, 0, 1, '#2b1a4f', '#ffb3d9');
  if (bottom) b.drawImage(bottom.img, 0, H / 2); else skyline(b, rnd, H, -1, '#2b1a4f', '#ffd23f');
  b.fillStyle = 'rgba(0,0,0,.35)';
  b.fillRect(T.x + 6, T.y + 8, T.w, T.h);
  b.fillStyle = '#7b4bb3';
  b.fillRect(T.x, T.y, T.w, T.h / 2);
  b.fillStyle = C.table;
  b.fillRect(T.x, NY, T.w, T.h / 2);
  b.fillStyle = C.tableDark;
  b.fillRect(T.x, T.y + T.h, T.w, 5);
  b.fillStyle = C.line;
  b.fillRect(T.x, T.y, T.w, 2); b.fillRect(T.x, T.y + T.h - 2, T.w, 2);
  b.fillRect(T.x, T.y, 2, T.h); b.fillRect(T.x + T.w - 2, T.y, 2, T.h);
  b.fillStyle = '#23407e'; // o rio
  b.fillRect(T.x, NY - RIVER, T.w, RIVER * 2);
  b.fillStyle = '#4f7fd6';
  for (let y = NY - RIVER + 3; y < NY + RIVER - 2; y += 5) {
    for (let x = T.x + ((y * 7) % 11); x < T.x + T.w - 4; x += 14) b.fillRect(x, y, 4, 1);
  }
  b.fillStyle = 'rgba(255,255,255,.55)'; // margens
  b.fillRect(T.x, NY - RIVER - 1, T.w, 1);
  b.fillRect(T.x, NY + RIVER, T.w, 1);
}

// Tábuas da ponte: saem das duas margens, alternadas, e se encontram no meio; coraçõezinhos nos postes.
function drawBridge(c) {
  const n = CONFIG.COOP.bridge.planks, k = progressOf(c) * n, ph = (RIVER * 2) / n;
  for (let i = 0; i < Math.ceil(k); i++) {
    const j = i >> 1, y = Math.round(i % 2 === 0 ? NY + RIVER - (j + 1) * ph : NY - RIVER + j * ph);
    g.globalAlpha = i + 1 > k ? 0.45 : 1; // a tábua que ainda está sendo feita
    g.fillStyle = '#7a4a2a';
    g.fillRect(CX - 14, y, 28, Math.ceil(ph));
    g.fillStyle = '#c98a55';
    g.fillRect(CX - 13, y, 26, Math.ceil(ph) - 1);
    g.fillStyle = '#ff9ec4';
    g.fillRect(CX - 16, y, 2, Math.ceil(ph));
    g.fillRect(CX + 14, y, 2, Math.ceil(ph));
    if (j % 2 === 0) { drawHeart(CX - 19, y + 2, 1); drawHeart(CX + 19, y + 2, 1); }
  }
  g.globalAlpha = 1;
}

let meetT = 0, meetOf = null;
const ease = (k) => k * k * (3 - 2 * k);

// Piso: coraçõezinhos (5×4) em grade alternada, estrelas espalhadas ou florzinhas (mesas das recompensas).
const MINI_HEART = [[1, 0], [3, 0], [0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [1, 2], [2, 2], [3, 2], [2, 3]];
const MINI_FLOWER = [[1, 0], [0, 1], [2, 1], [1, 2]];
function drawFloor(b, L) {
  if (L.pattern === 'stars') {
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 150; i++) {
      const x = Math.floor(rnd() * W), y = Math.floor(rnd() * H), big = rnd() < 0.15;
      b.globalAlpha = big ? 0.9 : 0.25 + rnd() * 0.5;
      b.fillStyle = L.floor2;
      b.fillRect(x, y, 1, 1);
      if (big) { b.fillRect(x - 1, y, 3, 1); b.fillRect(x, y - 1, 1, 3); }
    }
    b.globalAlpha = 1;
    return;
  }
  const flower = L.pattern === 'flowers';
  for (let y = 4, row = 0; y < H; y += 16, row++) {
    for (let x = 4 + (row % 2) * 10; x < W; x += 20) {
      b.fillStyle = L.floor2;
      for (const [dx, dy] of flower ? MINI_FLOWER : MINI_HEART) b.fillRect(x + dx, y + dy, 1, 1);
      if (flower) { b.fillStyle = '#ffd23f'; b.fillRect(x + 1, y + 1, 1, 1); }
    }
  }
}

// Cores da mesa em uso (recompensa) por cima da paleta padrão.
const tableLook = () => ({ ...C, ...(CONFIG.REWARDS.tables[progress.using('table')] || {}) });

function drawBackground(b) {
  if (theme === 'bridge') { drawCities(b); return; }
  const L = tableLook();
  b.fillStyle = L.floor;
  b.fillRect(0, 0, W, H);
  const arena = spr.anim('arena_bg');
  barTop = barBottom = L.floor;
  if (arena && progress.using('table') === 'rose') { // piso da arte (só na mesa padrão); a mesa e a rede continuam por código
    b.drawImage(arena.img, 0, 0, W, H);
    [barTop, barBottom] = edgeColors(arena.img);
  } else {
    drawFloor(b, L);
    const light = b.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, 300); // holofote + vinheta
    light.addColorStop(0, 'rgba(255,255,255,.07)');
    light.addColorStop(0.55, 'rgba(0,0,0,0)');
    light.addColorStop(1, 'rgba(0,0,0,.5)');
    b.fillStyle = light;
    b.fillRect(0, 0, W, H);
  }
  b.fillStyle = 'rgba(0,0,0,.35)'; // sombra da mesa
  b.fillRect(T.x + 6, T.y + 8, T.w, T.h);
  b.fillStyle = L.tableDark; // frente da mesa (espessura)
  b.fillRect(T.x, T.y + T.h, T.w, 5);
  b.fillStyle = L.table;
  b.fillRect(T.x, T.y, T.w, T.h);
  b.fillStyle = L.tableLight; // brilho suave na metade de cima
  b.fillRect(T.x + 2, T.y + 2, T.w - 4, 1);
  for (let i = 0; i < 6; i++) b.fillRect(T.x + 30 + i * 32, T.y + 12 + i * 9, 18, 1);
  b.fillStyle = L.line;
  b.fillRect(T.x, T.y, T.w, 2);
  b.fillRect(T.x, T.y + T.h - 2, T.w, 2);
  b.fillRect(T.x, T.y, 2, T.h);
  b.fillRect(T.x + T.w - 2, T.y, 2, T.h);
  b.fillRect(T.x + T.w / 2, T.y, 1, T.h);
  const ny = T.y + T.h / 2;
  b.fillStyle = C.netShadow;
  b.fillRect(T.x - 4, ny + 1, T.w + 8, 4);
  b.fillStyle = L.net;
  b.fillRect(T.x - 4, ny - 2, T.w + 8, 3);
  b.fillStyle = 'rgba(0,0,0,.18)'; // trama da rede
  for (let x = T.x - 4; x < T.x + T.w + 4; x += 2) b.fillRect(x, ny - 1, 1, 1);
  b.fillStyle = '#cfd3e0'; // postes
  b.fillRect(T.x - 7, ny - 4, 4, 7);
  b.fillRect(T.x + T.w + 3, ny - 4, 4, 7);
}

// ---------- Personagens ----------
// Com sprite: {key}_{back|front}_{idle|run|swing} e {key}_win. Animação que faltar cai na idle; sem idle, desenho por código.
function drawCharSprite(p, key, mood) {
  const view = p.side === 0 ? 'back' : 'front';
  const state = mood === 'win' ? 'win' : mood === 'walk' ? 'walk' : mood !== 'play' ? 'idle' : p.swing > 0 ? 'swing' : Math.abs(p.vx) > 30 ? 'run' : 'idle';
  const wanted = state === 'win' ? spr.anim(key + '_win') : spr.anim(`${key}_${view}_${state}`);
  const a = wanted || spr.anim(`${key}_${view}_idle`);
  if (!a) return false;
  // A rebatida acompanha o `swing` da raquete (1 → 0); as outras rodam no fps do sprites.json.
  const i = state === 'swing' && wanted ? Math.min(a.frames - 1, Math.floor((1 - p.swing) * a.frames)) : spr.frameAt(a, time + p.side * 0.37);
  const foot = Math.round(p.y + SPRITES.footY[view]);
  let x = Math.round(p.x), y = foot;
  // Comemoração sem sprite de vitória (ou ponto): pulinhos por código, como nas formas simples.
  if (mood === 'happy' || (mood === 'win' && !wanted)) y -= Math.round(Math.abs(Math.sin(time * (mood === 'win' ? 7 : 10) + p.side)) * (mood === 'win' ? 9 : 5));
  else if (mood === 'sad') y += 1;
  if (p.frozen > 0) x += Math.round(Math.sin(time * 60)); // tremendo de frio
  g.fillStyle = C.shadow;
  g.fillRect(x - 8, foot - 2, 16, 3);
  const flip = a.flip && p.vx < -30;
  if (p.frozen > 0) spr.drawTinted(g, a, i, x, y, flip, C.freeze, 0.5);
  else spr.drawAnim(g, a, i, x, y, flip);
  return true;
}

// mood: 'play' | 'happy' | 'win' | 'sad' | 'walk' (indo pro meio da ponte)
function drawCharacter(p, key, mood) {
  if (drawCharSprite(p, key, mood)) return;
  const P = PLAYERS[key];
  const back = p.side === 0; // P1 (embaixo) aparece de costas; P2 (em cima), de frente
  const dir = back ? 1 : -1; // pra onde fica "atrás" da raquete
  const run = (mood === 'play' && Math.abs(p.vx) > 30) || mood === 'walk';
  const baseY = Math.round(p.y + dir * 21);
  let x = Math.round(p.x), y = baseY;
  if (mood === 'win') y -= Math.round(Math.abs(Math.sin(time * 7 + p.side)) * 9);
  else if (mood === 'happy') y -= Math.round(Math.abs(Math.sin(time * 10)) * 5);
  else if (mood === 'play' || mood === 'walk') y += Math.round(Math.sin(time * (run ? 18 : 3) + p.side * 2) * (run ? 1 : 0.6));
  else y += 1;
  if (p.frozen > 0) x += Math.round(Math.sin(time * 60)); // tremendo de frio
  const lean = run ? clamp(Math.round(p.vx / 170), -2, 2) : 0;

  g.fillStyle = C.shadow;
  g.fillRect(x - 7, baseY + 8, 14, 3);
  // pernas (alternam ao correr)
  const st = run ? Math.round(Math.sin(time * 18)) : 0;
  g.fillStyle = P.legs;
  g.fillRect(x - 4, y + 5 - Math.max(0, st), 3, 4);
  g.fillRect(x + 1, y + 5 - Math.max(0, -st), 3, 4);
  // corpo: blusa (listrada, de alcinha) ou camiseta
  const bx = x - 6 + lean;
  g.fillStyle = P.top;
  g.fillRect(bx, y - 6, 12, 11);
  g.fillStyle = P.top2;
  if (P.stripes) for (let k = y - 5; k < y + 4; k += 2) g.fillRect(bx, k, 12, 1);
  else g.fillRect(bx, y + 3, 12, 1); // barra da camiseta
  if (P.tank) { g.fillStyle = P.skin; g.fillRect(bx, y - 6, 2, 1); g.fillRect(bx + 10, y - 6, 2, 1); }
  g.fillStyle = 'rgba(0,0,0,.2)';
  g.fillRect(bx, y + 4, 12, 1);
  // braços (pele). A tatuagem fica no ombro esquerdo: de costas, o braço da esquerda da tela; de frente, o da direita.
  g.fillStyle = P.skin;
  let leftArm;
  if (mood === 'win') { g.fillRect(x - 9 + lean, y - 13, 3, 8); g.fillRect(x + 6 + lean, y - 13, 3, 8); leftArm = [back ? x - 9 + lean : x + 6 + lean, y - 7]; }
  else if (mood === 'sad') { g.fillRect(x - 8 + lean, y - 4, 2, 7); g.fillRect(x + 6 + lean, y - 4, 2, 7); leftArm = [back ? x - 8 + lean : x + 6 + lean, y - 4]; }
  else {
    // braço da raquete vai até o cabo; na rebatida ele "estica"
    const handY = Math.round(p.y + dir * (PADDLE.h / 2 + 2));
    const ax = x + 6 + lean - Math.round(p.swing * 3);
    g.fillRect(ax, Math.min(handY, y - 4), 2, Math.abs(y - 4 - handY) + 1);
    g.fillRect(x - 8 + lean, y - 4, 2, 6);
    leftArm = [back ? x - 8 + lean : ax, y - 4];
  }
  // cabeça: cabelo comprido (preto ondulado nas pontas ou castanho liso com reflexo acobreado)
  const hx = x + lean, hy = y - 11 + (mood === 'sad' ? 2 : 0);
  if (back) {
    disc(hx, hy, 5, P.hair);
    g.fillStyle = P.hair; // caindo pelas costas
    const sway = run ? Math.round(Math.sin(time * 9)) : 0;
    g.fillRect(hx - 5, hy, 11, 8);
    g.fillRect(hx - 4 + sway, hy + 8, 9, 1);
    if (P.wavy) { g.fillRect(hx - 6, hy + 4, 1, 3); g.fillRect(hx + 6, hy + 4, 1, 3); }
    g.fillStyle = P.hairHi;
    g.fillRect(hx - 2, hy - 4, 3, 1);
    g.fillRect(hx + 2, hy + 1, 1, 5);
    g.fillRect(hx - 3, hy + 3, 1, 4);
  } else {
    g.fillStyle = P.hair; // atrás da cabeça e mechas caindo nos ombros
    g.fillRect(hx - 6, hy - 4, 13, 9);
    g.fillRect(hx - 6, hy + 5, 3, 2);
    g.fillRect(hx + 4, hy + 5, 3, P.wavy ? 1 : 2);
    disc(hx, hy, 5, P.skin);
    g.fillStyle = P.hair; // topo com risca de lado
    g.fillRect(hx - 5, hy - 6, 11, 3);
    g.fillRect(hx - 5, hy - 3, 4, 1);
    g.fillStyle = P.hairHi;
    g.fillRect(hx + 1, hy - 5, 3, 1);
    g.fillStyle = P.eyes; // olhos
    g.fillRect(hx - 2, hy - 1, 1, 2);
    g.fillRect(hx + 2, hy - 1, 1, 2);
    g.fillStyle = P.lips; // boca
    if (mood === 'sad') g.fillRect(hx - 1, hy + 3, 3, 1);
    else { g.fillRect(hx - 1, hy + 3, 3, 1); if (mood !== 'play') g.fillRect(hx - 1, hy + 2, 3, 1); }
  }
  if (P.tattoo) tattoo(g, leftArm[0], leftArm[1]);
  if (p.frozen > 0) { // gelo por cima
    g.globalAlpha = 0.45;
    g.fillStyle = C.freeze;
    g.fillRect(x - 7 + lean, y - 17, 14, 26);
    g.globalAlpha = 1;
  }
}

// Tatuagem de onça com flores (2×2 no braço, 1 pixel do jogo cada): pintas da onça e uma florzinha rosa.
function tattoo(c, x, y, s = 1) {
  c.fillStyle = '#e08a3c'; c.fillRect(x, y, 2 * s, 2 * s);
  c.fillStyle = '#2a1a14'; c.fillRect(x + s, y, s, s);
  c.fillStyle = '#ff7aa8'; c.fillRect(x, y + s, s, s);
}

function drawPaddle(p, key) {
  const grow = Math.round(p.swing * 4);
  const w = PADDLE.w + grow, h = PADDLE.h;
  let x = Math.round(p.x - w / 2);
  const y = Math.round(p.y - h / 2);
  if (p.frozen > 0) x += Math.round(Math.sin(time * 50));
  if (p.armed) {
    const fire = p.armed === 'smash';
    const pulse = 2 + Math.round((Math.sin(time * 12) + 1) * 1.5);
    g.globalAlpha = 0.5;
    g.fillStyle = fire ? C.fire : C.curve;
    g.fillRect(x - pulse, y - pulse, w + pulse * 2, h + pulse * 2);
    g.globalAlpha = 1;
    if (Math.random() < 0.6) {
      fx.burst(x + Math.random() * w, y + (Math.random() < 0.5 ? 0 : h), 1,
        fire ? [C.fire, C.fire2, C.fire3] : [C.curve, C.curve2, '#fff'],
        { dir: -Math.PI / 2, spread: 1.2, speed: [15, 45], life: [0.25, 0.5], grav: fire ? -40 : 0 });
    }
  }
  g.fillStyle = C.shadow;
  g.fillRect(x + 2, y + 3, w, h);
  g.fillStyle = C.handle; // cabo, do lado da personagem
  g.fillRect(Math.round(p.x) - 2, p.side === 0 ? y + h : y - 4, 4, 4);
  g.fillStyle = p.swing > 0.65 ? '#fff' : p.frozen > 0 ? C.freeze : PLAYERS[key].color;
  g.fillRect(x + 1, y, w - 2, h);
  g.fillRect(x, y + 1, w, h - 2);
  g.fillStyle = 'rgba(255,255,255,.45)';
  g.fillRect(x + 2, y + 1, w - 4, 1);
  g.fillStyle = 'rgba(0,0,0,.22)';
  g.fillRect(x + 1, y + h - 1, w - 2, 1);
  if (p.frozen > 0) {
    g.fillStyle = '#fff';
    for (let i = 0; i < 4; i++) g.fillRect(x + 4 + i * 10, y + ((i + Math.floor(time * 6)) % 2) * 3, 2, 2);
    g.fillStyle = C.freeze; // pingentes de gelo
    for (let i = 0; i < 5; i++) g.fillRect(x + 3 + i * 8, y + h, 2, 2 + (i % 2));
    if (Math.random() < 0.3) fx.burst(x + Math.random() * w, y, 1, ['#fff', C.freeze], { speed: [5, 20], life: [0.3, 0.6] });
  }
}

function drawBall(m) {
  const b = m.ball;
  if (m.phase === 'over' || m.phase === 'point') { trail.length = 0; return; } // a bola "explodiu" no ponto
  const serving = m.phase === 'serve';
  const z = serving ? Math.abs(Math.sin(time * 8)) * 8 : b.z; // no saque ela quica na mão
  const fast = b.speed > BALL.maxSpeed * 0.62, skin = progress.using('ball'), skinTrail = SKIN_TRAIL[skin];
  if (!serving && (b.smash || b.curve || fast || (skinTrail && b.speed > 0))) {
    trail.push({ x: b.x, y: b.y });
    if (trail.length > 9) trail.shift();
  } else trail.length = 0;
  trail.forEach((t, i) => {
    const k = (i + 1) / trail.length;
    const color = b.smash ? (i % 2 ? C.fire : C.fire2) : b.curve ? (i % 2 ? C.curve : C.curve2) : skinTrail || '#ffffff';
    g.globalAlpha = k * (b.smash || b.curve ? 0.7 : skinTrail ? 0.45 : 0.35);
    disc(t.x, t.y, Math.max(1, Math.round(BALL.radius * k)), color);
  });
  g.globalAlpha = 1;
  // sombra: se afasta da bola quanto mais alta ela está
  const sx = Math.round(b.x + z * 0.4), sy = Math.round(b.y + 3 + z * 0.8);
  g.fillStyle = C.shadow;
  g.fillRect(sx - 3, sy - 1, 7, 3);
  g.fillRect(sx - 2, sy - 2, 5, 5);
  const r = BALL.radius + (z > 9 ? 1 : 0);
  const col = b.smash ? (Math.floor(time * 24) % 2 ? C.fire2 : '#fff') : b.curve ? '#f3e0ff' : C.ball;
  const ballSpr = spr.anim('ball'), flick = b.smash && col === C.fire2; // no smash, pisca com o fogo
  if (skin !== 'classic' && !flick) drawBallSkin(skin, b.x, b.y, r, serving);
  else if (ballSpr && !flick) spr.drawAnim(g, ballSpr, 0, b.x, b.y);
  else {
    disc(b.x, b.y, r, col);
    g.fillStyle = 'rgba(0,0,0,.18)';
    g.fillRect(Math.round(b.x) - 1, Math.round(b.y) + r - 1, 3, 1);
    g.fillStyle = '#fff';
    g.fillRect(Math.round(b.x) - 2, Math.round(b.y) - 2, 2, 1);
  }
  if (!serving) {
    if (b.smash) fx.burst(b.x, b.y, 2, [C.fire, C.fire2, C.fire3], { speed: [8, 35], life: [0.18, 0.4], size: [1, 3], grav: -30 });
    else if (b.curve && Math.random() < 0.7) fx.burst(b.x, b.y, 1, [C.curve, C.curve2, '#fff'], { speed: [5, 25], life: [0.3, 0.5] });
  } else {
    // anel de contagem do saque, na cor de quem saca
    const k = clamp(m.timer / RULES.serveDelay, 0, 1), rr = 8 + k * 6, n = 20;
    g.fillStyle = PLAYERS[m.keys[m.server]].color;
    for (let i = 0; i < Math.ceil(n * k); i++) {
      const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
      g.fillRect(Math.round(b.x + Math.cos(a) * rr), Math.round(b.y + Math.sin(a) * rr), 1, 1);
    }
  }
}

// Bolinhas das recompensas (no lugar da clássica e do ball.png).
const SKIN_TRAIL = { heart: '#ff9ec4', gold: '#ffd23f', pearl: '#e6d3ff', star: '#ffe27a' };
let starImg = null;
function drawBallSkin(skin, x, y, r, serving) {
  const cx = Math.round(x), cy = Math.round(y);
  if (skin === 'heart') g.drawImage(heartImg, cx - 4, cy - 4);
  else if (skin === 'star') {
    starImg = starImg || pixelArt(['....O....', '...OYO...', 'OOOOYOOOO', 'OYYYWYYYO', '.OYYYYYO.', '..OYYYO..', '.OYYOYYO.', '.OYO.OYO.', '.OO...OO.'],
      { O: '#8a5a00', Y: '#ffd23f', W: '#fff6c2' });
    g.drawImage(starImg, cx - 4, cy - 4);
  } else if (skin === 'gold') {
    disc(cx, cy, r, '#c98a00');
    disc(cx, cy, r - 1, '#ffd23f');
    g.fillStyle = '#fff6c2';
    g.fillRect(cx - 2, cy - 2, 2, 1);
    if (!serving && Math.random() < 0.35) fx.burst(x, y, 1, ['#ffd23f', '#fff6c2', '#fff'], { shape: 'spark', speed: [4, 18], life: [0.25, 0.45] });
  } else { // pérola
    disc(cx, cy, r, '#f6eefc');
    g.fillStyle = '#d6c2ef';
    g.fillRect(cx, cy + r - 2, r - 1, 1); g.fillRect(cx + r - 2, cy, 1, r - 1);
    g.fillStyle = '#ffffff';
    g.fillRect(cx - 2, cy - 2, 2, 2);
    g.fillStyle = '#ffc2e6';
    g.fillRect(cx + 1, cy - 2, 1, 1);
  }
}

// Retrato 32×32 (menu e vitória): busto de frente, no mesmo estilo provisório das personagens.
export function drawPortrait(c, key) {
  const a = spr.anim(key + '_portrait');
  if (a) {
    c.canvas.width = a.fw; c.canvas.height = a.fh; // 64×64
    c.imageSmoothingEnabled = false;
    c.drawImage(a.img, 0, 0, a.fw, a.fh, 0, 0, a.fw, a.fh);
    return;
  }
  const P = PLAYERS[key];
  if (c.canvas.width !== 32) c.canvas.width = c.canvas.height = 32;
  c.clearRect(0, 0, 32, 32);
  disc(16, 14, 9, P.hair, c); // cabelo de trás, comprido até os ombros
  c.fillStyle = P.hair;
  c.fillRect(7, 14, 18, 14);
  // ombros e roupa
  c.fillStyle = P.skin;
  c.fillRect(4, 25, 24, 7);
  c.fillRect(13, 21, 6, 5); // pescoço
  if (P.tank) { // alcinha listrada
    c.fillStyle = P.top;
    c.fillRect(9, 27, 14, 5);
    c.fillRect(10, 25, 2, 2); c.fillRect(20, 25, 2, 2);
    c.fillStyle = P.top2;
    for (const yy of [28, 30]) c.fillRect(9, yy, 14, 1);
  } else { // camiseta de manguinha, gola redonda
    c.fillStyle = P.top;
    c.fillRect(5, 26, 22, 6);
    c.fillRect(9, 25, 14, 1);
    c.fillStyle = P.skin;
    c.fillRect(13, 25, 6, 2);
    c.fillStyle = P.top2;
    c.fillRect(12, 27, 8, 1);
    c.fillRect(5, 31, 22, 1);
  }
  if (P.necklace) { c.fillStyle = '#d4d8e2'; c.fillRect(14, 25, 1, 1); c.fillRect(17, 25, 1, 1); c.fillRect(15, 26, 2, 1); }
  if (P.tattoo) { c.fillStyle = P.skin; c.fillRect(24, 26, 4, 6); tattoo(c, 24, 27); } // braço esquerdo dela (direita da tela), sem manga
  // rosto
  disc(16, 15, 7, P.skin, c);
  // mechas caindo na frente (a da direita mais curta, pra tatuagem aparecer)
  c.fillStyle = P.hair;
  c.fillRect(7, 9, 3, 20);
  c.fillRect(22, 9, 3, P.tattoo ? 15 : 20);
  if (P.wavy) { c.fillRect(6, 24, 1, 4); c.fillRect(10, 27, 1, 2); }
  c.fillRect(9, 6, 14, 4); // topo, com risca de lado e franja caindo
  c.fillRect(9, 10, 5, 2);
  c.fillRect(9, 12, 2, 2);
  c.fillStyle = P.hairHi;
  c.fillRect(17, 7, 4, 1);
  c.fillRect(8, 15, 1, 6);
  c.fillRect(23, 13, 1, 5);
  c.fillStyle = P.eyes;
  c.fillRect(12, 14, 2, 3);
  c.fillRect(18, 14, 2, 3);
  c.fillStyle = '#fff';
  c.fillRect(12, 14, 1, 1);
  c.fillRect(18, 14, 1, 1);
  c.fillStyle = '#ff9db5';
  c.fillRect(10, 18, 2, 1);
  c.fillRect(20, 18, 2, 1);
  c.fillStyle = P.lips;
  c.fillRect(14, 19, 4, 1);
  c.fillRect(15, 20, 2, 1);
}

// ---------- Modo Conexão ----------
// Desenhos em pixel art feitos por código (enquanto não tem o PNG da arte): cada letra é uma cor.
function pixelArt(rows, colors) {
  const c = document.createElement('canvas');
  c.width = rows[0].length; c.height = rows.length;
  const h = c.getContext('2d');
  rows.forEach((row, y) => [...row].forEach((k, x) => {
    if (colors[k]) { h.fillStyle = colors[k]; h.fillRect(x, y, 1, 1); }
  }));
  return c;
}
const heartImg = pixelArt(['.OO...OO.', 'OHFO.OFFO', 'OFFFOFFFO', 'OFFFFFFFO', '.OFFFFFO.', '..OFFFO..', '...OFO...', '....O....'],
  { O: '#6b1638', F: '#ff4f8b', H: '#ffc2d6' });
// Objetos da mesa (desenhados em 2×) e o PNG que substitui cada um.
const OBJ_ART = {
  heart: heartImg,
  letter: pixelArt(['OOOOOOOOOOOO', 'OPWWWWWWWWPO', 'OWPWWWWWWPWO', 'OWWPWWWWPWWO', 'OWWWPRRPWWWO', 'OWWWWRRWWWWO',
    'OWWWWWWWWWWO', 'OWWWWWWWWWWO', 'OOOOOOOOOOOO'], { O: '#5a1840', W: '#fff6ea', P: '#ff9ec4', R: '#ff3d6e' }),
  flower: pixelArt(['..O.O.O..', '.OPOPOPO.', '.OPPPPPO.', '.OPLPPPO.', '.OPPPPPO.', '..OPPPO..', '...OOO...',
    '....G....', '.GG.G.GG.', '..GGGGG..', '....G....', '....G....'], { O: '#7a1240', P: '#ff4f8b', L: '#ffc2d6', G: '#3fae5a' }),
  star: pixelArt(['.....O.....', '....OYO....', '....OYO....', 'OOOOYWYOOOO', '.OYYYYYYYO.', '..OYYYYYO..',
    '..OYYOYYO..', '.OYYO.OYYO.', '.OYO...OYO.', '.OO.....OO.'], { O: '#8a5a00', Y: '#ffd23f', W: '#fff6c2' }),
  plane: pixelArt(['..........OO', '........OOWO', '......OOWWO.', '....OOWWWWO.', '..OOWWWWWO..', 'OOWWWWWWO...',
    '..OOBBWWO...', '....OBBO....', '.....OO.....'], { O: '#3a2b6b', W: '#ffffff', B: '#c8d4ff' }),
};
// Baú surpresa (12×10): madeira rosa com fechadura dourada.
OBJ_ART.chest = pixelArt(['.OOOOOOOOOO.', 'OPPPPYYPPPPO', 'OPLPPYYPPLPO', 'OOOOOYYOOOOO', 'OPPPYOOYPPPO', 'OPPPYOWYPPPO',
  'OPPPYYYYPPPO', 'OPPPPYYPPPPO', 'ODDDDDDDDDDO', 'OOOOOOOOOOOO'], { O: '#3b1d2e', P: '#c2569a', L: '#e58cc0', Y: '#ffd23f', W: '#fff6c2', D: '#8e3a6e' });
const OBJ_SPRITE = { heart: 'heart', letter: 'envelope', flower: 'flower', star: 'star', plane: 'plane', chest: 'chest' };
const lockImg = pixelArt(['.OOO.', '.O.O.', 'OOOOO', 'OYYYO', 'OYOYO', 'OOOOO'], { O: '#3b1d2e', Y: '#ffd23f' });
// Obstáculo: caixinha de presente (11×8, em 2× = 22×16, o tamanho da colisão).
const giftImg = pixelArt(['....O.O....', '...ORORO...', 'OOOOOROOOOO', 'OPPPPRPPPPO', 'OPPPPRPPPPO', 'OLLLLRLLLLO',
  'OPPPPRPPPPO', 'OOOOOOOOOOO'], { O: '#3b1d2e', R: '#ffd23f', P: '#c77dff', L: '#d9a6ff' });

function drawBlocks(blocks) {
  const a = spr.anim('obstacle');
  for (const k of blocks) {
    g.fillStyle = C.shadow;
    g.fillRect(Math.round(k.x - k.w / 2) + 3, Math.round(k.y - k.h / 2) + 4, k.w, k.h);
    if (a) spr.drawAnim(g, a, 0, k.x, k.y);
    else g.drawImage(giftImg, Math.round(k.x - 11), Math.round(k.y - 8), 22, 16);
  }
}

// Anel pontilhado do tamanho da área em que a bola pega o objeto. bold: pontos 2×2 com contorno escuro (cor da
// dona, na assistência: a rosa da Lari some na mesa rosa sem o contorno).
function zone(x, y, r, color, bold = false) {
  const n = Math.round(r * 2.2), pts = [];
  for (let i = 0; i < n; i += 2) {
    const a = (i / n) * Math.PI * 2 + time * 0.8;
    pts.push([Math.round(x + Math.cos(a) * r), Math.round(y + Math.sin(a) * r)]);
  }
  if (bold) {
    g.fillStyle = INK;
    for (const [px, py] of pts) g.fillRect(px - 1, py - 1, 4, 4);
  }
  g.fillStyle = color;
  for (const [px, py] of pts) g.fillRect(px, py, bold ? 2 : 1, bold ? 2 : 1);
}
const INK = '#2a1636';

// Objetos do Modo Conexão na mesa: balançam, têm sombra e brilhinhos; travados ficam apagados com cadeado.
function drawObjs(m, dt) {
  const c = m.coop, lv = levelOf(c);
  for (const o of c.objs) {
    const locked = m.rally < o.n || m.phase !== 'rally' && o.n > 0;
    const y = Math.round(o.y + Math.sin(time * 2.5 + o.x) * 1.5), x = Math.round(o.x);
    const own = o.p >= 0 ? PLAYERS[m.keys[o.p]].color : null; // assistência: a cor de quem deve pegar
    if (own) { // faixa da cor dela com contorno escuro: aparece em qualquer mesa
      g.fillStyle = INK;
      g.fillRect(x - 11, Math.round(o.y) + 8, 22, 6);
      g.fillStyle = own;
      g.fillRect(x - 10, Math.round(o.y) + 9, 20, 4);
    } else {
      g.fillStyle = C.shadow;
      g.fillRect(x - 9, Math.round(o.y) + 9, 18, 3);
    }
    if (!locked) zone(x, Math.round(o.y), radiusOf(lv, o.k), own || 'rgba(255,255,255,.55)', !!own);
    g.globalAlpha = locked ? 0.45 : 1;
    const a = spr.anim(OBJ_SPRITE[o.k]), art = OBJ_ART[o.k];
    if (a) spr.drawAnim(g, a, 0, x, y);
    else if (art) g.drawImage(art, x - art.width, y - art.height, art.width * 2, art.height * 2);
    g.globalAlpha = 1;
    if (locked) { const l = spr.anim('lock'); if (l) spr.drawAnim(g, l, 0, x + 10, y - 7); else g.drawImage(lockImg, x + 5, y - 13, 10, 12); }
    if (o.k === 'chest') chestInfo(o, x, y, locked, m);
    if (!locked && Math.random() < dt * 4) fx.burst(x + (Math.random() - 0.5) * 26, y + (Math.random() - 0.5) * 20, 1, ['#fff', '#ffd23f'], { speed: [2, 10], life: [0.3, 0.6] });
  }
}
// Baú: quantas rebatidas seguidas faltam (com cadeado) ou o tempo da missão rápida (pontinhos dourados que somem).
function chestInfo(o, x, y, locked, m) {
  if (locked) {
    g.font = `9px "${CONFIG.FONT}", system-ui, sans-serif`;
    g.textAlign = 'center';
    g.fillStyle = '#3b1d2e';
    g.fillText(String(Math.max(0, o.n - m.rally)), x + 11, y + 10);
    g.fillStyle = '#ffd23f';
    g.fillText(String(Math.max(0, o.n - m.rally)), x + 10, y + 9);
    return;
  }
  if (!o.life) return;
  const k = Math.min(1, o.life / CONFIG.CHEST.quickSecs), n = 24, blink = o.life < 4 && Math.floor(time * 6) % 2;
  g.fillStyle = blink ? '#ff4f8b' : '#ffd23f';
  for (let i = 0; i < Math.ceil(n * k); i++) {
    const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
    g.fillRect(Math.round(x + Math.cos(a) * 17), Math.round(y + Math.sin(a) * 17), 1, 1);
  }
}

const tableHearts = []; // corações que aparecem na mesa durante a sequência ("Não deixa cair!")

export function addTableHeart(x, y) {
  tableHearts.push({ x, y, t: 0 });
  if (tableHearts.length > CONFIG.COOP.rally.maxTableHearts) tableHearts.shift();
}
// Tira os corações da mesa (a bola caiu ou a partida acabou) e devolve onde estavam, pros efeitos.
export function takeTableHearts() { return tableHearts.splice(0); }

// Coração centralizado em (x, y): o heart.png (16×16) ou o desenho com `s` pixels do jogo por pixel.
function drawHeart(x, y, s = 2) {
  const a = spr.anim('heart');
  if (a) spr.drawAnim(g, a, 0, x, y);
  else g.drawImage(heartImg, Math.round(x - 4.5 * s), Math.round(y - 4 * s), 9 * s, 8 * s);
}

function drawTableHearts(dt) {
  for (const h of tableHearts) {
    h.t += dt;
    drawHeart(h.x, h.y + Math.round(Math.sin(time * 3 + h.x)), h.t < 0.12 ? 3 : 2); // "pop" ao aparecer
  }
}

function drawHitboxes(m) {
  g.strokeStyle = '#0f0';
  g.lineWidth = 1;
  for (const p of m.paddles) g.strokeRect(p.x - PADDLE.w / 2 + 0.5, p.y - PADDLE.h / 2 + 0.5, PADDLE.w - 1, PADDLE.h - 1);
  g.strokeStyle = '#f0f';
  g.strokeRect(m.ball.x - BALL.radius + 0.5, m.ball.y - BALL.radius + 0.5, BALL.radius * 2 - 1, BALL.radius * 2 - 1);
}

function moodOf(m, s) {
  if (m.phase === 'over') return m.coop ? (m.coop.won ? 'win' : 'sad') : m.winner === s ? 'win' : 'sad';
  if (m.phase === 'point') return m.lastScorer === s ? 'happy' : 'sad';
  return 'play';
}

export function draw(m, dt, over = false) {
  time += dt;
  fx.update(dt);
  dimA = over ? Math.min(1, dimA + dt / CONFIG.FX.overFade) : 0;
  g.drawImage(bg, 0, 0);
  if (tableHearts.length) drawTableHearts(dt);
  if (m && m.coop && m.coop.blocks.length) drawBlocks(m.coop.blocks);
  if (m && m.coop && m.coop.objs.length) drawObjs(m, dt);
  if (m && theme === 'bridge' && m.coop) drawBridge(m.coop);
  if (m) {
    let [p1, p2] = m.paddles, m1 = moodOf(m, 0), m2 = moodOf(m, 1);
    // Ponte pronta: as duas andam até o meio e se encontram (sem raquetes).
    const meet = theme === 'bridge' && m.coop && m.coop.won;
    if (meet) {
      if (meetOf !== m) { meetOf = m; meetT = 0; }
      meetT += dt;
      const k = ease(clamp(meetT / CONFIG.COOP.bridge.meetSecs, 0, 1));
      p1 = { ...p1, x: p1.x + (CX - 7 - p1.x) * k, y: p1.y + (NY - 8 - p1.y) * k, vx: 0, swing: 0, frozen: 0 };
      p2 = { ...p2, x: p2.x + (CX + 7 - p2.x) * k, y: p2.y + (NY + 8 - p2.y) * k, vx: 0, swing: 0, frozen: 0 };
      if (k < 1) m1 = m2 = 'walk';
    }
    drawCharacter(p2, m.keys[1], m2);
    if (!meet) drawPaddle(p2, m.keys[1]);
    drawBall(m);
    drawCharacter(p1, m.keys[0], m1);
    if (!meet) drawPaddle(p1, m.keys[0]);
    if (meet && meetT > CONFIG.COOP.bridge.meetSecs) {
      const hug = spr.anim('hug'), y = NY - 40 + Math.round(Math.sin(time * 3) * 2);
      if (hug) spr.drawAnim(g, hug, 0, CX, NY - 2);
      else drawHeart(CX, y, meetT < CONFIG.COOP.bridge.meetSecs + 0.15 ? 4 : 3);
    }
    if (CONFIG.DEBUG) drawHitboxes(m);
  }
  fx.draw(g, !dimA);
  fx.drawFlash(g);
  // Tela: fundo nas faixas + buffer escalado (com tremor e zoom da câmera).
  const cam = fx.camera();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const half = Math.round(canvas.height / 2);
  ctx.fillStyle = barTop;
  ctx.fillRect(0, 0, canvas.width, half);
  ctx.fillStyle = barBottom;
  ctx.fillRect(0, half, canvas.width, canvas.height - half);
  ctx.imageSmoothingEnabled = false;
  const s = view.scale * view.dpr;
  const sw = W / cam.zoom, sh = H / cam.zoom;
  const sx = clamp(cam.fx - sw / 2, 0, W - sw), sy = clamp(cam.fy - sh / 2, 0, H - sh);
  const blit = () => ctx.drawImage(buf, sx, sy, sw, sh,
    Math.round(view.ox * view.dpr + cam.dx * s), Math.round(view.oy * view.dpr + cam.dy * s), Math.round(W * s), Math.round(H * s));
  blit();
  // Vitória: escurecido aqui (e não no CSS) pro confete cair por cima dele.
  if (dimA) {
    ctx.globalAlpha = dimA;
    ctx.fillStyle = dimGrad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = 1;
    g.clearRect(0, 0, W, H);
    fx.drawConfetti(g);
    blit();
  }
}
