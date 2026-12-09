// Online: conexão P2P com PeerJS (WebRTC). Sala com código, ping, relógio da outra, queda e reconexão.
// Não sabe nada do jogo: entrega mensagens (objetos JSON) e avisa quando a conexão cai ou volta.
// Dois canais na mesma conexão: o do PeerJS (confiável e em ordem: eventos, vereditos, pausa…) e o "rápido"
// (sem ordem e sem reenvio, como UDP: dedo e snapshots, ~60/s). No rápido, um pacote perdido no 4G não
// segura os seguintes; o próximo já traz o estado novo. Com a rede congestionada, o rápido descarta em vez de
// fazer fila (a fila é que levava o ping a segundos).
// Tudo que vai pelo confiável também vai copiado pelo rápido (na hora e de novo logo depois): se o pacote do
// confiável se perde, a cópia chega sem esperar o reenvio, e a rebatida da outra não fica presa. Cada mensagem do
// confiável tem número (q): quem recebe entrega em ordem e uma vez só, venha por onde vier.
import { CONFIG } from './config.js';

const { NET } = CONFIG;
let peer = null, conn = null, pending = null, fast = null;
let role = null;           // 'host' | 'guest' | null
let code = '', sid = '';   // sid: identifica a convidada quando ela reconecta
let started = false;       // a convidada já entrou na sala
let h = {};                // callbacks: code, ready, message, lost, back, fail, warn
let lastRecv = 0, lastPing = 0, lastTry = 0, lostAt = 0, lost = false, ping = 0;
let timer = 0, joinTimer = 0, lib = null, startedAt = 0;
// Relógio da outra: clk = hora dela − a minha (performance.now). Estilo NTP: de cada ping, fica a amostra
// que voltou mais rápido (a de menor atraso dá a estimativa mais justa).
let clk = 0, clkOk = false, samples = [];
let relay = false, via = ''; // a conexão passa por um servidor TURN (sem caminho direto entre os celulares) · qual (o daqui)
// Ordem do confiável: número da última mensagem enviada e da última entregue; as que chegam adiantadas (cópia
// rápida de uma posterior a uma que se perdeu) esperam a que falta. Zera a cada conexão nova (hello/welcome).
let outQ = 0, inQ = 0;
const early = new Map();
let dropped = 0; // mensagens do rápido descartadas por fila (rede congestionada)

export const getRole = () => role;
export const getPing = () => ping;
export const isRelay = () => relay;
export const isLost = () => lost;
export const active = () => role !== null;
// Hora da outra jogadora agora (ms, no relógio dela) e a hora local de um instante do relógio dela.
export const remoteNow = () => performance.now() + clk;
export const toLocal = (ts) => ts - clk;
export const toRemote = (t) => t + clk;
export const clockOk = () => clkOk;
// ?debug=1: netDebug.drop() derruba a conexão (testa a reconexão).
// &lag=80&jit=20&loss=0.05: atraso de ida (ms), variação e perda no canal rápido, pra testar como no 4G.
// &rloss=0.05: pacote do confiável perdido (sai de novo depois de RTO ms e segura os seguintes, como o reenvio do SCTP).
const P = new URLSearchParams(location.search);
const num = (k) => (CONFIG.DEBUG ? +P.get(k) || 0 : 0);
const LAG = num('lag'), JIT = num('jit'), LOSS = num('loss'), RLOSS = num('rloss'), RTO = 250;
if (CONFIG.DEBUG) window.netDebug = { drop: () => conn && conn.close(),
  state: () => ({ role, lost, ping, clk: Math.round(clk), relay, via, ice: iceSrc, turn, fast: !!(fast && fast.readyState === 'open'),
    open: !!(conn && conn.open), dropped, q: [outQ, inQ], early: early.size }) };

function loadLib() {
  if (window.Peer) return Promise.resolve();
  lib = lib || new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = './js/vendor/peerjs.min.js';
    s.onload = ok;
    s.onerror = () => { lib = null; s.remove(); fail(new Error('peerjs')); };
    document.head.appendChild(s);
  });
  return lib;
}

