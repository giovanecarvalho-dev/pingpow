// Ícones em pixel art, desenhados por código no estilo das personagens e dos objetos da mesa.
// Substituem os emojis da interface: rich(el, texto) troca cada emoji conhecido (EMOJI) e cada {{nome}} pelo ícone.
// Tamanho na tela: 1 pixel do ícone = 1 pixel do jogo (--px, calculado no render) × --k (2 em botões grandes e títulos).
import { CONFIG } from './config.js';

const { REWARDS, COLORS: C } = CONFIG;

// Paleta comum (cada ícone pode trocar cores no 2º item).
const PAL = {
  O: '#3b1d2e', o: '#6b1638', F: '#ff4f8b', P: '#ff9ec4', H: '#ffc2d6', W: '#fff6ea', w: '#ffffff',
  Y: '#ffd23f', y: '#fff6c2', N: '#c98a00', L: '#c77dff', l: '#e6d3ff', B: '#5b8ff0', b: '#9fe3ff',
  G: '#5fbf8f', g: '#3fae5a', R: '#ff3d2e', r: '#ff8a1f', K: '#2a1a2e', S: '#cfd6e6', s: '#8e96aa',
  T: '#b07040', D: '#c2569a', M: '#8e3a6e',
};

const HEART = ['.oo...oo.', 'oHFo.oFFo', 'oFFFoFFFo', 'oFFFFFFFo', '.oFFFFFo.', '..oFFFo..', '...oFo...', '....o....'];
const MEDAL = ['.FFF.LLL.', '..FFLLL..', '...FLL...', '..OOOOO..', '.OMMMMMO.', 'OMhMMMMMO', 'OMMMmMMMO', 'OMMmmmMMO',
  'OMMMmMMMO', '.OMMMMMO.', '..OOOOO..'];
const BALL = ['..OOOOO..', '.OyyyyyO.', 'OywyyyyyO', 'OyyyyyyyO', 'OyyyyyyyO', 'OyyyyyyyO', 'OyyyyyySO', '.OyyyySO.', '..OOOOO..'];

