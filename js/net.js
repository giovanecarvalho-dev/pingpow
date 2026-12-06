// Online: conexão P2P com PeerJS (WebRTC). Sala com código, ping, relógio da outra, queda e reconexão.
// Não sabe nada do jogo: entrega mensagens (objetos JSON) e avisa quando a conexão cai ou volta.
// Dois canais na mesma conexão: o do PeerJS (confiável e em ordem: eventos, vereditos, pausa…) e o "rápido"
// (sem ordem e sem reenvio, como UDP: dedo e snapshots, ~60/s). No rápido, um pacote perdido no 4G não
// segura os seguintes; o próximo já traz o estado novo.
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
let relay = false; // a conexão passa por um servidor TURN (sem caminho direto entre os celulares)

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
const P = new URLSearchParams(location.search);
const LAG = CONFIG.DEBUG ? +P.get('lag') || 0 : 0, JIT = CONFIG.DEBUG ? +P.get('jit') || 0 : 0, LOSS = CONFIG.DEBUG ? +P.get('loss') || 0 : 0;
if (CONFIG.DEBUG) window.netDebug = { drop: () => conn && conn.close(),
  state: () => ({ role, lost, ping, clk: Math.round(clk), relay, fast: !!(fast && fast.readyState === 'open'), open: !!(conn && conn.open) }) };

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

const peerOpts = () => (NET.iceServers ? { config: { iceServers: NET.iceServers } } : {});

function newCode() {
  let c = '';
  for (let i = 0; i < NET.codeLen; i++) c += NET.codeChars[Math.floor(Math.random() * NET.codeChars.length)];
  return c;
}

// Atraso artificial (só no ?debug=1&lag=…). No canal confiável a ordem se mantém.
let lagLast = 0;
function later(fn, ordered) {
  if (!LAG && !JIT) { fn(); return; }
  let at = performance.now() + LAG + Math.random() * JIT;
  if (ordered) { at = Math.max(at, lagLast); lagLast = at; }
  setTimeout(fn, at - performance.now());
}

// Canal confiável e em ordem (o do PeerJS).
export function send(msg) {
  const c = conn;
  if (c && c.open) later(() => { if (c.open) try { c.send(msg); } catch { /* canal fechando */ } }, true);
}

// Canal rápido (sem ordem, sem reenvio). Se ainda não abriu (ou o navegador não deixou), vai pelo confiável.
export function sendFast(msg) {
  const f = fast;
  if (!f || f.readyState !== 'open' || f.bufferedAmount > 64000) { send(msg); return; }
  if (LOSS && Math.random() < LOSS) return;
  const data = JSON.stringify(msg);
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
      if (msg && typeof msg === 'object') receive(msg);
    };
  } catch { fast = null; }
  checkRelay(c);
}

function closeFast() {
  if (fast) try { fast.close(); } catch { /* ignora */ }
  fast = null;
}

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
        return;
      }
    } catch { return; }
    await new Promise((ok) => setTimeout(ok, 1500));
  }
}


// ---------- Diagnóstico na tela (mostra cada passo da conexão; some quando conecta) ----------
let diagEl = null;
export function diag(m) {
  try {
    console.log('[NET]', m);
    if (!diagEl) {
      diagEl = document.createElement('div');
      diagEl.style.cssText = 'position:fixed;left:0;right:0;bottom:0;max-height:40vh;overflow:auto;z-index:99999;background:rgba(0,0,0,.85);color:#0f0;font:11px monospace;padding:4px;white-space:pre-wrap;pointer-events:auto';
      diagEl.onclick = () => { diagEl.style.display = 'none'; };
      document.body.appendChild(diagEl);
    }
    diagEl.style.display = 'block';
    const t = (performance.now() / 1000).toFixed(1);
    diagEl.textContent += `[${t}s] ${m}
`;
    diagEl.scrollTop = 1e9;
  } catch { /* ignora */ }
}
function diagHide() { if (diagEl) setTimeout(() => { if (diagEl) diagEl.style.display = 'none'; }, 3000); }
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
      if (pc.iceConnectionState === 'failed') diag('BUG: ICE FALHOU - sem caminho entre os aparelhos. Precisa de servidor TURN (NET.iceServers no config.js).');
    });
    pc.addEventListener('connectionstatechange', () => diag(`${who}: conexão = ${pc.connectionState}`));
  }, 50);
  setTimeout(() => clearInterval(iv), 10000);
}

// ---------- Host ----------
export async function host(handlers) {
  leave();
  h = handlers; role = 'host';
  // O prazo conta desde o toque: cobre o carregamento do PeerJS e a resposta do servidor (o código).
  diag('host: criando sala...');
  joinTimer = setTimeout(() => fail('server'), NET.joinTimeout * 1000);
  try { await loadLib(); } catch { return fail('server'); }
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
      c.send({ t: 'welcome' });
      openFast(c);
      touch();
      if (again) back(); else { startTimer(); h.ready?.(); }
    } else if (c === conn) receive(msg);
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
  try { await loadLib(); } catch { return fail('server'); }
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
      openFast(c);
      touch();
      if (started) back();
      else { started = true; clearTimeout(joinTimer); startTimer(); h.ready?.(); }
    } else if (c === conn) receive(msg);
  });
  c.on('close', () => { if (c === conn) goLost(); });
  c.on('error', () => { if (c === conn) goLost(); });
}

// ---------- Comum ----------
function receive(msg) {
  touch();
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
  diag('CONECTADO!'); diagHide();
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
  clk = 0; clkOk = false; samples = []; relay = false;
}
