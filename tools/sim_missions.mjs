// Dificuldade da Nossa Sintonia com o código real do jogo (física, objetos, missões, tempo), sem render: duas CPUs
// "humanas" jogando juntas. Pra cada nível: a chance de cada missão sair dentro do tempo e quantas tentativas levam
// pra completar o nível (com as missões cumpridas salvas entre as tentativas, como no jogo).
// Uso: node tools/sim_missions.mjs [níveis, ex. 4,5] [partidas por medida] [human|casual]
// Referência (09/12, v0.9.11, nível 5 com 90 s por missão): casual ~70-75% por missão; antes (150 s pras 4 e voltando
// pra 1ª) o nível 5 fechava 1 vez em 40 mesmo com a "human".
globalThis.location = { search: '' };
const root = new URL('..', import.meta.url).href.replace(/\/$/, '');
const levels = (process.argv[2] || '3,4,5').split(',').map(Number), N = +process.argv[3] || 30, prof = process.argv[4] || 'casual';
const { CONFIG } = await import(root + '/js/config.js');
const { createMatch, updateMatch } = await import(root + '/js/match.js');
const { createAI, updateAI } = await import(root + '/js/ai.js');
// human: reage em 0,2 s, mira nos objetos 60% das vezes · casual: mais lenta, erra mais e mira menos
CONFIG.CPU.human = { speed: 1, errorPx: 8, delay: 0.2, aim: 0.6, aimMax: 0.55, miss: 0.06 };
CONFIG.CPU.casual = { speed: 0.9, errorPx: 11, delay: 0.25, aim: 0.4, aimMax: 0.5, miss: 0.09 };
const dt = CONFIG.PHYS.step, pw = { bar: [0, 0], stored: [null, null] };

// Uma partida a partir da missão mi: 'mission' (cumpriu a missão mi), 'win' (nível completo) ou 'time' (acabou o tempo).
function play(lvl, mi, stopAtMission) {
  const m = createMatch('local', ['a', 'b'], 'coop', 'sintonia', lvl, mi);
  const ais = [createAI(prof, 0), createAI(prof, 1)];
  let t = 0;
  while (t < 900) {
    for (const s of [0, 1]) updateAI(ais[s], m, pw, dt, () => {});
    updateMatch(m, dt); t += dt;
    for (const e of m.events) {
      if (e.type === 'levelup') return { end: 'win', t, mi: m.coop.mi };
      if (e.type === 'timeup') return { end: 'time', t, mi: m.coop.mi };
      if (e.type === 'mission' && stopAtMission) return { end: 'mission', t, mi: m.coop.mi };
    }
    m.events.length = 0;
  }
  return { end: 'stuck', t, mi: m.coop.mi };
}

const avg = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
for (const lvl of levels) {
  const lv = CONFIG.COOP.sintonia.levels[lvl - 1];
  const parts = [];
  for (let mi = 0; lv.missions && mi < lv.missions.length; mi++) {
    const r = Array.from({ length: N }, () => play(lvl, mi, true)), ok = r.filter((x) => x.end !== 'time' && x.end !== 'stuck');
    parts.push(`${lv.missions[mi].t} ${lv.missions[mi].n}: ${Math.round(100 * ok.length / N)}% (${avg(ok.map((x) => x.t)).toFixed(0)} s)`);
  }
  const tries = [], mins = [];
  for (let i = 0; i < N; i++) {
    let mi = 0, n = 0, T = 0;
    for (;;) {
      n++;
      const r = play(lvl, mi, false);
      T += r.t;
      if (r.end === 'win' || n >= 30) break;
      mi = r.mi;
    }
    tries.push(n); mins.push(T / 60);
  }
  console.log(`nível ${lvl} [${prof}] ${parts.join(' · ') || 'barra de pontos'} · tentativas pra completar: média ${avg(tries).toFixed(1)}`
    + `, de primeira ${tries.filter((x) => x === 1).length}/${N}, pior ${Math.max(...tries)} · ${avg(mins).toFixed(1)} min jogando`);
}