// nome: [linhas, cores trocadas]
export const ART = {
  heart: [HEART],
  heart_pink: [HEART, { F: '#ff9ec4', H: '#ffffff', o: '#8a2a5a' }],
  heart_purple: [HEART, { F: '#b07cff', H: '#e6d3ff', o: '#3b1d5e' }],
  heart_gold: [HEART, { F: '#ffd23f', H: '#fff6c2', o: '#8a5a00' }],
  heart_spark: [['........Y..', '.......YyY.', '.oo...ooY..', 'oHFo.oFFo..', 'oFFFoFFFo..', 'oFFFFFFFo..', '.oFFFFFo...',
    '..oFFFo....', '...oFo.....', '....o......']],
  heart_broken: [['.oo...oo.', 'oHFo.oFFo', 'oFFFoFFFo', 'oFFKFFFFo', '.oFFKFFo.', '..oKFFo..', '...oFo...', '....o....']],
  hearts2: [['.......o.o.', '......oPoPo', '......oPPPo', '.oo.oo.oPo.', 'oFFoFFo.o..', 'oFFFFFo....', '.oFFFo.....',
    '..oFo......', '...o.......']],
  envelope: [['OOOOOOOOOOOO', 'OPWWWWWWWWPO', 'OWPWWWWWWPWO', 'OWWPWWWWPWWO', 'OWWWPXXPWWWO', 'OWWWWXXWWWWO',
    'OWWWWWWWWWWO', 'OWWWWWWWWWWO', 'OOOOOOOOOOOO'], { O: '#5a1840', X: '#ff3d6e' }],
  envelope_heart: [['...oo.oo....', '..oFFoFFo...', '..oFFFFFo...', '...oFFFo....', '....oFo.....', '.....o......',
    'OOOOOOOOOOOO', 'OPWWWWWWWWPO', 'OWPWWWWWWPWO', 'OWWPPXXPPWWO', 'OWWWWWWWWWWO', 'OOOOOOOOOOOO'], { O: '#5a1840', X: '#ff3d6e' }],
  book: [['.OOOO.OOOO.', 'OWWWWOWWWWO', 'OWKKWOWKKWO', 'OWWWWOWWWWO', 'OWKKWOWKKWO', 'OWWWWOWWWWO', 'OPPPPOPPPPO',
    '.OOOOOOOOO.'], { K: '#d6a0c0', P: '#ff7aa8' }],
  books: [['OOO........', 'OPO.OOO....', 'OPO.OLO.OOO', 'OyO.OLO.OGO', 'OPO.OyO.OGO', 'OPO.OLO.OyO', 'OPO.OLO.OGO',
    'OPO.OLO.OGO', 'OOOOOOOOOOO'], { P: '#ff7aa8' }],
  lock: [['..SSSSS..', '.SS...SS.', '.S.....S.', '.S.....S.', 'OOOOOOOOO', 'OyYYYYYYO', 'OYYYKYYYO', 'OYYYKYYYO',
    'OYYYYYYYO', 'OOOOOOOOO']],
  chest: [['.OOOOOOOOOO.', 'OPPPPYYPPPPO', 'OPLPPYYPPLPO', 'OOOOOYYOOOOO', 'OPPPYOOYPPPO', 'OPPPYOWYPPPO',
    'OPPPYYYYPPPO', 'OPPPPYYPPPPO', 'ODDDDDDDDDDO', 'OOOOOOOOOOOO'], { P: '#c2569a', L: '#e58cc0', D: '#8e3a6e', W: '#fff6c2' }],
  star: [['.....O.....', '....OYO....', '....OYO....', 'OOOOYWYOOOO', '.OYYYYYYYO.', '..OYYYYYO..', '..OYYOYYO..',
    '.OYYO.OYYO.', '.OYO...OYO.', '.OO.....OO.'], { O: '#8a5a00', W: '#fff6c2' }],
  sparkle: [['.......Y.', '...Y..YyY', '...Y...Y.', '..YyY....', 'YYyyyYY..', '..YyY....', '...Y...Y.', '...Y..YyY', '.......Y.']],
  bridge: [['.....F.F.....', '....FFFFF....', '.....FFF.....', '......F......', 'l.l.l.l.l.l.l', 'lllllllllllll',
    'OOOOOOOOOOOOO', 'OLLLLLLLLLLLO', 'OLLOOOOOOOLLO', 'OLO.......OLO', 'OO.........OO', 'bBbBbBbBbBbBb']],
  speaker: [['....OO.....', '...OWO...W.', 'OOOWWO.W..W', 'OWWWWO..W.W', 'OWWWWO..W.W', 'OWWWWO..W.W', 'OOOWWO.W..W',
    '...OWO...W.', '....OO.....']],
  speaker_mute: [['....OO.....', '...OWO.....', 'OOOWWOP...P', 'OWWWWO.P.P.', 'OWWWWO..P..', 'OWWWWO.P.P.', 'OOOWWOP...P',
    '...OWO.....', '....OO.....']],
  pause: [['OOOO.OOOO', 'OWWO.OWWO', 'OWWO.OWWO', 'OWWO.OWWO', 'OWWO.OWWO', 'OWWO.OWWO', 'OWWO.OWWO', 'OWWO.OWWO', 'OOOO.OOOO']],
  paddle: [['...OOOO.....', '..OFFFFO....', '.OFHFFFFO...', '.OFFFFFFO...', '.OFFFFFFO.O.', '..OFFFFO.OwO', '...OOOO...O.',
    '...OTO......', '..OTO.......', '.OTO........', '.OO.........']],
  globe: [['..OOOOO..', '.OBBGBBO.', 'OBGGGBBBO', 'OBBGGBGBO', 'OBBBBGGBO', 'OBGBBGGBO', 'OBGGBBBBO', '.OBBBBBO.', '..OOOOO..']],
  crown: [['Y....Y....Y', 'OY..OYO..YO', 'OYO.OYO.OYO', 'OYYOYYYOYYO', 'OYYYYFYYYYO', 'OYYYFFFYYYO', 'OyYYYFYYYYO', 'OOOOOOOOOOO']],
  phone: [['OOOOOOO', 'OKKKKKO', 'OKbbbKO', 'OKbbbKO', 'OKbbbKO', 'OKbbbKO', 'OKbbbKO', 'OKbbbKO', 'OKKKKKO', 'OKKwKKO', 'OOOOOOO'],
    { K: '#7b6bb0' }],
  party: [['......Y.P', '..L......', '.....P.Y.', '....OO...', '...OYPO.L', '..OPYYO..', '.OYYPO...', 'OYPOO....', 'OOO......']],
  fire: [['....r....', '...rRr...', '..rRRr.r.', '.rRRYRrRr', '.rRYYRRRr', 'rRYYyYRRr', 'rRYyyyYRr', 'rRYyyyYRr', '.rRYYYRr.', '..rrrrr..']],
  curve: [['..LLLLL..', '.L.....L.', 'L..PPP..L', 'L.P...P.L', 'L.P.L.P.L', 'L.P..LP.L', 'L..P...L.', '.L..PP...', '..LL.....'],
    { P: '#ff7ad9' }],
  ice: [['....W....', '.W..W..W.', '..W.W.W..', '...BWB...', 'WWWWBWWWW', '...BWB...', '..W.W.W..', '.W..W..W.', '....W....'],
    { W: '#e6f7ff', B: '#5bc0ff' }],
  medal_bronze: [MEDAL, { M: '#d08a4a', m: '#a0602a', h: '#f3c08a' }],
  medal_silver: [MEDAL, { M: '#cfd6e6', m: '#8e96aa', h: '#ffffff' }],
  medal_gold: [MEDAL, { M: '#ffd23f', m: '#c98a00', h: '#fff6c2' }],
  cup: [['..P..P.....', '...P..P....', '..P..P.....', 'OOOOOOOO...', 'OWWWWWWOOO.', 'OWWFWWWO.O.', 'OWWWWWWOOO.', '.OWWWWO....', '..OOOO.....']],
  headphones: [['...LLLLL...', '..L.....L..', '.L.......L.', '.L.......L.', 'OPO.....OPO', 'OPPO...OPPO', 'OPPO...OPPO', 'OPPO...OPPO', '.OO.....OO.']],
  whisper: [['.OOOOOOOOO.', 'OWWWWWWWWWO', 'OWWWFWFWWWO', 'OWWFFFFFWWO', 'OWWWFFFWWWO', 'OWWWWFWWWWO', 'OWWWWWWWWWO', '.OWOOOOOOO.', '.OO........']],
  chain: [['.FFFFF.....', 'F.....F....', 'F....LLLLL.', 'F...L.F...L', '.FFFFF....L', '....L.....L', '.....LLLLL.']],
  infinity: [['.FFF...LLL.', 'F...F.L...L', 'F....F....L', 'F...L.F...L', '.FFF...LLL.']],
  diamond: [['..OOOOOOO..', '.ObbBbbBbO.', 'OBbbBBBbbBO', 'OOOOOOOOOOO', '.ObBbbbBbO.', '..ObBbBbO..', '...ObBbO...', '....ObO....', '.....O.....'],
    { O: '#2b3a8f' }],
  stopwatch: [['...SSS...', '....S....', '..OOOOO..', '.OWWWWWO.', 'OWWWKWWWO', 'OWWWKWWWO', 'OWWWKKWWO', 'OWWWWWWWO', '.OWWWWWO.', '..OOOOO..']],
  puff: [['..SSS....', '.SwwwS.S.', 'SwwwwwSwS', '.SSSSSSS.']],
  pen: [['.......OO', '......OFO', '.....OYOO', '....OYYO.', '...OYYO..', '..OYYO...', '.OwYO....', '.OKO.....', 'OO.......']],
  share: [['....W....', '...WWW...', '..W.W.W..', '....W....', '....W....', 'OO..W..OO', 'OL.....LO', 'OL.....LO', 'OLLLLLLLO', 'OOOOOOOOO']],
  cry: [['..OOOOO..', '.OYYYYYO.', 'OYYYYYYYO', 'OYKYYYKYO', 'ObbYYYYYO', 'OYYYYYYYO', 'OYYKKKYYO', '.OKYYYKO.', '..OOOOO..']],
  burst: [['....Y....', '.Y..Y..Y.', '..YYrYY..', '..YrRrY..', 'YYrRyRrYY', '..YrRrY..', '..YYrYY..', '.Y..Y..Y.', '....Y....']],
  note: [['...PP..', '...P.P.', '...P..P', '...P...', '...P...', '.PPP...', 'PPPP...', 'PPPP...', '.PP....']],
  notes: [['...PPPPPPP.', '...P.....P.', '...P.....P.', '...P.....P.', '...P.....P.', '.PPP...PPP.', 'PPPP..PPPP.', 'PPPP..PPPP.', '.PP....PP..']],
  flower: [['..O.O.O..', '.OPOPOPO.', '.OPPPPPO.', '.OPLPPPO.', '.OPPPPPO.', '..OPPPO..', '...OOO...', '....G....', '.GG.G.GG.',
    '..GGGGG..', '....G....', '....G....'], { O: '#7a1240', P: '#ff4f8b', L: '#ffc2d6', G: '#3fae5a' }],
  plane: [['..........OO', '........OOWO', '......OOWWO.', '....OOWWWWO.', '..OOWWWWWO..', 'OOWWWWWWO...', '..OOBBWWO...',
    '....OBBO....', '.....OO.....'], { O: '#3a2b6b', W: '#ffffff', B: '#c8d4ff' }],
  check: [['......G', '.....GG', 'G...GG.', 'GG.GG..', '.GGG...', '..G....'], { G: '#7ee0a8' }],
  close: [['P.....P', '.P...P.', '..P.P..', '...P...', '..P.P..', '.P...P.', 'P.....P'], { P: '#ffb3d9' }],
  ball: [BALL],
  ball_heart: [HEART],
  ball_gold: [['..NNNNN..', '.NYYYYYN.', 'NYyyYYYYN', 'NYyYYYYYN', 'NYYYYYYYN', 'NYYYYYYYN', 'NYYYYYYNN', '.NYYYYNN.', '..NNNNN..']],
  ball_pearl: [['..ddddd..', '.dwweeed.', 'dwweePeed', 'dweeeeeed', 'deeeeeeed', 'deeeeeedd', 'deeeeeddd', '.deeeddd.', '..ddddd..'],
    { d: '#b9a3d9', e: '#f6eefc', P: '#ffc2e6' }],
  ball_star: [['....O....', '...OYO...', 'OOOOYOOOO', 'OYYYWYYYO', '.OYYYYYO.', '..OYYYO..', '.OYYOYYO.', '.OYO.OYO.', '.OO...OO.'],
    { O: '#8a5a00', W: '#fff6c2' }],
};