// ---------- Servidores ICE (STUN/TURN) ----------
// Com NET.turnUrl, o TURN é o da Cloudflare: o Worker (tools/turn-worker.js) entrega credenciais de 24 h, guardadas
// por NET.turnReuse h. Ele atende do lugar mais perto de cada celular e leva a partida pela rede dele. Sem resposta
// em NET.turnTimeout s, a sala sai com os fixos do config (o TURN da Europa) e a próxima tenta de novo.
// O Worker só entrega pra quem manda a chave do jogo (segredo dele): o endereço está no repositório, que é público,
// a chave não. Ela fica guardada no celular (digitada uma vez em Online → Servidor rápido). Sem chave, nem pergunta:
// a sala sai com os fixos.
// ?debug=1&relay=1: só pelo TURN (testa se ele está funcionando; o ping mostra "servidor" e
// netDebug.state() diz de onde vieram as credenciais (ice) e qual TURN a partida usou (via)).
const RELAY_ONLY = CONFIG.DEBUG && P.get('relay') === '1';
const KEY = 'pingpow.turnKey';
let ice = null, iceAt = 0, iceFail = -Infinity, iceLoad = null, iceSrc = '';
let iceGen = 0; // muda quando a chave muda: resposta de um pedido feito com a chave anterior não vale
// Servidor rápido, pra tela: '' (sem Worker no config) · off (sem chave) · wait (perguntando) · ok · bad (chave
// recusada) · fail (o Worker não respondeu).
let turn = '';
export const turnState = () => turn;
export function turnKey() { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } }

// Pede as credenciais (no Online já começa: criar ou entrar na sala quase nunca espera). Nunca falha: sem
// resposta, fica com os fixos. Depois de uma falha, espera 1 min antes de tentar de novo (Worker fora do ar
// não atrasa cada sala).
export function warm() {
  if (!NET.turnUrl) { turn = ''; return Promise.resolve(); }
  const k = turnKey();
  if (!k) { turn = 'off'; return Promise.resolve(); }
  if (iceLoad) return iceLoad;
  const now = Date.now();
  if ((ice && now - iceAt < NET.turnReuse * 3600e3) || now - iceFail < 60e3) return Promise.resolve();
  const gen = iceGen, ctl = new AbortController(), t = setTimeout(() => ctl.abort(), NET.turnTimeout * 1000);
  const url = NET.turnUrl + (NET.turnUrl.includes('?') ? '&' : '?') + 'k=' + encodeURIComponent(k);
  turn = 'wait';
  const load = iceLoad = fetch(url, { signal: ctl.signal, cache: 'no-store' })
    .then((r) => {
      if (r.ok) return r.json();
      const e = new Error('respondeu ' + r.status);
      e.status = r.status;
      throw e;
    })
    .then((j) => {
      const list = j && Array.isArray(j.iceServers) ? j.iceServers.filter((s) => s && s.urls) : [];
      if (!list.some((s) => s.username && s.credential)) throw new Error('resposta sem TURN');
      if (gen !== iceGen) return;
      ice = list; iceAt = Date.now(); turn = 'ok';
      diag('TURN da Cloudflare: credenciais OK');
    })
    .catch((e) => {
      if (gen !== iceGen) return;
      iceFail = Date.now(); turn = e.status === 403 ? 'bad' : 'fail';
      diag('TURN da Cloudflare não veio (' + (e.name === 'AbortError' ? 'tempo esgotado' : e.status === 403 ? 'chave recusada' : e.message) + '): usando os fixos');
    })
    .finally(() => { clearTimeout(t); if (iceLoad === load) iceLoad = null; });
  return load;
}

