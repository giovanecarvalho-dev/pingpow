// Cloudflare Worker: entrega pro jogo credenciais temporárias (24 h) do TURN da Cloudflare (NET.turnUrl no js/config.js).
// O TURN só entra quando os celulares não conseguem se ligar direto (o comum no 4G). O da Cloudflare atende do lugar
// mais perto de cada celular (no Brasil: Rio, São Paulo, Fortaleza…) e leva a partida pela rede dela, em vez de ir até
// Paris (~400 ms de ping na partida pelo de lá; daqui até a Cloudflare do Rio são ~65 ms).
// A chave do TURN fica só aqui, como segredo do Worker: nunca no repositório (ele é público).
// Grátis até 1.000 GB/mês (conta só o que sai da Cloudflare pros celulares). Uma partida passando pelo servidor gasta
// uns 100 MB por hora: o grátis dá pra ~10.000 horas por mês.
//
// Como pôr no ar (uma vez só):
//  1. dash.cloudflare.com → menu Realtime → TURN Server → Create. Copie as duas coisas que aparecem: o ID
//     ("Turn Token ID") e o token ("API Token"). O token só aparece nessa hora.
//  2. Workers & Pages → Create → Worker ("Start with Hello World") → dê um nome (ex.: pingpow-turn) → Deploy.
//  3. "Edit code": apague tudo, cole este arquivo inteiro e clique em Deploy.
//  4. No Worker: Settings → Variables and Secrets → Add, do tipo Secret (um de cada vez):
//       TURN_KEY_ID    = o ID do passo 1
//       TURN_KEY_TOKEN = o token do passo 1
//  5. Abra o endereço do Worker (https://pingpow-turn.<sua-conta>.workers.dev) no navegador: tem que aparecer
//     {"iceServers":[...]}. Se aparecer um erro, ele diz o que falta.
//  6. Cole esse endereço em NET.turnUrl (js/config.js) e publique uma versão nova (python3 tools/release.py ...).
//  7. Alerta de gasto (a Cloudflare não tem teto pro TURN): Billing → Billable Usage → Create budget alert, US$ 1.
//     Se um dia chegar o email, apague a chave do TURN (passo 1): o jogo volta sozinho pro TURN de reserva (Europa).
//  Pra conferir: ?debug=1&relay=1 nos dois aparelhos força a partida a passar pelo TURN; o ping aparece com
//  "servidor" embaixo, e netDebug.state() mostra ice: 'cloudflare' e via: turn:turn.cloudflare.com…
//
// Só o jogo publicado (e o servidor local dos testes) pode pedir credenciais pelo navegador. Pra outro endereço,
// crie a variável ALLOWED_ORIGINS (tipo Text) com os endereços separados por vírgula.

const ORIGINS = ['https://giovanecarvalho-dev.github.io'];
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const TTL = 86400; // s (máximo da Cloudflare: 48 h). O jogo reaproveita por 6 h, então a partida tem 18 h de folga.
// Endereços que vão pro jogo: STUN, TURN por UDP (3478 e 443) e por TLS na 443 (passa em rede que só deixa HTTPS).
// Menos endereços = conexão mais rápida.
const KEEP = [/^stun:[^?]+:3478$/, /^turn:[^?]+:(3478|443)\?transport=udp$/, /^turns:[^?]+:443\?transport=tcp$/];

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin');
    const extra = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
    if (origin && !ORIGINS.includes(origin) && !extra.includes(origin) && !LOCAL.test(origin)) {
      return new Response('origem não permitida: ' + origin, { status: 403 });
    }
    const cors = { 'Access-Control-Allow-Origin': origin || '*', Vary: 'Origin' };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET' } });
    if (req.method !== 'GET') return new Response('só GET', { status: 405, headers: cors });
    const id = (env.TURN_KEY_ID || '').trim(), token = (env.TURN_KEY_TOKEN || '').trim();
    if (!id || !token) return new Response('faltam os segredos TURN_KEY_ID e TURN_KEY_TOKEN (passo 4)', { status: 500, headers: cors });

    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(id)}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: TTL }),
    });
    if (!r.ok) return new Response(`o TURN da Cloudflare respondeu ${r.status}: confira os segredos (passo 4)`, { status: 502, headers: cors });
    const { iceServers } = await r.json();
    const list = [].concat(iceServers || []).filter((s) => s && s.urls).map((s) => {
      const all = [].concat(s.urls), urls = all.filter((u) => KEEP.some((k) => k.test(u)));
      return { ...s, urls: urls.length ? urls : all };
    });
    return Response.json({ iceServers: list, ttl: TTL }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
  },
};
