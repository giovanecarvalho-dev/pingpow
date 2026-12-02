// Confere os ícones em pixel art (js/icons.js): linhas do mesmo tamanho em cada desenho e nenhum emoji
// dos textos do config sem ícone (sobraria emoji na interface). O tools/test.py roda isto.
// Uso: node tools/check_icons.mjs
globalThis.location = { search: '' };
const root = new URL('..', import.meta.url).href.replace(/\/$/, '');
const { CONFIG } = await import(root + '/js/config.js');
const { ART, EMOJI, hasIcon } = await import(root + '/js/icons.js');
const probs = [];
for (const [name, [rows]] of Object.entries(ART)) {
  if (rows.some((r) => r.length !== rows[0].length)) probs.push(`desenho ${name}: linhas com tamanhos diferentes`);
}
for (const [k, name] of Object.entries(EMOJI)) if (!hasIcon(name)) probs.push(`emoji ${k} → ${name}: ícone não existe`);
const EMO = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{2B55}\u{23E9}-\u{23FF}\u{2713}\u{2715}\u{267E}\u{231A}-\u{231B}]/gu;
const skip = new Set(['shareText']); // vai pro WhatsApp, não aparece no jogo
function scan(v, path) {
  if (typeof v === 'string') {
    for (const e of v.replace(/️/g, '').match(EMO) || []) if (!EMOJI[e]) probs.push(`${path}: emoji ${e} sem ícone`);
  } else if (Array.isArray(v)) v.forEach((x, i) => scan(x, `${path}[${i}]`));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!skip.has(k)) scan(x, `${path}.${k}`);
}
scan(CONFIG, 'CONFIG');
for (const a of CONFIG.ACHIEVEMENTS) if (!hasIcon(a.icon)) probs.push(`álbum ${a.id}: ícone ${a.icon} não existe`);
for (const it of CONFIG.REWARDS.items) if (!hasIcon('item:' + it.id)) probs.push(`recompensa ${it.id} sem prévia`);
for (const p of probs) console.log('problema:', p);
console.log(probs.length ? `${probs.length} problema(s)` : `ícones ok (${Object.keys(ART).length} desenhos, ${Object.keys(EMOJI).length} emojis)`);
process.exit(probs.length ? 1 : 0);