// Chave nova (ou '' pra apagar): esquece as credenciais e a última falha, e confere na hora.
export function setTurnKey(k) {
  k = String(k || '').trim();
  try { if (k) localStorage.setItem(KEY, k); else localStorage.removeItem(KEY); } catch { /* sem storage */ }
  iceGen++; iceLoad = null; ice = null; iceAt = 0; iceFail = -Infinity;
  return warm();
}

// Cloudflare (credenciais com folga até vencer) na frente, com os fixos atrás de reserva: o TURN listado primeiro
// tem prioridade, e o da Europa só entra se o da Cloudflare falhar (fora do ar ou chave apagada no painel).
function iceServers() {
  const cf = !!ice && Date.now() - iceAt < 20 * 3600e3;
  iceSrc = cf ? 'cloudflare' : 'fixo';
  return cf ? [...ice, ...NET.iceServers] : NET.iceServers;
}
function peerOpts() {
  const list = iceServers();
  diag('ICE: ' + iceSrc + (RELAY_ONLY ? ' (só TURN)' : ''));
  return { config: { iceServers: list, ...(RELAY_ONLY ? { iceTransportPolicy: 'relay' } : {}) } };
}

function newCode() {
  let c = '';
  for (let i = 0; i < NET.codeLen; i++) c += NET.codeChars[Math.floor(Math.random() * NET.codeChars.length)];
  return c;
}

// Atraso artificial (só no ?debug=1&lag=…). No canal confiável a ordem se mantém. extra: ms a mais (reenvio).
let lagLast = 0;
function later(fn, ordered, extra = 0) {
  const now = performance.now();
  let at = now + LAG + Math.random() * JIT + extra;
  if (ordered) { at = Math.max(at, lagLast); lagLast = at; }
  if (at <= now) fn(); else setTimeout(fn, at - now);
}

// Canal confiável e em ordem (o do PeerJS), com número, mais a cópia pelo rápido: agora e NET.copyGap ms depois
// (pacote separado: uma perda curta não leva as duas).
export function send(msg) {
  const c = conn;
  if (!c || !c.open) return;
  const m = { ...msg, q: ++outQ };
  later(() => { if (c.open) try { c.send(m); } catch { /* canal fechando */ } }, true, RLOSS && Math.random() < RLOSS ? RTO : 0);
  const f = fast, data = JSON.stringify(m);
  const copy = () => { if (f && f === fast) push(f, data); };
  copy();
  setTimeout(copy, NET.copyGap);
}

// Canal rápido (sem ordem, sem reenvio). Se ainda não abriu (ou o navegador não deixou), vai pelo confiável.
export function sendFast(msg) {
  const f = fast;
  if (!f || f.readyState !== 'open') { send(msg); return; }
  push(f, JSON.stringify(msg));
}

// Manda pelo rápido, a não ser que já tenha fila: aí a rede não está dando conta, e esta mensagem chegaria velha
// (a próxima já traz o estado novo; a cópia do confiável chega pelo confiável).
function push(f, data) {
  if (f.readyState !== 'open') return;
  if (f.bufferedAmount > NET.fastBacklog) { dropped++; return; }
  if (LOSS && Math.random() < LOSS) return;
  later(() => { if (f.readyState === 'open') try { f.send(data); } catch { /* fechando */ } }, false);
}

// Cria o canal rápido na conexão WebRTC que o PeerJS abriu. "negotiated" com o mesmo id nos dois lados:
// abre sem nova negociação. Se der erro, segue tudo pelo canal do PeerJS.
function openFast(c) {
  closeFast();
  const pc = c.peerConnection;
  if (!pc) return;
  try {
    const f = fast = pc.createDataChannel('fast', { negotiated: true, id: 512, ordered: false, maxRetransmits: 0 });
    f.onmessage = (e) => {
      if (f !== fast) return;
      let msg = null;
      try { msg = JSON.parse(e.data); } catch { return; }
      if (msg && typeof msg === 'object') deliver(msg);
    };
  } catch { fast = null; }
  checkRelay(c);
}

function closeFast() {
  if (fast) try { fast.close(); } catch { /* ignora */ }
  fast = null;
}