// Emojis dos textos → ícone (sem o seletor de variação U+FE0F).
export const EMOJI = {
  '❤': 'heart', '💗': 'heart_pink', '💜': 'heart_purple', '💝': 'heart_gold', '💖': 'heart_spark', '💘': 'heart_spark',
  '💔': 'heart_broken', '💕': 'hearts2', '💞': 'hearts2', '💌': 'envelope', '📬': 'envelope_heart', '📖': 'book', '📚': 'books',
  '🔒': 'lock', '🎁': 'chest', '⭐': 'star', '🌟': 'star', '✨': 'sparkle', '💫': 'sparkle', '🌉': 'bridge',
  '🔊': 'speaker', '🔇': 'speaker_mute', '⏸': 'pause', '🏓': 'paddle', '🌐': 'globe', '👑': 'crown', '📱': 'phone',
  '🎉': 'party', '🔥': 'fire', '🌀': 'curve', '❄': 'ice', '🥉': 'medal_bronze', '🥈': 'medal_silver', '🥇': 'medal_gold',
  '🏆': 'medal_gold', '☕': 'cup', '🎧': 'headphones', '🤫': 'whisper', '🔗': 'chain', '♾': 'infinity', '💎': 'diamond',
  '⏱': 'stopwatch', '💨': 'puff', '✍': 'pen', '📤': 'share', '😢': 'cry', '💥': 'burst', '🎵': 'note', '🎶': 'notes',
  '🌷': 'flower', '✈': 'plane', '✓': 'check', '✕': 'close', '⚪': 'ball',
};

