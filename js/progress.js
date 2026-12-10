// Progresso guardado no celular: corações (só crescem), páginas do álbum, recompensas e o que está em uso.
// Cada celular tem o seu (no online, as duas ganham juntas, cada uma no seu).
import { CONFIG } from './config.js';

const { REWARDS, ACHIEVEMENTS, COOP } = CONFIG;
const KEY = 'pingpow.progress';
const ITEMS = REWARDS.items;
// hearts · ach: { id: quando abriu } · got: recompensas que saíram do baú · use: em uso por tipo
// meta: metas cumpridas por desafio · read: cartas do jogo já lidas (índice) · chests: baús abertos
// cpu: vitórias por nível · duo: vitórias de cada personagem (2 Jogadoras e online) · seen: total já visto nas telas
// mi: missões já cumpridas por nível da Sintonia (o tempo acabou: a próxima tentativa começa na seguinte)
const blank = () => ({ hearts: 0, ach: {}, got: [], use: {}, meta: {}, read: [], chests: 0, cpu: {}, duo: {}, seen: { ach: 0, items: 0 }, mi: {} });
let P = load();
let notify = () => {}; // (tipo, dado): 'ach' (página nova) | 'item' (recompensa nova)

function load() {
  const p = blank();
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && typeof v === 'object' && !Array.isArray(v)) { // campo estragado ou de outro tipo volta pro padrão
      const out = { ...p, ...v };
      for (const k of Object.keys(p)) if (typeof out[k] !== typeof p[k] || Array.isArray(out[k]) !== Array.isArray(p[k]) || out[k] === null) out[k] = p[k];
      out.hearts = Math.max(0, Math.round(+out.hearts) || 0);
      return out;
    }
    p.hearts = +localStorage.getItem('pingpow.coop.hearts') || 0; // corações de antes da v0.9
  } catch { /* sem storage */ }
  return p;
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(P)); } catch { /* sem storage */ } }

export function onUnlock(fn) { notify = fn; }
export const hearts = () => P.hearts;

// ---------- Corações e recompensas ----------
export const itemOf = (id) => ITEMS.find((it) => it.id === id);
export const owns = (it) => !!it && (it.def || (it.at != null && P.hearts >= it.at) || P.got.includes(it.id));
export const ownedCount = () => ITEMS.filter((it) => !it.def && owns(it)).length;
export const extraCount = () => ITEMS.filter((it) => !it.def).length;

// Próxima recompensa que os corações liberam (null = todas liberadas).
export function nextItem() {
  return ITEMS.filter((it) => it.at != null && !owns(it)).sort((a, b) => a.at - b.at)[0] || null;
}

export function addHearts(n) {
  if (!(n > 0)) return;
  const before = P.hearts;
  P.hearts += Math.round(n);
  save();
  for (const it of ITEMS) if (it.at != null && it.at > before && it.at <= P.hearts && !P.got.includes(it.id)) notify('item', it);
  for (const [id, k] of [['hearts_100', 100], ['hearts_500', 500], ['hearts_1000', 1000]]) if (P.hearts >= k) achieve(id);
  checkCollection();
}

// Recompensa que saiu do baú. Retorna false se ela já estava liberada. quiet: sem o aviso (a tela do baú já mostra).
export function grant(id, quiet = false) {
  const it = itemOf(id);
  if (!it || owns(it)) return false;
  P.got.push(id);
  save();
  if (!quiet) notify('item', it);
  checkCollection();
  return true;
}

function checkCollection() { if (ownedCount() === extraCount()) achieve('collection'); }

// Em uso: a escolhida (se ainda estiver liberada) ou a padrão.
export function using(slot) {
  const it = itemOf(P.use[slot]);
  return it && it.slot === slot && owns(it) ? it.id : ITEMS.find((x) => x.slot === slot && x.def).id;
}
export function equip(id) {
  const it = itemOf(id);
  if (!owns(it)) return false;
  P.use[it.slot] = id;
  save();
  return true;
}

// ---------- Álbum ----------
export const achOf = (id) => ACHIEVEMENTS.find((a) => a.id === id);
export const hasAch = (id) => !!P.ach[id];
export const achAt = (id) => P.ach[id] || 0;
export const achCount = () => ACHIEVEMENTS.filter((a) => P.ach[a.id]).length;

// Abre uma página do álbum (uma vez só): avisa (menos com quiet) e dá corações. Retorna true se é nova.
export function achieve(id, quiet = false) {
  const a = achOf(id);
  if (!a || P.ach[id]) return false;
  P.ach[id] = Date.now();
  save();
  if (!quiet) notify('ach', a);
  addHearts(REWARDS.achHearts);
  return true;
}

