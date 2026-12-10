// Todos os valores ajustáveis do jogo ficam aqui.
const Q = new URLSearchParams(location.search);
const DEBUG = Q.get('debug') === '1';

// Modo DEV, pra testar tudo (também no celular): ?dev=SENHA libera tudo (corações, recompensas, álbum, níveis e
// fase secreta) num progresso à parte: o de verdade do aparelho fica intacto. ?dev=SENHA&zero=1 apaga o progresso
// DEV e começa do zero (pra ver as coisas liberando). Combina com &debug=1. O repo é público: a senha só evita
// que alguém caia nele sem querer.
const DEV_PASS = 'pingdev';
const DEV = Q.get('dev') === DEV_PASS;
if (DEV) {
  try {
    const S = Storage.prototype, pre = 'dev:', ls = window.localStorage;
    if (Q.get('zero') === '1') for (let i = ls.length - 1; i >= 0; i--) { const k = ls.key(i); if (k && k.startsWith(pre)) ls.removeItem(k); }
    for (const f of ['getItem', 'setItem', 'removeItem']) {
      const o = S[f];
      S[f] = function (k, ...a) { return o.call(this, this === ls ? pre + k : k, ...a); };
    }
  } catch { /* sem storage */ }
}

export const CONFIG = {
  VERSION: '0.9.11',
  VERSION_LABEL: 'v0.9 Recompensas',
  TITLE: 'PING POW!', // nome provisório, a cliente pode trocar
  DEBUG,
  DEV, DEV_ALL: DEV && Q.get('zero') !== '1', // modo DEV (ver acima) · DEV_ALL: libera tudo ao abrir
  OFFLINE: true, // service worker (cache offline + atualização). Emergência: false + tools/sw-kill.js no lugar do sw.js
  FONT: 'Jersey 15', // textos no canvas ("POW!"); no CSS, ver @font-face. Grade de 27 px por em.
  // color: raquete, placar e HUD. O resto é a aparência das personagens provisórias (desenho por código),
  // tirada das fotos de referência: cabelo (e reflexo), pele, roupa, batom e detalhes.
  PLAYERS: {
    a: { name: 'Lari', color: '#ff5d8f',
         hair: '#3a1f16', hairHi: '#7a3a22', skin: '#f3cdb4', eyes: '#4a2a1a', lips: '#e24f7c',
         top: '#e2384e', top2: '#fff4f4', stripes: true, tank: true, legs: '#34406e' }, // blusa de alcinha listrada
    b: { name: 'Camzz', color: '#4cc9f0',
         hair: '#16121c', hairHi: '#3b3248', skin: '#dcac86', eyes: '#2a1a14', lips: '#c4566a',
         top: '#f1eee6', top2: '#d6d0c4', legs: '#26242c', necklace: true, wavy: true,
         tattoo: true }, // camiseta branca, calça preta, colar e tatuagem de onça com flores no ombro esquerdo
  },
  WIN_MESSAGE: '{nome} venceu! 💖',
  REUNION_MESSAGE: 'Nenhuma distância separa a gente. 💖', // frase do reencontro ("Distância não separa"): a cliente pode trocar
  RULES: {
    pointsToWin: DEBUG ? 3 : 7, winBy: 2, maxPoints: DEBUG ? 4 : 8, serveEvery: 2, // 7 vence; 6x6 → 2 de vantagem, mas 8 fecha (máx. 8x7)
    serveDelay: 1, serveMaxDeg: 20, pointPause: 0.8,
    finalPause: 1.8, // pausa depois do ponto que fecha a partida (comemoração)
  },
  // px lógicos/s. Saque cruza a mesa em ~1,2 s (com 170 eram ~2 s: "bola lenta" na validação).
  // Teto do smash = 600 × 1,3 = 780 → 3,25 px por passo de 1/240 s, menos que o raio: não atravessa a raquete.
  BALL:   { radius: 4, startSpeed: 300, speedUp: 1.05, maxSpeed: 600, minVyFrac: 0.35 },
  // maxSpeed: CPU (× o speed do nível), referência do congelar e teto do efeito que a raquete passa pra bola.
  // touchSpeed: raquete de quem joga com o dedo (com 520 ela ficava ~0,2 s atrás do dedo; 02/12).
  PADDLE: { w: 40, h: 6, maxSpeed: 520, touchSpeed: 1100, maxBounceDeg: 60, spin: 0.15,
            gap: 20,        // distância da raquete até a ponta da mesa
            outMargin: 26 }, // quanto a bola passa da raquete até virar ponto
  POWERS: { hitsToFill: 5, smashMult: 1.8, smashCapMult: 1.3,
            curveAccel: 220, freezeFactor: 0.35, freezeSecs: 2 },
  CPU: {
    // aim: chance de mirar longe da adversária · aimMax: quanto da ponta da raquete ela arrisca usar
    // miss: chance de "vacilo" por jogada (calcula errado e perde a bola, como gente)
    easy:   { speed: 0.55, errorPx: 18, delay: 0.25, aim: 0.15, aimMax: 0.35, miss: 0.14 },
    normal: { speed: 0.75, errorPx: 10, delay: 0.15, aim: 0.55, aimMax: 0.6,  miss: 0.07 },
    hard:   { speed: 0.95, errorPx: 4,  delay: 0.08, aim: 0.9,  aimMax: 0.8,  miss: 0.025 },
    powerDelay: [0.5, 2],  // s até usar o poder recebido
    returnSpeed: 0.35,     // fração da velocidade ao voltar pro centro
    errorSpeedExp: 2.2,    // erro × (velocidade/inicial)^exp — bola rápida engana mais (2,2 mantém o erro na velocidade máxima de antes)
    rubber: 0.12,          // erro ±12% por ponto de vantagem (até 3): partidas mais disputadas
    demoLevel: 'easy',     // CPU × CPU no fundo do menu
    coop: { speed: 0.95, errorPx: 5, delay: 0.08, aim: 0.9, aimMax: 0.7, miss: 0.02 }, // testes do Modo Conexão: mira nos objetos da mesa
  },
  // Modo Conexão (cooperativo): as duas contra o jogo. Sem poderes e sem ponto contra a outra:
  // a bola que cai zera a sequência e sai de novo (saca quem deixou cair).
  COOP: {
    dropPause: 1.2, // s depois que a bola cai, antes do saque
    rally: {        // "Não deixa cair!"
      ball: { start: 220, up: 1.02, max: 560 }, // px/s: começa lenta e acelera 2% por rebatida
      heartEvery: 5,                             // um coração aparece na mesa a cada N rebatidas
      bonusEvery: 20, bonusHearts: 5,            // bônus a cada N rebatidas: +N corações
      maxTableHearts: 24,                        // corações desenhados na mesa ao mesmo tempo
      // Metas (02/12): N rebatidas seguidas fecham a meta e liberam a próxima. Depois da última, modo livre (recorde).
      metas: [{ n: 10, hearts: 5 }, { n: 20, hearts: 10 }, { n: 30, hearts: 15 }, { n: 40, hearts: 20 }, { n: 50, hearts: 30 }],
    },
    letters: {      // "Cartas que atravessam a distância"
      ball: { start: 210, up: 1.015, max: 420 },
      radius: 14,     // a bola abre o envelope se o centro dela passar a menos disso do centro dele (px)
      afterCard: 0.8, // s depois de fechar a carta, antes do saque
      hearts: 1,      // corações por carta aberta
      perRound: 3, roundHearts: 5, // rodada: N cartas abertas entregam o "correio" (+N corações)
      maxLen: 140, maxCards: 40, // cartas escritas no jogo (ficam só no celular)
      // Perguntas da cliente. Mensagem íntima não vai aqui (o repositório é público): escrevam em "Nossas cartas".
      cards: [
        'Uma coisa que amo em você...',
        'Uma lembrança nossa que guardo com carinho...',
        'Um lugar que ainda quero conhecer com você...',
        'O que eu mais gosto quando estamos juntas...',
        'Uma coisa que quero fazer no nosso próximo encontro...',
      ],
    },
    sintonia: {     // "Nossa Sintonia": objetos na mesa enchem a barra; barra cheia = nível completo
      ball: { start: 200, up: 1.015, max: 420 }, // cada nível tem a sua (levels[].ball)
      // ❤️ carinho · 🌷 cuidado · ⭐ sonhos juntas · 💌 saudade (abre uma carta) · ✈️ distância (bônus)
      points: { heart: 10, flower: 15, star: 20, letter: 0, plane: 30 },
      respawn: 1.2,     // s pra aparecer outro objeto depois de pegar um
      maxLetters: 2,    // cartas por nível
      levelHearts: 10,  // corações ao completar um nível
      missionBias: 3,   // missão que pede um tipo (corações, estrelas): ele aparece N× mais na mesa
      // goal: pontos pra encher a barra · objs: objetos na mesa · radius: distância pra pegar (px; uma ou por tipo)
      // lock: rebatidas seguidas pra abrir cada tipo · move: quanto o objeto anda pros lados (px)
      // assist: cada objeto é de uma (uma prepara, a outra acerta) · obstacles: caixinhas que rebatem a bola
      // time: segundos pra cada missão (acabou, tenta de novo a partir dela: as cumpridas ficam salvas no celular)
      // missions: objetivos no lugar da barra de pontos
      //   hearts: n corações sem deixar cair · stars: n estrelas de cada uma · alternate: n objetos alternando
      //   quem pega · streak: pegar um objeto depois de n rebatidas seguidas
      // 09/12 (cliente presa no nível 5): eram 150 s pras 4 missões e o tempo esgotado voltava pra 1ª. Com CPUs
      // "humanas" o nível 5 fechava 1 vez em 40; agora cada missão tem o seu tempo e fica salva.
      levels: [
        { name: 'Primeiros encontros', goal: 70, objs: 3, radius: 16, ball: { start: 190, up: 1.01, max: 330 },
          kinds: { heart: 5, flower: 3, star: 2, letter: 1 }, lock: { star: 3 } },
        { name: 'Sintonia', goal: 110, objs: 4, radius: 13, move: 26, ball: { start: 205, up: 1.015, max: 400 },
          kinds: { heart: 4, flower: 3, star: 3, letter: 1, plane: 1 }, lock: { heart: 3, flower: 3, star: 5, plane: 5, letter: 3 } },
        // Alvos da "Uma só missão": grande 10, médio 20, pequeno 30, especial 50.
        { name: 'Cumplicidade', objs: 4, assist: true, ball: { start: 215, up: 1.015, max: 440 },
          radius: { heart: 16, flower: 13, star: 10, plane: 12, letter: 14 }, points: { heart: 10, flower: 20, star: 30, plane: 50, letter: 0 },
          kinds: { heart: 4, flower: 3, star: 3, letter: 1, plane: 1 }, lock: { plane: 4 },
          missions: [{ t: 'hearts', n: 3 }, { t: 'stars', n: 2 }] },
        { name: 'Conexão', objs: 4, move: 20, obstacles: 1, time: 75, ball: { start: 225, up: 1.015, max: 470 },
          radius: { heart: 14, flower: 12, star: 10, plane: 11, letter: 13 }, points: { heart: 10, flower: 20, star: 30, plane: 50, letter: 0 },
          kinds: { heart: 4, flower: 3, star: 3, letter: 1, plane: 1 }, lock: { star: 3, plane: 5 },
          missions: [{ t: 'alternate', n: 5 }, { t: 'streak', n: 6 }] },
        { name: 'Para sempre', objs: 5, assist: true, move: 24, obstacles: 2, time: 90, ball: { start: 235, up: 1.015, max: 480 },
          radius: { heart: 14, flower: 12, star: 12, plane: 11, letter: 13 }, points: { heart: 10, flower: 20, star: 30, plane: 50, letter: 0 },
          kinds: { heart: 4, flower: 3, star: 3, letter: 1, plane: 1 }, lock: { flower: 3, star: 3, plane: 6 },
          missions: [{ t: 'hearts', n: 3 }, { t: 'stars', n: 2 }, { t: 'alternate', n: 5 }, { t: 'streak', n: 6 }] },
      ],
    },
    bridge: {       // "Distância não separa": fase secreta, abre depois do nível 5 da Sintonia
      ball: { start: 215, up: 1.015, max: 460 },
      goal: 40,                 // pedaços de ponte pra completar
      perHit: 1, streakBonus: 0.1, maxMult: 3, // cada rebatida constrói 1 + 10% da sequência (no máximo 3): sequência maior, ponte mais rápida
      time: 100,                // segundos pra construir
      planks: 10,               // tábuas desenhadas (metade sai de cada cidade e elas se encontram no meio)
      meetSecs: 3,              // as duas andando até o meio da ponte, antes da frase
      hearts: 20,               // corações ao completar
    },
  },
  // Baús com missão surpresa (Modo Conexão, menos na fase secreta): aparecem na mesa de tempos em tempos.
  // Missão "seguidas": abre com N rebatidas seguidas · "rápida": abre na hora, mas some em quickSecs.
  // Dentro: corações, uma recompensa (as `chest` só saem daqui) ou uma carta escrita por elas.
  CHEST: {
    kinds: ['rally', 'letters', 'sintonia'],
    first: [20, 35], every: [35, 60], // s de bola em jogo até o 1º baú e entre os baús
    max: 3,                           // baús por partida
    streak: [5, 10],                  // rebatidas seguidas pra abrir (sorteado)
    quick: 0.35, quickSecs: 15,       // chance da missão rápida e quanto tempo o baú fica
    radius: 14,
    hearts: [10, 15, 20], item: 0.45, card: 0.2, // chances: recompensa nova · carta delas (o resto é corações)
  },
  // Recompensas (02/12, pedido da cliente: "corações pra desbloquear itens especiais"). Os corações só crescem:
  // cada recompensa abre quando o total chega no `at`. As com `chest` só saem dos baús ("só jogando juntas").
  REWARDS: {
    achHearts: 5, // corações por página nova do álbum
    match: { cpu: { easy: 3, normal: 6, hard: 10 }, cpuLost: 1, local: 3, online: 5 }, // corações por partida competitiva
    slots: { ball: 'Bolinha', table: 'Mesa', fx: 'Efeito da rebatida', music: 'Trilha da partida' },
    items: [
      { id: 'classic', slot: 'ball', name: 'Clássica', def: true },
      { id: 'heart', slot: 'ball', name: 'Coração', at: 15 },
      { id: 'gold', slot: 'ball', name: 'Dourada', at: 80 },
      { id: 'pearl', slot: 'ball', name: 'Pérola', at: 170 },
      { id: 'star', slot: 'ball', name: 'Estrela', chest: true },
      { id: 'rose', slot: 'table', name: 'Rosa', def: true },
      { id: 'lilac', slot: 'table', name: 'Lavanda', at: 30 },
      { id: 'night', slot: 'table', name: 'Noite estrelada', at: 120 },
      { id: 'sunset', slot: 'table', name: 'Pôr do sol', at: 230 },
      { id: 'garden', slot: 'table', name: 'Jardim', chest: true },
      { id: 'hearts', slot: 'fx', name: 'Corações', def: true },
      { id: 'stars', slot: 'fx', name: 'Estrelinhas', at: 50 },
      { id: 'petals', slot: 'fx', name: 'Pétalas', at: 300 },
      { id: 'sparkle', slot: 'fx', name: 'Brilhos', chest: true },
      { id: 'game', slot: 'music', name: 'Clássica', def: true },
      { id: 'box', slot: 'music', name: 'Caixinha de música', at: 400 },
    ],
    // Mesas: o que muda em COLORS · pattern: desenho do piso (hearts | stars | flowers)
    tables: {
      rose: { pattern: 'hearts' },
      lilac: { floor: '#2a1f48', floor2: '#3a2c62', table: '#9479da', tableDark: '#6a50b0', tableLight: '#b39ff0', line: '#f6f0ff', pattern: 'hearts' },
      night: { floor: '#0e1230', floor2: '#ffe9a8', table: '#27307a', tableDark: '#161c52', tableLight: '#3b4796', line: '#ffd23f', net: '#fff6d8', pattern: 'stars' },
      sunset: { floor: '#3b1530', floor2: '#5c2242', table: '#e9725a', tableDark: '#b84a3a', tableLight: '#ff9d7a', line: '#fff3e6', pattern: 'hearts' },
      garden: { floor: '#1d3628', floor2: '#ff9ec4', table: '#55b487', tableDark: '#378a62', tableLight: '#7fd3a8', line: '#ffffff', pattern: 'flowers' },
    },
  },
  // Álbum de conquistas (pedido da cliente: "cada missão concluída libera uma página com uma frase").
  // id → como abre (no código) · icon: desenho em pixel art (js/icons.js) · how: dica com cadeado · text: a frase da página (a cliente pode trocar).
  ACHIEVEMENTS: [
    { id: 'first', icon: 'paddle', name: 'Primeiro saque', how: 'Jogar a primeira partida', text: 'Toda história bonita começa com um primeiro saque.' },
    { id: 'cpu_easy', icon: 'medal_bronze', name: 'Primeira vitória', how: 'Vencer a CPU no Fácil', text: 'A primeira de muitas vitórias. Eu sempre torço por você.' },
    { id: 'cpu_normal', icon: 'medal_silver', name: 'Jogadora de verdade', how: 'Vencer a CPU no Normal', text: 'Você fica linda até concentrada.' },
    { id: 'cpu_hard', icon: 'medal_gold', name: 'Imbatível', how: 'Vencer a CPU no Difícil', text: 'Ninguém te para. Nem a CPU.' },
    { id: 'duo', icon: 'hearts2', name: 'Frente a frente', how: 'Jogar uma partida de 2 Jogadoras', text: 'Perder pra você também é ganhar.' },
    { id: 'online', icon: 'globe', name: 'Mesmo longe, pertinho', how: 'Jogar online', text: 'Quilômetros de distância, uma partida de proximidade.' },
    { id: 'rally_1', icon: 'meta1', name: 'Primeiros passos', how: 'Cumprir a meta 1 do "Não deixa cair!"', text: 'Juntas a gente vai mais longe.' },
    { id: 'rally_2', icon: 'meta2', name: 'No mesmo ritmo', how: 'Cumprir a meta 2 do "Não deixa cair!"', text: 'Nosso ritmo combina.' },
    { id: 'rally_3', icon: 'meta3', name: 'Sintonia fina', how: 'Cumprir a meta 3 do "Não deixa cair!"', text: 'A gente se entende sem precisar falar.' },
    { id: 'rally_4', icon: 'meta4', name: 'Inseparáveis', how: 'Cumprir a meta 4 do "Não deixa cair!"', text: 'Uma segura a outra, sempre.' },
    { id: 'rally_5', icon: 'meta5', name: 'Nada derruba a gente', how: 'Cumprir a última meta do "Não deixa cair!"', text: 'Nem a bola, nem a distância.' },
    { id: 'letter', icon: 'envelope', name: 'Primeira carta', how: 'Abrir uma carta', text: 'Cada palavra sua atravessa qualquer distância.' },
    { id: 'letters_round', icon: 'envelope_heart', name: 'Correio do amor', how: 'Entregar uma rodada de cartas', text: 'Saudade se responde com carinho.' },
    { id: 'letters_all', icon: 'books', name: 'Todas as cartas lidas', how: 'Ler todas as cartas do jogo', text: 'Já sei muito de você, e quero saber mais.' },
    { id: 'sintonia_1', icon: 'cup', name: 'Primeiros encontros', how: 'Completar o nível 1 da Nossa Sintonia', text: 'Lembra do frio na barriga do começo?' },
    { id: 'sintonia_2', icon: 'headphones', name: 'Sintonia', how: 'Completar o nível 2 da Nossa Sintonia', text: 'Mesmo longe, a gente vibra igual.' },
    { id: 'sintonia_3', icon: 'whisper', name: 'Cumplicidade', how: 'Completar o nível 3 da Nossa Sintonia', text: 'Uma prepara, a outra acerta. Como na vida.' },
    { id: 'sintonia_4', icon: 'chain', name: 'Conexão', how: 'Completar o nível 4 da Nossa Sintonia', text: 'Nenhum obstáculo é maior que a gente.' },
    { id: 'sintonia_5', icon: 'infinity', name: 'Para sempre', how: 'Completar o nível 5 da Nossa Sintonia', text: 'É com você que eu quero estar.' },
    { id: 'bridge', icon: 'bridge', name: 'Distância não separa', how: 'Completar a fase secreta', text: 'Cada dia longe é um passo a menos até o próximo abraço.' },
    { id: 'chest_1', icon: 'chest', name: 'Primeiro baú', how: 'Abrir um baú surpresa', text: 'Você é a minha melhor surpresa.' },
    { id: 'chest_10', icon: 'diamond', name: 'Caçadoras de tesouro', how: 'Abrir 10 baús', text: 'O meu tesouro é você.' },
    { id: 'hearts_100', icon: 'heart_pink', name: '100 corações', how: 'Juntar 100 corações', text: 'Cem corações e contando.' },
    { id: 'hearts_500', icon: 'heart_spark', name: '500 corações', how: 'Juntar 500 corações', text: 'O nosso amor só cresce.' },
    { id: 'hearts_1000', icon: 'heart_gold', name: '1000 corações', how: 'Juntar 1000 corações', text: 'Mil corações não chegam perto do que eu sinto.' },
    { id: 'collection', icon: 'crown', name: 'Coleção completa', how: 'Liberar todas as recompensas', text: 'Tudo o que eu queria eu já tenho: você.' },
  ],
  FX: {
    hitStop: 0.035, smashStop: 0.11, pointStop: 0.07, // pausas de impacto (s)
    shakeHit: 1.2, shakeSmash: 7, shakePoint: 4, shakeFinal: 9, // tremor (px lógicos)
    slowMo: 0.2, slowZoom: 1.3, // câmera lenta + zoom no ponto que fecha a partida
    bounceAt: 0.68,             // fração do caminho em que a bola quica na mesa
    arc: [13, 4],               // altura do arco da bola: lenta → rápida
    rallyEvery: 10,             // aviso a cada N rebatidas seguidas
    confetti: 160,
    overFade: 0.3,              // s pro escurecido da tela de vitória aparecer
  },
  AUDIO: {
    music: 0.28, sfx: 1,              // volume de cada trilha em 100% nos controles
    defaultMusic: 0.8, defaultSfx: 1, // posição inicial dos controles (0 a 1)
    matchPointRate: 1.12,             // música acelera no match point
    // Volume de cada efeito, acertado por loudness (LUFS), não por pico: os jingles 8-bit
    // (onda quadrada contínua) soavam ~13 dB acima da rebatida.
    mix: { hit: 1, bounce: 0.55, wall: 0.45, serve: 0.75, smash: 0.8, point: 0.27, matchPoint: 0.3,
           ready: 0.24, rally: 0.19, fire: 0.43, curve: 0.53, freeze: 0.41, ice: 0.3, lose: 0.34,
           click: 0.5, applause: 1.6, applauseFinal: 2.9,
           box: 1.15 }, // trilha "Caixinha de música" (recompensa), sintetizada: -12,3 LUFS, igual à da partida (-12,1)
  },
  NET: {
    prefix: 'pingpow-',                 // Peer ID do host = prefix + código da sala
    codeLen: 4, codeChars: 'ABCDEFGHJKMNPQRSTUVWXYZ', // só letras, sem O, I e L
    // mensagens/s: convidada → host (onde a raquete dela está) e host → convidada (snapshots), pelo canal rápido.
    // A bola não depende deles: cada uma decide a própria rebatida no seu celular (sync.js).
    inputRate: 60, snapRate: 60,
    pingEvery: 1, timeout: 3,           // s entre pings · s sem nenhuma mensagem = conexão caiu
    reconnectSecs: 10, retryEvery: 2,   // s tentando reconectar antes de voltar ao menu · s entre tentativas
    joinTimeout: 20,                    // s pra criar/entrar numa sala (o servidor leva até ~10 s pra dizer que a sala não existe)
    // Canal rápido: bytes na fila (rede lenta ou congestionada) a partir dos quais o snapshot/dedo é descartado em vez
    // de esperar (o próximo já traz o estado novo) · ms entre as duas cópias rápidas de cada mensagem do confiável.
    fastBacklog: 1500, copyGap: 30,
    // TURN da Cloudflare: endereço do Worker (tools/turn-worker.js, o passo a passo está lá). Atende do lugar mais
    // perto de cada celular (no Brasil, ~65 ms) e leva a partida pela rede dela; os fixos abaixo ficam de reserva.
    // Vazio = só os fixos. Ele só entrega credenciais com a chave do jogo, que fica no Worker e nos celulares
    // (Online → Servidor rápido), nunca aqui: o repositório é público.
    turnUrl: '',
    turnTimeout: 3,                     // s esperando o Worker; sem resposta, a sala sai com os fixos (e a próxima tenta de novo)
    turnReuse: 6,                       // h reaproveitando as credenciais (valem 24 h: sobra folga pra partida)
    // STUN/TURN fixos (reserva). O TURN entra quando o 4G não deixa os celulares se ligarem direto: a partida passa
    // por ele, e o lag é a ida e volta até lá. O da ExpressTURN fica na Europa (~260 ms daqui, ~400 ms de ping na partida).
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: ['turn:free.expressturn.com:3478?transport=udp', 'turn:free.expressturn.com:3478?transport=tcp'],
        username: '000000002111963543', credential: 'Ofz5/9Puk+UNJQ+qeVfCRB98fRE=' },
    ],
  },
  // Sprites (Fase 3): Y dos pés em relação à raquete. De costas = P1 (embaixo), de frente = P2 (em cima).
  SPRITES: { footY: { back: 30, front: -12 } },
  WORLD: { w: 270, h: 480 },
  TABLE: { x: 25, y: 80, w: 220, h: 320 },
  PHYS:  { step: 1 / 240, maxFrame: 0.25 },
  COLORS: {
    // Paleta romântica (30/11, pedido da cliente): mesa rosa, piso ameixa com coraçõezinhos.
    bg: '#2a1636', floor: '#3a1d4c', floor2: '#47255d', table: '#c84b86', tableDark: '#9c3468',
    tableLight: '#dd6a9f', line: '#fff3f8', net: '#ffffff', netShadow: 'rgba(60,0,40,.3)',
    ball: '#fff6d8', shadow: 'rgba(40,0,30,.35)',
    hearts: ['#ff4f8b', '#ff9ec4', '#ffc2d6', '#ffffff', '#ffd23f'], // coraçõezinhos dos efeitos
    floatHearts: ['rgba(255,110,170,.5)', 'rgba(255,170,210,.45)', 'rgba(199,125,255,.45)'], // flutuando no menu
    freeze: '#9fe3ff', fire: '#ff8a1f', fire2: '#ffd23f', fire3: '#ff3d2e', curve: '#c08bff', curve2: '#ff7ad9',
    skin: '#f2c6a0', handle: '#b07040',
    confetti: ['#ff4f8b', '#ff9ec4', '#ffc2d6', '#c77dff', '#ffd23f', '#ffffff'],
    confettiHearts: 0.6, // fração do confete que cai em forma de coração
    overDim: ['rgba(45,16,50,.3)', 'rgba(45,16,50,.86)'], // escurecido da vitória: centro → borda
  },
  TEXTS: {
    tapToPlay: 'Toque para jogar 💕',
    dedication: 'Feito com amor, pra você 💕', // a cliente pode trocar (tela inicial)
    whoAreYou: 'Quem é você?',
    local: '2 Jogadoras', cpu: 'Contra a CPU', online: 'Online',
    easy: 'Fácil', normal: 'Normal', hard: 'Difícil',
    serve: 'Saque: {nome}', point: 'Ponto de {nome}!',
    paused: 'Pausado', resume: 'Continuar', menu: 'Menu', rematch: 'Revanche',
    rotate: 'Gire o celular 📱',
    coop: 'Conexão 💞', coopSub: 'Vocês duas contra o jogo: ou vencem juntas, ou tentam de novo.',
    coopNames: { rally: 'Não deixa cair!', letters: 'Cartas que atravessam a distância', sintonia: 'Nossa Sintonia', bridge: 'Distância não separa 🌉' },
    coopInfo: { rally: 'Meta {i} de {t} · recorde {n}', rallyFree: 'Modo livre · recorde {n}', letters: '{n} cartas abertas · ❤️ {h}', sintonia: 'Nível {n} de {t} · ❤️ {h}',
      sintoniaDone: 'Os {t} níveis completos ✓ · ❤️ {h}',
      bridge: 'Pontes construídas: {n} · ❤️ {h}' },
    secretName: '🔒 Fase secreta', secretInfo: 'Completem os 5 níveis da Nossa Sintonia 💕',
    secretFound: '🌉 Uma fase secreta apareceu no menu Conexão!',
    bridgeHud: '🌉 {p}%', bridgeStart: 'Distância não separa', bridgeGoal: 'Cada rebatida constrói a ponte: quanto maior a sequência, mais rápido 💕',
    reunionSub: '+{h} ❤️ · a ponte ficou pronta', bridgeTimeUp: 'A ponte ainda não ficou pronta. Tentem de novo!', playAgain: 'Jogar de novo 💕',
    levelHud: 'Nível {n} · ❤️ {h}', levelItem: '{n}. {nome}',
    levelStart: 'Nível {n}: {nome}', levelGoal: 'Acertem os objetos pra encher a barra de sintonia 💕',
    lockHint: '🔒 abre com {n} rebatidas seguidas',
    levelDone: 'Nível completo! 💕', levelNext: 'Próximo nível 💕', levelAgain: 'Jogar de novo 💕',
    levelReward: '+{h} ❤️ · {nome}', allDone: 'Vocês completaram todos os níveis! 💖',
    missions: {
      hearts: 'Acertem {n} corações sem deixar a bola cair',
      stars: 'Cada uma acerta {n} estrelas',
      alternate: 'Peguem {n} objetos alternando: uma, depois a outra',
      streak: 'Peguem um objeto depois de {n} rebatidas seguidas',
    },
    // HUD dos níveis com missões: "Missão 2/4 · ⏱ 52 · ⭐ 1/2 e 0/2" (streakGo: já fizeram as seguidas, falta o objeto)
    missionHud: { hearts: '❤️ {k}/{n} sem cair', stars: '⭐ {a}/{n} e {b}/{n}', alternate: '{k}/{n} alternados', streak: '🔥 {r}/{n} seguidas + objeto',
      streakGo: '🔥 Agora peguem um objeto!' },
    missionNum: 'Missão {i}/{t} · ',
    missionDone: 'Missão completa! 💕', missionLine: 'Missão {i}/{t}: {txt}', timeHud: '⏱ {s} · ',
    assistHint: 'Cada objeto tem a cor de quem deve pegar: uma prepara, a outra acerta 💕',
    timeUp: 'O tempo acabou 💔', tryAgain: 'Tentar de novo 💕',
    timeUpSub: 'Missão {i} de {t}. As missões que vocês já cumpriram ficam salvas: a próxima tentativa começa daqui 💕',
    // Menu Conexão: o que tem em cada nível da Nossa Sintonia (aparece ao escolher o nível)
    lvlGoal: 'Acertem os objetos da mesa pra encher a barra de sintonia 💕',
    lvlMissions: '{t} missões, uma depois da outra{s}:', lvlTime: ' ({s} s pra cada)',
    lvlAt: 'Vocês estão na missão {i} de {t}: as anteriores já ficaram salvas ✓', lvlDone: 'Nível completo ✓',
    coopHere: '📱 Neste celular', coopHost: '🌐 Online: criar sala', roomMode: 'Modo: {modo}',
    coopHud: '❤️ {h} · recorde {n}', metaHud: 'Meta: {g} seguidas · ❤️ {h}',
    lettersHud: '💌 {k}/{n} · ❤️ {h}',
    // Metas do "Não deixa cair!" e rodadas das cartas
    metaStart: 'Meta {i}: {n} seguidas', metaGoal: 'Façam {n} rebatidas seguidas sem deixar cair 💕',
    freeStart: 'Modo livre', freeGoal: 'Batam o recorde de vocês: {n} 💕',
    metaDone: 'Meta cumprida! 💕', metaSub: '{n} rebatidas seguidas · +{h} ❤️', metaNext: 'Próxima meta 💕', metaFree: 'Jogar livre 💕',
    metaAll: 'Vocês cumpriram todas as metas! 💖',
    lettersGoal: 'Acertem {n} envelopes: cada um traz uma carta 💌',
    roundDone: 'Correio entregue! 💌', roundSub: '{n} cartas abertas · +{h} ❤️', roundNext: 'Mais cartas 💌',
    // Recompensas, álbum e avisos
    rewardsBtn: '🎁 Recompensas', albumBtn: '📖 Nosso álbum',
    rewardsTitle: 'Recompensas 🎁', rewardsSub: 'Os corações que vocês ganham juntas liberam recompensas. Toquem numa liberada pra usar.',
    heartsTotal: '❤️ {h} corações', rewardsNext: 'Próxima: {icon} {nome} com {n} ❤️ (faltam {f})', rewardsAll: 'Vocês liberaram tudo! 👑',
    itemLocked: '🔒 {n} ❤️', itemChest: '🎁 só no baú', itemUse: 'usar', itemOn: '✓ em uso',
    albumTitle: 'Nosso álbum 📖', albumCount: '{k} de {t} páginas', albumChests: '🎁 Baús abertos: {n}',
    // Resetar progresso (no fim do álbum)
    resetBtn: 'Resetar progresso', resetTitle: 'Resetar progresso? 💔', resetYes: 'Resetar tudo',
    resetSub: 'Apaga tudo deste celular: corações, recompensas, álbum, metas, níveis, recordes, as cartas que vocês escreveram e as configurações. O jogo fica como se tivesse acabado de ser instalado. Não dá pra desfazer.',
    duoScore: 'Placar de vocês: {a} {x} × {y} {b}',
    achNew: '📖 Nova página no álbum!', achSub: '{icon} {nome} · +{h} ❤️', itemNew: '🎁 Nova recompensa!', itemSub: '{icon} {nome}',
    gain: '+{h} ❤️',
    // Baús
    chestSpawn: '🎁 Missão surpresa!', chestStreak: 'Façam {n} rebatidas seguidas e acertem o baú', chestQuick: 'Acertem o baú em {s} segundos!',
    chestGone: 'O baú sumiu… 💨', chestTitle: '🎁 Vocês abriram um baú!', chestHearts: '+{n} corações ❤️',
    chestItem: 'Nova recompensa: {icon} {nome}', chestOwned: 'Vocês já tinham {icon} {nome}: virou +{n} ❤️',
    chestCard: '💌 Uma mensagem de {nome}:', chestHint: 'Ela já está na tela Recompensas 💕', chestGo: 'Continuar 💕',
    cardTitle: '💌 Uma carta pra vocês', cardFrom: '💌 Carta de {nome}',
    cardHint: 'Cada uma responde em voz alta. Depois, toquem em Continuar.', cardGo: 'Continuar 💕',
    myCards: '✍️ Nossas cartas ({n})', cardsTitle: 'Nossas cartas 💌',
    cardsSub: 'Escrevam perguntas ou mensagens: elas aparecem nos envelopes. Ficam só neste celular.',
    cardPlaceholder: 'Ex.: Qual foi o nosso dia mais feliz?', addCard: 'Guardar carta 💌', noCards: 'Nenhuma carta ainda.',
    cardsFull: 'Já tem cartas demais: apague alguma.', cardBy: 'por {nome}',
    drop: 'Caiu! Sequência de {n}', dropZero: 'Caiu!', newRecord: 'Novo recorde: {n}! 🎉',
    bonus: 'Bônus! +{n} ❤️',
    install: 'Para jogar em tela cheia: Compartilhar → Adicionar à Tela de Início',
    cpuName: 'CPU',
    matchPoint: 'MATCH POINT! 💘',
    rally: '{n} rebatidas seguidas! 💕',
    pow: 'POW!',
    dragHint: 'Arraste o dedo pra mover a raquete',
    powerNames: { smash: '🔥 SMASH DE FOGO!', curve: '🌀 BOLA CURVA!', freeze: '❄️ CONGELOU!' },
    createRoom: 'Criar sala', joinRoom: 'Entrar numa sala', back: 'Voltar', cancel: 'Cancelar', enter: 'Entrar',
    roomCode: 'Manda esse código pra ela:', waiting: 'Aguardando a outra jogadora…', typeCode: 'Digite o código da sala:',
    shareCode: '📤 Mandar o código', copied: 'Código copiado!',
    shareText: 'Bora jogar {titulo}? 🏓 Abre o jogo, toca em Online → Entrar numa sala e digita o código: {codigo}',
    keepOpen: 'Deixa o jogo aberto até ela entrar.',
    // Servidor rápido (TURN da Cloudflare): botão no Online e a tela da chave.
    turnChip: '🌐 Servidor rápido', turnTitle: '🌐 Servidor rápido', turnSave: 'Salvar',
    turnInfo: 'Quando o 4G não deixa os celulares se ligarem direto, a partida passa por um servidor. Com a chave, é um aqui perto; sem ela, um na Europa, com mais atraso.',
    turnStates: {
      off: 'Sem chave. Cole aqui a chave que te mandaram.', wait: 'Conferindo a chave…', ok: 'Chave certa! Servidor rápido ligado ✓',
      bad: 'Chave errada. Confira e cole de novo.', fail: 'O servidor não respondeu agora. A chave ficou salva: ele tenta de novo na próxima sala.',
    },
    codeShort: 'O código tem 4 letras.', connecting: 'Conectando…', connected: 'Conectou! 🎉',
    netServer: 'Sem conexão com o servidor. Confira a internet e tente de novo.',
    netNoRoom: 'Sala não encontrada. Confira o código.',
    netFail: 'Não deu pra conectar. Tente de novo.',
    netVersion: 'Versões diferentes do jogo: as duas precisam atualizar (fechem e abram o app).',
    netBusy: 'Essa sala já está cheia.',
    netLost: 'A conexão caiu. 😢', netLeft: '{nome} saiu da partida.',
    reconnecting: 'Reconectando…',
    rematchWait: 'Esperando {nome}…', rematchAsk: '{nome} quer revanche!',
    update: '✨ Nova versão: toque para atualizar',
    sound: 'Som', music: '🎵 Música', sfx: '💥 Efeitos',
    mute: '🔇 Silenciar tudo', unmute: '🔊 Ligar o som', done: 'Pronto',
  },
};