// Conexão nova (primeira ou reconexão): a numeração do confiável recomeça dos dois lados.
function resetOrder() { outQ = inQ = 0; early.clear(); }

// A conexão é direta ou passa por servidor (TURN)? Pelo par de candidatos escolhido no getStats.
async function checkRelay(c) {
  const pc = c.peerConnection;
  if (!pc || !pc.getStats) return;
  for (let i = 0; i < 6 && c === conn; i++) {
    try {
      const st = await pc.getStats();
      let pair = null;
      st.forEach((r) => { if (r.type === 'transport' && r.selectedCandidatePairId) pair = st.get(r.selectedCandidatePairId); });
      if (!pair) st.forEach((r) => { if (r.type === 'candidate-pair' && (r.selected || (r.nominated && r.state === 'succeeded'))) pair = pair || r; });
      if (pair) {
        const a = st.get(pair.localCandidateId), b = st.get(pair.remoteCandidateId);
        relay = !!((a && a.candidateType === 'relay') || (b && b.candidateType === 'relay'));
        via = a && a.candidateType === 'relay' ? (a.url || a.address || '?') : '';
        diag(relay ? 'passando pelo TURN' + (via ? ' ' + via : ' (o da outra)') : 'conexão direta');
        return;
      }
    } catch { return; }
    await new Promise((ok) => setTimeout(ok, 1500));
  }
}


// ---------- Diagnóstico da conexão ----------
// Só no console (F12): não aparece na tela.
function diag(m) { if (CONFIG.DEBUG) console.log('[NET]', m); }
function watchIce(c, who) {
  const iv = setInterval(() => {
    const pc = c.peerConnection;
    if (!pc) return;
    clearInterval(iv);
    const kinds = new Set();
    pc.addEventListener('icecandidate', (e) => {
      if (e.candidate) { const k = (e.candidate.candidate.match(/typ (\w+)/) || [])[1]; if (k && !kinds.has(k)) { kinds.add(k); diag(`${who}: candidato local ${k}`); } }
      else diag(`${who}: coleta ICE terminou. Tipos: ${[...kinds].join(',') || 'NENHUM'}${kinds.has('relay') ? '' : ' (SEM TURN/relay -> 4G/NAT pode falhar)'}`);
    });
    pc.addEventListener('iceconnectionstatechange', () => {
      diag(`${who}: ICE = ${pc.iceConnectionState}`);
      if (pc.iceConnectionState === 'failed') diag('BUG: ICE FALHOU - sem caminho entre os aparelhos. Precisa de servidor TURN (NET.turnUrl ou NET.iceServers no config.js).');
    });
    pc.addEventListener('connectionstatechange', () => diag(`${who}: conexão = ${pc.connectionState}`));
  }, 50);
  setTimeout(() => clearInterval(iv), 10000);
}

// ---------- Host ----------
export async function host(handlers) {
  leave();
  h = handlers; role = 'host';
  // O prazo conta desde o toque: cobre o carregamento do PeerJS, as credenciais do TURN e a resposta do servidor (o código).
  diag('host: criando sala...');
  joinTimer = setTimeout(() => fail('server'), NET.joinTimeout * 1000);
  try { await Promise.all([loadLib(), warm()]); } catch { return fail('server'); }
  if (role === 'host' && h === handlers) openHost();
}

function openHost() {
  code = newCode();
  const p = peer = new window.Peer(NET.prefix + code, peerOpts());
  p.on('open', () => { diag('host: servidor OK, sala ' + code); if (p === peer) { clearTimeout(joinTimer); h.code?.(code); } });
  p.on('connection', (c) => { diag('host: convidada chamando...'); watchIce(c, 'host'); c.on('open', () => diag('host: canal aberto')); if (p === peer) accept(c); });
  p.on('disconnected', () => { if (p === peer) keepSignal(); });
  p.on('error', (e) => {
    diag('host ERRO: ' + e.type + ' ' + (e.message || ''));
    if (p !== peer) return;
    if (e.type === 'unavailable-id') { p.destroy(); openHost(); } // código em uso: sorteia outro
    else if (!conn) fail(errKind(e)); // durante a partida quem decide é o ping
  });
}