// Algarismo 3×5 (metas do "Não deixa cair!": bolinha com o número da meta).
const DIGITS = { 1: ['.Y.', 'YY.', '.Y.', '.Y.', 'YYY'], 2: ['YY.', '..Y', '.Y.', 'Y..', 'YYY'], 3: ['YY.', '..Y', '.Y.', '..Y', 'YY.'],
  4: ['Y.Y', 'Y.Y', 'YYY', '..Y', '..Y'], 5: ['YYY', 'Y..', 'YY.', '..Y', 'YY.'] };

export const hasIcon = (name) => !!ART[name] || /^meta[1-5]$/.test(name) || (/^item:/.test(name) && !!REWARDS.items.find((it) => 'item:' + it.id === name));

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c.getContext('2d'); }
function paint(g, rows, map = {}, ox = 0, oy = 0) {
  rows.forEach((row, y) => [...row].forEach((k, x) => {
    const col = map[k] || PAL[k];
    if (k !== '.' && col) { g.fillStyle = col; g.fillRect(ox + x, oy + y, 1, 1); }
  }));
}
function fromArt(rows, map) { const g = canvas(rows[0].length, rows.length); paint(g, rows, map); return g.canvas; }

// Prévias das recompensas: a bolinha como no jogo, uma mesinha com o piso, ou as partículas do efeito.
const BALL_ART = { classic: 'ball', heart: 'ball_heart', gold: 'ball_gold', pearl: 'ball_pearl', star: 'ball_star' };
const MINI_HEART = [[1, 0], [3, 0], [0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [1, 2], [2, 2], [3, 2], [2, 3]];
const MINI_STAR = [[2, 0], [1, 1], [2, 1], [3, 1], [0, 2], [1, 2], [2, 2], [3, 2], [4, 2], [1, 3], [2, 3], [3, 3], [1, 4], [3, 4]]; // a mesma estrelinha do efeito no jogo (fx.js)
function itemArt(it) {
  if (it.slot === 'ball') return fromArt(...ART[BALL_ART[it.id]]);
  if (it.slot === 'music') return fromArt(...ART[it.id === 'box' ? 'notes' : 'note']);
  if (it.slot === 'table') {
    // a mesa em pé, como no jogo: piso com o desenho, bordas, linha do meio, rede e a frente da mesa
    const L = { ...C, ...(REWARDS.tables[it.id] || {}) }, g = canvas(13, 17);
    g.fillStyle = L.floor; g.fillRect(0, 0, 13, 17);
    g.fillStyle = L.floor2;
    for (const [x, y] of [[0, 1], [12, 3], [0, 12], [12, 14], [1, 7], [11, 10]]) g.fillRect(x, y, 1, 1);
    g.fillStyle = L.line; g.fillRect(2, 1, 9, 14);
    g.fillStyle = L.table; g.fillRect(3, 2, 7, 12);
    g.fillStyle = L.tableLight; g.fillRect(3, 2, 7, 1);
    g.fillStyle = L.line; g.fillRect(6, 2, 1, 12);
    g.fillStyle = L.tableDark; g.fillRect(2, 15, 9, 1);
    g.fillStyle = L.net || C.net; g.fillRect(1, 7, 11, 1);
    g.fillStyle = '#cfd3e0'; g.fillRect(0, 7, 1, 1); g.fillRect(12, 7, 1, 1);
    g.fillStyle = C.ball; g.fillRect(4, 10, 1, 1); // bolinha
    return g.canvas;
  }
  // efeito da rebatida: três partículas
  const g = canvas(13, 10);
  const put = (shape, x, y, col) => {
    g.fillStyle = col;
    if (shape === 'heart') for (const [dx, dy] of MINI_HEART) g.fillRect(x + dx, y + dy, 1, 1);
    else if (shape === 'star') for (const [dx, dy] of MINI_STAR) g.fillRect(x + dx, y + dy, 1, 1);
    else if (shape === 'spark') { g.fillRect(x, y + 2, 5, 1); g.fillRect(x + 2, y, 1, 5); }
    else { g.fillRect(x, y, 2, 1); g.fillRect(x + 3, y + 2, 1, 2); } // pétalas
  };
  const sets = { hearts: ['heart', ['#ff4f8b', '#ff9ec4', '#ffc2d6']], stars: ['star', ['#ffd23f', '#fff6c2', '#ffd23f']],
    petals: ['petal', ['#ff9ec4', '#ff7aa8', '#ffc2d6']], sparkle: ['spark', ['#ffffff', '#b5ecff', '#ffb3d9']] };
  const [shape, cols] = sets[it.id] || sets.hearts;
  put(shape, 0, 5, cols[0]); put(shape, 7, 0, cols[1]); put(shape, 8, 6, cols[2]);
  return g.canvas;
}

function build(name) {
  if (name.startsWith('item:')) return itemArt(REWARDS.items.find((it) => it.id === name.slice(5)));
  const meta = /^meta([1-5])$/.exec(name);
  if (meta) { // bolinha + número com contorno
    const g = canvas(13, 12);
    paint(g, BALL);
    const d = DIGITS[meta[1]];
    g.fillStyle = PAL.O; g.fillRect(8, 5, 5, 7);
    paint(g, d, { Y: PAL.Y }, 9, 6);
    return g.canvas;
  }
  return fromArt(...ART[name]);
}

const urls = new Map(), sizes = new Map();
function art(name) {
  if (!urls.has(name)) { const c = build(name); urls.set(name, c.toDataURL()); sizes.set(name, [c.width, c.height]); }
  return [urls.get(name), sizes.get(name)];
}

// <img> do ícone (k: multiplicador do pixel; sem k, o CSS escolhe pelo lugar: 1 no texto, 2 em botões grandes).
export function iconEl(name, k) {
  const [src, [w, h]] = art(hasIcon(name) ? name : 'heart');
  const img = new Image();
  img.src = src; img.alt = ''; img.className = 'pi'; img.draggable = false;
  img.style.setProperty('--w', w); img.style.setProperty('--h', h);
  if (k) img.style.setProperty('--k', k);
  return img;
}

// Escreve o texto no elemento trocando emojis e {{nome}} por ícones. Só refaz se o texto mudou (o HUD chama todo quadro).
const KEYS = Object.keys(EMOJI).sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const SPLIT = new RegExp(`(\\{\\{[\\w:-]+\\}\\}|${KEYS.join('|')})`, 'u');
export function rich(el, text) {
  text = String(text ?? '');
  if (el.__rich === text) return;
  el.__rich = text;
  const parts = text.replace(/️/g, '').split(SPLIT);
  el.replaceChildren(...parts.filter((p) => p !== '').map((p) => {
    const tok = /^\{\{([\w:-]+)\}\}$/.exec(p);
    if (tok) return iconEl(tok[1]);
    if (EMOJI[p]) return iconEl(EMOJI[p]);
    return document.createTextNode(p);
  }));
}