// Telas abertas: o que já foi visto (pro pontinho de "novo" no menu).
export function unseen() { return { ach: achCount() > P.seen.ach, items: ownedCount() > P.seen.items }; }
export function markSeen(kind) { P.seen[kind] = kind === 'ach' ? achCount() : ownedCount(); save(); }

// ---------- Desafios e partidas ----------
export const metaDone = (kind) => P.meta[kind] || 0;
export function setMeta(kind, n) { if (n > metaDone(kind)) { P.meta[kind] = n; save(); } }

// Nossa Sintonia: missões já cumpridas no nível (só cresce, até completar o nível, que zera pra jogar de novo do começo).
export const missionAt = (level) => Math.max(0, Math.floor(+P.mi[level]) || 0);
export function setMission(level, n) { if (n > missionAt(level)) { P.mi[level] = n; save(); } }
export function clearMission(level) { if (P.mi[level]) { delete P.mi[level]; save(); } }

// Carta do jogo lida (índice em COOP.letters.cards). Todas lidas: página do álbum.
export function readCard(i) {
  if (i < 0 || P.read.includes(i)) return;
  P.read.push(i);
  save();
  if (COOP.letters.cards.every((_, k) => P.read.includes(k))) achieve('letters_all');
}

export function chestOpened() {
  P.chests++;
  save();
  achieve('chest_1');
  if (P.chests >= 10) achieve('chest_10');
}
export const chests = () => P.chests;

// Fim de partida competitiva. mode: 'cpu' | 'local' | 'online' · won: eu ganhei (CPU e online) · winnerKey: personagem que ganhou.
// Retorna os corações ganhos.
export function matchEnd(mode, level, won, winnerKey) {
  const R = REWARDS.match;
  if (mode === 'cpu' && won) { P.cpu[level] = (P.cpu[level] || 0) + 1; achieve('cpu_' + level); }
  if (mode !== 'cpu' && winnerKey) P.duo[winnerKey] = (P.duo[winnerKey] || 0) + 1;
  if (mode === 'local') achieve('duo');
  save();
  const h = mode === 'cpu' ? (won ? R.cpu[level] || 0 : R.cpuLost) : R[mode] || 0;
  addHearts(h);
  return h;
}
export const duo = () => ({ a: P.duo.a || 0, b: P.duo.b || 0 });
export const hasDuo = () => !!(P.duo.a || P.duo.b);

// Quem já jogava antes da v0.9: o que já tinham feito entra no álbum e nas metas, uma vez só e sem avisos.
// best: recordes guardados por desafio (sintonia = próximo nível liberado; rally = maior sequência).
export function retro(best) {
  if (P.retro) return;
  P.retro = 1;
  save();
  for (let i = 1; i < Math.min(best.sintonia, COOP.sintonia.levels.length + 1); i++) achieve('sintonia_' + i, true);
  if (best.bridge > 0) achieve('bridge', true);
  if (best.letters > 0) achieve('letter', true);
  const metas = COOP.rally.metas.filter((mt) => best.rally >= mt.n).length;
  if (metas) { setMeta('rally', metas); for (let i = 1; i <= metas; i++) achieve('rally_' + i, true); }
}

// Resetar progresso (botão no fim do álbum): apaga tudo o que o jogo guarda neste celular (progresso, recordes, cartas
// escritas, quem é você, volume, dicas), como se tivesse acabado de ser instalado. Quem chama recarrega a página.
// No modo DEV, só o progresso DEV (o de verdade fica intacto: o setItem/removeItem de lá já põe o "dev:").
export function wipe() {
  P = blank(); // se algo salvar antes de recarregar, salva vazio
  try {
    const ls = localStorage, dev = CONFIG.DEV ? 'dev:' : '', keys = [];
    for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k && k.startsWith(dev + 'pingpow.')) keys.push(k.slice(dev.length)); }
    for (const k of keys) ls.removeItem(k);
  } catch { /* sem storage */ }
}

// Só pros testes (?debug=1).
export const debugState = () => JSON.parse(JSON.stringify(P));

// Modo DEV (?dev=SENHA, progresso à parte): tudo liberado, sem avisos. As metas do "Não deixa cair!" ficam como
// estão (pra dar pra testar), e os níveis da Sintonia e a fase secreta abrem pelo recorde do desafio.
export function unlockAll() {
  P.hearts = Math.max(P.hearts, 999);
  for (const it of ITEMS) if (!it.def && !P.got.includes(it.id)) P.got.push(it.id);
  for (const a of ACHIEVEMENTS) if (!P.ach[a.id]) P.ach[a.id] = Date.now();
  P.seen = { ach: achCount(), items: ownedCount() };
  save();
  try { localStorage.setItem('pingpow.coop.best.sintonia', String(COOP.sintonia.levels.length + 1)); } catch { /* sem storage */ }
}
if (CONFIG.DEV_ALL) unlockAll();