// Mantém o host no servidor de sinalização (é por ele que a convidada reconecta).
function keepSignal() {
  if (peer && !peer.destroyed && peer.disconnected) try { peer.reconnect(); } catch { /* tenta de novo no próximo tick */ }
}

function accept(c) {
  c.on('data', (msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'hello') {
      if (msg.v !== CONFIG.VERSION) { diag('BUG: versões diferentes: ' + msg.v + ' vs ' + CONFIG.VERSION); refuse(c, 'version'); h.warn?.('version'); return; }
      if (conn && msg.sid !== sid) { refuse(c, 'busy'); return; } // sala cheia (ou outra pessoa)
      const again = !!conn;
      if (conn && conn !== c) try { conn.close(); } catch { /* já fechou */ }
      conn = c; sid = msg.sid;
      resetOrder();
      c.send({ t: 'welcome' });
      openFast(c);
      touch();
      if (again) back(); else { startTimer(); h.ready?.(); }
    } else if (c === conn) deliver(msg);
  });
  c.on('close', () => { if (c === conn) goLost(); });
  c.on('error', () => { if (c === conn) goLost(); });
}

function refuse(c, why) {
  try { c.send({ t: 'bad', why }); } catch { /* ignora */ }
  setTimeout(() => { try { c.close(); } catch { /* ignora */ } }, 500);
}

// ---------- Convidada ----------
export async function join(roomCode, handlers) {
  leave();
  h = handlers; role = 'guest'; code = roomCode;
  sid = Math.random().toString(36).slice(2, 10);
  joinTimer = setTimeout(() => { if (!started) fail('fail'); }, NET.joinTimeout * 1000); // desde o toque
  try { await Promise.all([loadLib(), warm()]); } catch { return fail('server'); }
  if (role !== 'guest' || h !== handlers) return;
  const p = peer = new window.Peer(peerOpts());
  p.on('open', (id) => { diag('convidada: servidor OK (' + id + ')'); if (p === peer && (!started || lost)) dial(); });
  p.on('error', (e) => {
    diag('convidada ERRO: ' + e.type + ' ' + (e.message || ''));
    if (p !== peer) return;
    if (e.type === 'peer-unavailable') { if (!started) fail('noRoom'); } // reconectando: segue tentando
    else if (!started) fail(errKind(e));
  });
}

function dial() {
  if (pending && pending !== conn) try { pending.close(); } catch { /* ignora */ }
  const c = pending = peer.connect(NET.prefix + code, { reliable: true, serialization: 'json' });
  diag('convidada: chamando sala ' + code + '...'); watchIce(c, 'convidada');
  c.on('open', () => { diag('convidada: canal aberto, mandando hello'); c.send({ t: 'hello', v: CONFIG.VERSION, sid }); });
  c.on('data', (msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'bad') { diag('BUG: host recusou: ' + msg.why); fail(msg.why); return; }
    if (msg.t === 'welcome') {
      if (conn && conn !== c) try { conn.close(); } catch { /* ignora */ }
      conn = c; pending = null;
      resetOrder();
      openFast(c);
      touch();
      if (started) back();
      else { started = true; clearTimeout(joinTimer); startTimer(); h.ready?.(); }
    } else if (c === conn) deliver(msg);
  });
  c.on('close', () => { if (c === conn) goLost(); });
  c.on('error', () => { if (c === conn) goLost(); });
}

// ---------- Comum ----------
// Mensagem que chegou (por qualquer canal). As numeradas (do confiável, ou a cópia rápida delas) saem em ordem e
// uma vez só; a adiantada espera a que falta, que vem pelo confiável.
function deliver(msg) {
  touch();
  const q = msg.q;
  if (typeof q !== 'number') { receive(msg); return; }
  if (q <= inQ) return; // a outra cópia já chegou
  if (q > inQ + 1) { if (early.size < 256) early.set(q, msg); return; }
  inQ = q;
  receive(msg);
  while (role && early.has(inQ + 1)) {
    const m = early.get(inQ + 1);
    early.delete(++inQ);
    receive(m);
  }
}

function receive(msg) {
  if (msg.t === 'ping') sendFast({ t: 'pong', ts: msg.ts, h: performance.now() });
  else if (msg.t === 'pong') pong(msg);
  else h.message?.(msg);
}

function pong(msg) {
  const now = performance.now(), rtt = now - msg.ts;
  if (!(rtt >= 0) || rtt > 5000) return;
  ping = ping ? Math.round(ping * 0.6 + rtt * 0.4) : Math.round(rtt);
  if (typeof msg.h !== 'number') return;
  samples.push({ rtt, off: msg.h - (msg.ts + now) / 2 });
  if (samples.length > 16) samples.shift();
  let best = samples[0];
  for (const x of samples) if (x.rtt < best.rtt) best = x;
  clk = best.off; clkOk = true;
}

function touch() {
  lastRecv = performance.now();
  if (lost && conn && conn.open) back();
}

function startTimer() {
  diag('CONECTADO!');
  clearInterval(timer);
  lastRecv = lastPing = startedAt = performance.now();
  timer = setInterval(tick, 200);
  sendFast({ t: 'ping', ts: lastPing });
}

function tick() {
  const now = performance.now();
  if (!lost) {
    // Nos primeiros segundos, pinga mais vezes: o relógio da outra fica certo antes do primeiro saque.
    const every = now - startedAt < 4000 ? 0.2 : NET.pingEvery;
    if (now - lastPing >= every * 1000 - 5) { lastPing = now; sendFast({ t: 'ping', ts: now }); }
    if (now - lastRecv > NET.timeout * 1000) goLost();
    return;
  }
  if (now - lostAt > NET.reconnectSecs * 1000) { fail('lost'); return; }
  if (role === 'host') keepSignal();
  else if (now - lastTry >= NET.retryEvery * 1000) {
    lastTry = now;
    if (peer.disconnected) { try { peer.reconnect(); } catch { /* tenta de novo */ } } // ao reabrir, 'open' chama dial()
    else dial();
  }
}

function goLost() {
  if (lost || !role) return;
  lost = true; lostAt = performance.now(); lastTry = 0;
  h.lost?.();
}

function back() {
  if (!lost) return;
  lost = false; lastRecv = performance.now();
  h.back?.();
}

// Voltou pro app (o iOS congela o JS em segundo plano): dá um tempo antes de achar que caiu.
export function wake() { if (role && !lost) lastRecv = performance.now(); }

function errKind(e) {
  return ['network', 'server-error', 'socket-error', 'socket-closed', 'ssl-unavailable', 'disconnected'].includes(e.type) ? 'server' : 'fail';
}

function fail(why) {
  diag('FALHOU: ' + why + (why === 'fail' ? ' (tempo esgotado - provavelmente ICE/NAT, veja acima)' : ''));
  const cb = h.fail;
  leave();
  cb?.(why);
}

// Sai da sala. Com `bye`, avisa a outra antes de fechar.
export function leave(bye = false) {
  if (bye) send({ t: 'bye' });
  clearInterval(timer); clearTimeout(joinTimer);
  const p = peer, c = conn, q = pending;
  setTimeout(() => { // dá tempo da última mensagem sair
    for (const x of [c, q]) if (x) try { x.close(); } catch { /* ignora */ }
    if (p) try { p.destroy(); } catch { /* ignora */ }
  }, bye ? 300 + LAG + JIT : 0);
  closeFast();
  peer = conn = pending = null;
  role = null; started = false; lost = false; ping = 0; h = {};
  clk = 0; clkOk = false; samples = []; relay = false; via = '';
  resetOrder(); dropped = 0;
}
