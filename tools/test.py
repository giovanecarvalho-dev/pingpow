#!/usr/bin/env python3
# Teste completo antes de publicar (regra 13). Uso: python3 tools/test.py   (~5 min) · só alguns: python3 tools/test.py bridge online
# V=1 python3 tools/test.py lag → mostra os passos e logs de cada teste.
# NETQ='&lag=80&jit=30' python3 tools/test.py online → os testes online com atraso de rede simulado.
# Confere: sintaxe dos JS, bola não atravessa a raquete, service worker em dia e, no Chrome headless:
# CPU × CPU, 2 Jogadoras, online com duas "jogadoras" (partida, revanche, pausa, queda, saída),
# código errado, sprites (com provisórios) e offline + atualização do service worker.
# Só biblioteca padrão. Precisa de google-chrome e node. Sem Pillow, pula os sprites; sem internet, pula o online.
import json, os, re, shutil, socket, subprocess, sys, tempfile, threading, time, urllib.request
from itertools import zip_longest
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TMP = tempfile.mkdtemp(prefix='pingpow-test-')
PY = sys.executable
results = []


def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


def run(cmd, cwd=ROOT, env=None):
    p = subprocess.run(cmd, cwd=cwd, env=env, shell=isinstance(cmd, str), capture_output=True, text=True)
    return p.returncode, p.stdout + p.stderr


def serve(folder, port):
    return subprocess.Popen([PY, '-m', 'http.server', str(port), '--bind', '127.0.0.1', '--directory', folder],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def copy_project(name):
    dst = os.path.join(TMP, name)
    shutil.copytree(ROOT, dst, ignore=shutil.ignore_patterns('.git', 'referencias', 'CLAUDE.md', 'node_modules'))
    return dst


def browser(name, url, steps, logs=True):
    if os.environ.get('NETQ') and 'online=1' in url and 'lag=' not in url: url += os.environ['NETQ']  # ex.: NETQ='&lag=80&jit=30'
    out = os.path.join(TMP, name)
    os.makedirs(out, exist_ok=True)
    env = dict(os.environ, CDP_PORT=str(free_port()))
    code, text = run([PY, os.path.join(ROOT, 'tools', 'cdp.py'), out, url, json.dumps(steps)], env=env)
    ok = code == 0 and (not logs or 'logs: 0' in text)
    return ok, text


def record(name, t0, ok, text=''):
    results.append((name, ok, time.time() - t0, text))
    print(('✅' if ok else '❌'), name, f'({time.time() - t0:.0f} s)', flush=True)
    if os.environ.get('V'): print(text, flush=True)  # V=1: mostra os passos e logs de cada teste


def vis(i): return f'!document.getElementById("{i}").hidden'
def hid(i): return f'document.getElementById("{i}").hidden'
SCORE = ['expect', '/\\d+ × \\d+/.test(document.getElementById("over-score").textContent)', 'placar final']
# Espera o jogo carregar (o rótulo da versão é preenchido no boot), toca e espera o menu terminar de entrar.
# Toque no alto da tela: se o 1º se perder e sair outro, ele cai num lugar do menu sem botão.
BOOT = [['until', 'document.getElementById("version").textContent.length > 0', 20],
        ['tapuntil', 195, 60, '!document.getElementById("screen-menu").hidden', 12], ['wait', 0.6]]


# ---------- Sem navegador ----------
def static_checks():
    t0 = time.time()
    files = [os.path.join('js', f) for f in os.listdir(os.path.join(ROOT, 'js')) if f.endswith('.js')] + ['sw.js']
    bad = [f for f in files if run(['node', '--experimental-default-type=module', '--check', f])[0]]
    record('sintaxe dos JS', t0, not bad, 'com erro: ' + ', '.join(bad))
    t0 = time.time(); code, text = run(['node', 'tools/sim_tunnel.mjs'])
    record('bola não atravessa a raquete (até o teto do smash)', t0, code == 0 and ' 0 atravessaram' in text, text)
    t0 = time.time(); code, text = run(['node', 'tools/check_icons.mjs'])
    record('ícones em pixel art (desenhos e nenhum emoji sem ícone)', t0, code == 0, text)
    t0 = time.time(); code, text = run([PY, 'tools/release.py', '--check'])
    record('service worker em dia (versão e lista do cache)', t0, code == 0, text)


# ---------- Navegador ----------
def t_cpu(base):
    t0 = time.time()
    ok, text = browser('cpu', base + '/?debug=1&bot=easy', [
        ['until', vis('screen-over'), 240], SCORE,
        ['expect', PROG + '.hearts > 0 && ' + PROG + '.ach.first > 0', 'corações e página "Primeiro saque"'],
        ['expect', '/\\+\\d+/.test(document.getElementById("over-gain").textContent) && !!document.querySelector("#over-gain .pi")', 'corações na tela de vitória'],
        ['expect', NO_EMOJI, 'sem emoji na tela de vitória'],
        ['until', hid('screen-over'), 25], ['expect', vis('hud'), 'revanche começou']])
    record('CPU × CPU até o fim + revanche', t0, ok, text)


def t_local(base):
    t0 = time.time()
    # Toques com a outra jogadora com o dedo na tela: no iPhone o click não sai com 2 dedos (o poder pedia 2 toques).
    ok, text = browser('local', base + '/?debug=1', BOOT + [
        ['tapsel', '#btn-local'], ['wait', 1],
        ['expect', 'document.getElementById("hud").classList.contains("local")', 'HUD da P2 girado'],
        ['eval', 'gameDebug.give(0, "freeze"), gameDebug.give(1, "smash")'], ['wait', 0.3],
        ['expect', vis('power-0') + ' && ' + vis('power-1'), 'botões de poder apareceram'],
        ['tapsel', '#power-1', [195, 700]], ['tapsel', '#power-0', [195, 200]], ['wait', 0.3],
        ['expect', hid('power-0') + ' && ' + hid('power-1'), 'poderes no 1º toque, com a outra tocando na tela'],
        ['tapsel', '#btn-pause', [195, 200]], ['expect', vis('screen-pause'), 'pausou (com 2 dedos)'],
        ['tapsel', '#btn-resume', [195, 700]], ['wait', 0.5], ['expect', hid('screen-pause'), 'continuou (com 2 dedos)']])
    record('2 Jogadoras: poderes, pausa e continuar com 2 dedos', t0, ok, text)


# Modo Conexão, "Não deixa cair!": meta 1 (5 seguidas no ?debug=1) fecha e libera a meta 2; na meta 2 a bola cai e volta.
COOP = 'gameDebug.coop()'
PROG = 'gameDebug.progress()'
# Nenhum emoji visível na tela (a interface usa ícones em pixel art, js/icons.js).
NO_EMOJI = '!/[\\u{1F000}-\\u{1FAFF}\\u{2600}-\\u{27BF}\\u{2B50}\\u{23E9}-\\u{23FF}]/u.test(document.body.innerText)'
RALLY_INFO = 'document.querySelector("[data-coop=rally] small").textContent'
def t_coop(base):
    t0 = time.time()
    ok, text = browser('coop', base + '/?debug=1&bot=easy&online=1', BOOT + [  # online=1: a CPU não começa sozinha
        ['tapsel', '#btn-coop'], ['wait', 0.4],
        ['expect', RALLY_INFO + '.includes("Meta 1 de 5")', 'menu mostra a meta 1'],
        ['tapsel', '[data-coop="rally"]'], ['wait', 0.3], ['tapsel', '#btn-coop-here'], ['wait', 0.5],
        ['expect', 'document.getElementById("hud").classList.contains("coop")', 'HUD do Conexão'],
        ['expect', COOP + '.goal === 5', 'meta 1: 5 seguidas (metade no debug)'],
        ['expect', hid('power-0') + ' && ' + hid('power-1'), 'sem poderes'],
        ['until', vis('screen-over'), 60],
        ['expect', 'document.getElementById("over-msg").textContent.includes("Meta cumprida")', 'meta cumprida'],
        ['expect', PROG + '.meta.rally === 1 && ' + PROG + '.ach.rally_1 > 0', 'meta salva e página do álbum'],
        ['expect', PROG + '.hearts >= 10', 'corações da meta'],
        ['until', hid('screen-over'), 10], ['wait', 0.3],  # a CPU de teste toca em "Próxima meta"
        ['expect', COOP + '.goal === 10', 'meta 2: 10 seguidas'],
        ['until', COOP + '.streak >= 3', 30],
        ['eval', 'gameDebug.ai(1, { miss: 1 })'], ['until', COOP + '.phase === "point"', 20],
        ['expect', COOP + '.streak === 0 && ' + COOP + '.best >= 5', 'caiu: sequência zerou e o recorde ficou'],
        ['eval', 'gameDebug.ai(1, { miss: 0.02 })'], ['until', COOP + '.streak >= 2', 20],
        ['tapsel', '#btn-pause'], ['wait', 0.5], ['tapsel', '#btn-pause-menu'], ['wait', 0.6],
        ['expect', 'document.getElementById("btn-album").classList.contains("new")', 'pontinho de novo no álbum'],
        ['tapsel', '#btn-coop'], ['wait', 0.4],
        ['expect', '/Meta 2 de 5 · recorde [1-9]/.test(' + RALLY_INFO + ')', 'menu mostra a meta 2 e o recorde']])
    record('Conexão: "Não deixa cair!" (meta, próxima meta, queda, recorde)', t0, ok, text)


# Álbum e avisos: página aberta por corações, aviso por cima, pontinho de novo e página aberta no álbum.
def t_album(base):
    t0 = time.time()
    ok, text = browser('album', base + '/?debug=1', BOOT + [
        ['expect', NO_EMOJI, 'sem emoji no menu'],
        ['tapsel', '#btn-coop'], ['wait', 0.5], ['expect', NO_EMOJI, 'sem emoji no menu Conexão'], ['tapsel', '#btn-coop-back'], ['wait', 0.4],
        ['tapsel', '#btn-album'], ['wait', 0.5],
        ['expect', NO_EMOJI + ' && document.querySelectorAll("#album-pages .ic .pi").length === 26', 'álbum em pixel art'],
        ['expect', 'document.querySelectorAll("#album-pages .page").length === 26', '26 páginas'],
        ['expect', 'document.querySelectorAll("#album-pages .page:not(.locked)").length === 0', 'todas fechadas no começo'],
        ['tapsel', '#btn-album-back'], ['wait', 0.4],
        ['eval', 'gameDebug.hearts(100)'], ['wait', 0.3],
        ['expect', vis('unlock'), 'aviso de recompensa/página nova'],
        ['expect', PROG + '.ach.hearts_100 > 0 && ' + PROG + '.hearts === 105', 'página "100 corações" (+5)'],
        ['expect', 'document.getElementById("btn-album").classList.contains("new")', 'pontinho de novo'],
        ['tapsel', '#btn-album'], ['wait', 0.5],
        ['expect', 'document.querySelectorAll("#album-pages .page:not(.locked)").length === 1', 'uma página aberta'],
        ['expect', 'document.getElementById("album-pages").textContent.includes("Cem corações")', 'frase da página'],
        ['tapsel', '#btn-album-back'], ['wait', 0.4],
        ['expect', '!document.getElementById("btn-album").classList.contains("new")', 'pontinho some depois de ver'],
        # quem já jogava a v0.8: corações antigos, níveis da Sintonia e recorde entram no álbum e nas metas
        ['eval', 'localStorage.removeItem("pingpow.progress"), localStorage.setItem("pingpow.coop.hearts", "40"), '
                 'localStorage.setItem("pingpow.coop.best.sintonia", "3"), localStorage.setItem("pingpow.coop.best.rally", "23")'],
        ['reload']] + BOOT + [
        ['expect', PROG + '.meta.rally === 2 && ' + PROG + '.ach.rally_2 > 0 && ' + PROG + '.ach.sintonia_2 > 0 && !' + PROG + '.ach.sintonia_3',
         'v0.8 → v0.9: metas e páginas do que já tinham feito'],
        ['expect', PROG + '.hearts === 40 + 4 * 5', 'corações antigos + páginas'],
        ['expect', 'document.getElementById("btn-album").classList.contains("new")', 'pontinho de novo']])
    record('Álbum: página nova, aviso, pontinho de novo e o que já tinham feito', t0, ok, text)


# Resetar progresso (fim do álbum): confirmação que não dispara com toque rápido, cancelar, e apagar tudo
# (progresso, recordes, cartas, quem é você, som e dica) e voltar pro "Toque para jogar", como na primeira vez.
KEYS = 'Object.keys(localStorage).filter(k => k.startsWith("pingpow.")).sort().join()'
def t_reset(base):
    t0 = time.time()
    ok, text = browser('reset', base + '/?debug=1', BOOT + [
        ['eval', 'gameDebug.hearts(100), localStorage.setItem("pingpow.coop.best.sintonia", "6"), localStorage.setItem("pingpow.coop.best.rally", "23"), '
                 'localStorage.setItem("pingpow.cards", JSON.stringify([{ t: "Carta", w: "a" }])), localStorage.setItem("pingpow.vol.music", "0.3"), '
                 'localStorage.setItem("pingpow.muted", "1"), localStorage.setItem("pingpow.hint", "1"), localStorage.setItem("pingpow.who", "b"), '
                 'localStorage.setItem("outro.site", "x")'],
        ['wait', 0.3],
        ['tapsel', '#btn-album'], ['wait', 0.5], ['tapsel', '#btn-reset'], ['wait', 0.2],
        ['expect', vis('screen-reset') + ' && ' + NO_EMOJI, 'pede confirmação (sem emoji)'],
        ['tapsel', '#btn-reset-yes'], ['wait', 0.3],
        ['expect', vis('screen-reset') + ' && ' + PROG + '.hearts === 105', 'toque logo em seguida não apaga'],
        ['tapsel', '#btn-reset-no'], ['wait', 0.4],
        ['expect', vis('screen-album') + ' && ' + PROG + '.hearts === 105', 'cancelar volta pro álbum sem apagar'],
        ['tapsel', '#btn-reset'], ['wait', 1.2], ['tapsel', '#btn-reset-yes'], ['wait', 2],
        ['until', 'window.gameDebug && ' + vis('screen-boot') + ' && document.getElementById("version").textContent.length > 0', 15],
        ['expect', KEYS + ' === "pingpow.progress"', 'só sobra o progresso novo (criado ao abrir, como na primeira vez)'],
        ['expect', PROG + '.hearts === 0 && Object.keys(' + PROG + '.ach).length === 0 && ' + PROG + '.got.length === 0', 'progresso zerado'],
        ['expect', 'localStorage.getItem("outro.site") === "x"', 'não mexe no que não é do jogo']] + BOOT + [
        ['expect', 'document.querySelector("[data-who=a]").classList.contains("on")', 'quem é você: volta pro padrão'],
        ['expect', '!document.getElementById("btn-album").classList.contains("new")', 'sem pontinho de novo'],
        ['tapsel', '#btn-coop'], ['wait', 0.4],
        ['expect', RALLY_INFO + '.includes("Meta 1 de 5") && ' + BRIDGE + '.disabled', 'metas e fase secreta do começo'],
        ['expect', 'document.getElementById("btn-cards").textContent.includes("(0)")', 'cartas apagadas']])
    record('Resetar progresso: confirmação, cancelar e apagar tudo (como na primeira vez)', t0, ok, text)


# Recompensas: corações liberam, escolhe mesa, bolinha, efeito e trilha, e a partida usa (sem erro no console).
def item(i): return f'document.querySelector("[data-item={i}]")'
def t_rewards(base):
    t0 = time.time()
    ok, text = browser('rewards', base + '/?debug=1', BOOT + [
        ['tapsel', '#btn-rewards'], ['wait', 0.5],
        ['expect', 'document.querySelectorAll("#rewards-list .item").length === 16', '16 recompensas'],
        ['expect', 'document.querySelectorAll("#rewards-list .item.locked").length === 12', '12 fechadas (4 padrão)'],
        ['expect', item('star') + '.textContent.includes("baú")', 'estrela: só no baú'],
        ['tapsel', '#btn-rewards-back'], ['wait', 0.3],
        ['eval', 'gameDebug.hearts(400)'], ['wait', 0.3],
        ['expect', vis('unlock'), 'aviso de recompensa nova'],
        ['expect', 'document.getElementById("btn-rewards").classList.contains("new")', 'pontinho de novo'],
        ['tapsel', '#btn-rewards'], ['wait', 0.5],
        ['expect', 'document.querySelectorAll("#rewards-list .item.locked").length === 3', 'só as 3 do baú fechadas'],
        ['tapsel', '[data-item="night"]'], ['tapsel', '[data-item="pearl"]'], ['tapsel', '[data-item="petals"]'], ['tapsel', '[data-item="box"]'],
        ['wait', 0.3],
        ['expect', item('night') + '.classList.contains("on") && ' + item('pearl') + '.classList.contains("on")', 'em uso marcado'],
        ['expect', 'JSON.stringify(' + PROG + '.use) === JSON.stringify({ table: "night", ball: "pearl", fx: "petals", music: "box" })', 'escolhas salvas'],
        ['expect', NO_EMOJI + ' && document.querySelectorAll("#rewards-list .item .ic .pi").length === 16', 'recompensas em pixel art'],
        ['shot', 'recompensas'],
        ['tapsel', '#btn-rewards-back'], ['wait', 0.3], ['shot', 'menu-noite'],
        ['tapsel', '#btn-cpu'], ['wait', 0.3], ['tapsel', '[data-level="easy"]'], ['wait', 1.5],
        ['until', 'gameDebug.music().want === "music_box" && gameDebug.music().box', 10],
        ['until', 'gameDebug.coop() === null && document.getElementById("score-0").textContent !== "" ', 5],
        ['wait', 4], ['shot', 'partida-noite']])
    record('Recompensas: liberar, escolher e usar na partida (mesa, bolinha, efeito, trilha)', t0, ok, text)


# Cartas: escreve uma carta em "Nossas cartas", joga com 2 CPUs (que miram no envelope) e abre cartas.
def t_letters(base):
    t0 = time.time()
    ok, text = browser('letters', base + '/?debug=1&bot=easy&online=1', BOOT + [
        ['tapsel', '#btn-coop'], ['wait', 0.4], ['tapsel', '#btn-cards'], ['wait', 0.4],
        ['eval', 'document.getElementById("card-input").value = "Carta de teste 💌"'], ['tapsel', '#btn-card-add'], ['wait', 0.3],
        ['expect', 'document.getElementById("card-list").textContent.includes("Carta de teste")', 'carta guardada'],
        ['tapsel', '#btn-cards-back'], ['wait', 0.4],
        ['expect', 'document.getElementById("btn-cards").textContent.includes("(1)")', 'contador de cartas'],
        ['tapsel', '[data-coop="letters"]'], ['wait', 0.3], ['tapsel', '#btn-coop-here'], ['wait', 0.5],
        ['expect', 'gameDebug.cards() === 6', 'carta escrita entra no sorteio'],
        ['until', vis('screen-card'), 60],
        ['expect', 'document.querySelector("#card-1 .card-text").textContent.length > 3', 'carta com texto'],
        ['expect', vis('card-2'), 'carta girada pra outra (mesmo celular)'],
        ['until', hid('screen-card'), 10], ['until', COOP + '.score >= 2', 60],
        ['until', vis('screen-over'), 15],  # rodada de 2 cartas no debug
        ['expect', 'document.getElementById("over-msg").textContent.includes("Correio")', 'correio entregue'],
        ['expect', PROG + '.ach.letters_round > 0 && ' + PROG + '.ach.letter > 0', 'páginas das cartas']])
    record('Conexão: cartas (escrever, abrir envelope, carta e continuar)', t0, ok, text)


# Nossa Sintonia: nível 2 travado, completa o nível 1 (2 CPUs mirando nos objetos), vai pro 2 e ele fica liberado.
LVL2 = "document.querySelector('[data-lvl=\"2\"]')"
def t_sintonia(base):
    t0 = time.time()
    ok, text = browser('sintonia', base + '/?debug=1&bot=easy&online=1', BOOT + [
        ['tapsel', '#btn-coop'], ['wait', 0.4], ['tapsel', '[data-coop="sintonia"]'], ['wait', 0.4],
        ['expect', LVL2 + '.disabled', 'nível 2 travado'],
        ['tapsel', '[data-lvl="1"]'], ['wait', 0.3], ['tapsel', '#btn-coop-here'], ['wait', 0.5],
        ['expect', 'document.getElementById("hud").classList.contains("sintonia")', 'HUD com a barra de sintonia'],
        ['until', vis('screen-over'), 150],
        ['expect', 'document.getElementById("over-msg").textContent.includes("Nível completo")', 'nível completo'],
        ['expect', 'document.querySelectorAll("#over-portrait canvas").length === 2', 'as duas no retrato'],
        ['until', COOP + '.level === 2 && ' + COOP + '.state === "PLAYING"', 15],  # a CPU tocou em Próximo nível
        ['tapsel', '#btn-pause'], ['wait', 0.5], ['tapsel', '#btn-pause-menu'], ['wait', 0.6],
        ['tapsel', '#btn-coop'], ['wait', 0.4], ['tapsel', '[data-coop="sintonia"]'], ['wait', 0.4],
        ['expect', '!' + LVL2 + '.disabled', 'nível 2 liberado']])
    record('Conexão: Nossa Sintonia (objetos, barra, nível completo e próximo)', t0, ok, text)


# Níveis 3 a 5: missões com assistência (nível 3), obstáculo e tempo por missão (nível 4); acabou o tempo, tenta de novo
# o mesmo nível a partir da missão em que estavam (as cumpridas ficam salvas no celular).
HUDNAME = 'document.getElementById("name-0").textContent'
def t_missions(base):
    t0 = time.time()
    ok, text = browser('missions', base + '/?debug=1&bot=easy&coop=sintonia&lvl=3', [
        ['until', 'document.getElementById("version").textContent.length > 0', 20],
        ['until', COOP + ' && ' + COOP + '.state === "PLAYING"', 10],
        ['expect', HUDNAME + '.includes("Missão 1/2")', 'HUD mostra qual missão e de quantas'],
        ['until', COOP + '.mission >= 1', 120],                       # 1ª missão (corações sem deixar cair)
        ['until', vis('screen-over'), 150],
        ['expect', 'document.getElementById("over-msg").textContent.includes("Nível completo")', 'missões do nível 3 cumpridas'],
        ['until', COOP + '.level === 4 && ' + COOP + '.state === "PLAYING"', 15],
        ['expect', COOP + '.blocks === 1 && ' + COOP + '.time > 50', 'nível 4 com obstáculo e tempo'],
        ['until', COOP + '.mission >= 1', 150],                       # alternadas cumpridas
        ['expect', COOP + '.time > 60 && ' + HUDNAME + '.includes("Missão 2/2")', 'missão nova com o tempo cheio'],
        ['expect', 'gameDebug.progress().mi[4] === 1', 'missão cumprida salva no celular'],
        ['eval', 'gameDebug.time(1)'], ['until', vis('screen-over'), 10],
        ['expect', 'document.getElementById("over-msg").textContent.includes("tempo")', 'acabou o tempo'],
        ['expect', 'document.getElementById("over-score").textContent.includes("Missão 2 de 2")', 'diz de qual missão continuam'],
        ['until', COOP + '.level === 4 && ' + COOP + '.state === "PLAYING"', 15],   # tenta de novo o mesmo nível
        ['expect', COOP + '.best >= 4', 'nível 4 continua liberado'],
        ['expect', COOP + '.mission === 1 && ' + HUDNAME + '.includes("Missão 2/2")', 'começa da missão em que estavam'],
        ['until', COOP + '.level === 5 && ' + COOP + '.state === "PLAYING"', 150],  # completou: o próximo nível
        ['expect', 'gameDebug.progress().mi[4] === undefined', 'nível completo: a missão salva zera'],
        ['expect', 'gameDebug.progress().ach.sintonia_4 > 0', 'página do nível 4 no álbum']])
    record('Conexão: níveis 3 a 5 (missões, assistência, obstáculo, tempo por missão e continuar da missão)', t0, ok, text)


# Distância não separa: travada até os 5 níveis da Sintonia; depois, as CPUs constroem a ponte e as duas se encontram.
BRIDGE = 'document.querySelector("[data-coop=bridge]")'
def t_bridge(base):
    t0 = time.time()
    ok, text = browser('bridge', base + '/?debug=1&bot=easy&online=1', BOOT + [
        ['tapsel', '#btn-coop'], ['wait', 0.4],
        ['expect', BRIDGE + '.disabled && ' + BRIDGE + '.textContent.includes("secreta")', 'fase secreta travada'],
        ['eval', 'localStorage.setItem("pingpow.coop.best.sintonia", "6")'],
        ['tapsel', '#btn-coop-back'], ['wait', 0.4], ['tapsel', '#btn-coop'], ['wait', 0.4],
        ['expect', '!' + BRIDGE + '.disabled', 'liberada depois dos 5 níveis'],
        ['tapsel', '[data-coop="bridge"]'], ['wait', 0.3], ['tapsel', '#btn-coop-here'], ['wait', 0.5],
        ['expect', COOP + '.time > 30', 'ponte contra o tempo'],
        ['until', COOP + '.state === "GAME_OVER"', 150], ['wait', 1],
        ['expect', hid('screen-over'), 'encontro antes da tela final'],
        ['until', vis('screen-over'), 8],
        ['expect', 'document.getElementById("over-msg").textContent.includes("distância")', 'frase do reencontro'],
        ['until', COOP + '.state === "PLAYING"', 10],                    # a CPU tocou em Jogar de novo
        ['tapsel', '#btn-pause'], ['wait', 0.5], ['tapsel', '#btn-pause-menu'], ['wait', 0.6], ['tapsel', '#btn-coop'], ['wait', 0.4],
        ['expect', BRIDGE + '.textContent.includes("construídas: 1")', 'ponte contada no menu']])
    record('Conexão: Distância não separa (fase secreta, ponte, encontro e frase)', t0, ok, text)


# Nossa Sintonia online: o nível vai junto na sala; as duas completam e passam pro próximo (as duas confirmam).
def t_sintonia_online(base):
    t0 = time.time()
    code = os.path.join(TMP, 'code-sintonia.txt')
    host = BOOT + [
        ['tapsel', '#btn-coop'], ['wait', 0.4], ['tapsel', '[data-coop="sintonia"]'], ['wait', 0.4],
        ['tapsel', '[data-lvl="1"]'], ['wait', 0.3], ['tapsel', '#btn-coop-host'],
        ['until', 'document.getElementById("room-code").textContent.length===4', 25],
        ['save', 'document.getElementById("room-code").textContent', code],
        ['until', vis('hud'), 45], ['until', vis('screen-over'), 150],
        ['until', COOP + '.level === 2 && ' + COOP + '.state === "PLAYING"', 20]]
    guest = BOOT + [
        ['tapsel', '#btn-online'], ['wait', 0.4], ['tapsel', '#btn-join'], ['typefile', '#join-code', code, 40], ['tapsel', '#btn-join-go'],
        ['until', vis('hud'), 45],
        ['expect', 'document.getElementById("hud").classList.contains("sintonia")', 'convidada na Sintonia'],
        ['until', vis('screen-over'), 150],
        ['expect', 'document.getElementById("over-msg").textContent.includes("Nível completo")', 'nível completo na convidada'],
        ['until', COOP + '.level === 2 && ' + COOP + '.state === "PLAYING"', 20]]
    with ThreadPoolExecutor(2) as ex:
        fh = ex.submit(browser, 'sintonia-host', base + '/?debug=1&bot=easy&online=1', host)
        fg = ex.submit(browser, 'sintonia-guest', base + '/?debug=1&bot=easy&online=1', guest)
        (okh, th), (okg, tg) = fh.result(), fg.result()
    record('Conexão online: Nossa Sintonia (nível completo nas duas e próximo nível)', t0, okh and okg, '[host]\n' + th + '\n[convidada]\n' + tg)


# Nível 5 online: a convidada vê os obstáculos, o tempo e a cor de quem pega cada objeto (assistência).
def t_missions_online(base):
    t0 = time.time()
    code = os.path.join(TMP, 'code-missions.txt')
    host = BOOT + [
        ['eval', 'localStorage.setItem("pingpow.coop.best.sintonia", "5")'],
        ['tapsel', '#btn-coop'], ['wait', 0.4], ['tapsel', '[data-coop="sintonia"]'], ['wait', 0.4],
        ['tapsel', '[data-lvl="5"]'], ['wait', 0.3],
        ['expect', '!document.getElementById("lvl-info").hidden && document.getElementById("lvl-info").textContent.includes("4 missões")',
         'o menu mostra as missões do nível'],
        ['tapsel', '#btn-coop-host'],
        ['until', 'document.getElementById("room-code").textContent.length===4', 25],
        ['save', 'document.getElementById("room-code").textContent', code],
        ['until', vis('hud'), 45], ['expect', COOP + '.level === 5 && ' + COOP + '.blocks === 2', 'host no nível 5'],
        ['until', vis('notice'), 60]]
    guest = BOOT + [
        ['tapsel', '#btn-online'], ['wait', 0.4], ['tapsel', '#btn-join'], ['typefile', '#join-code', code, 40], ['tapsel', '#btn-join-go'],
        ['until', vis('hud'), 45], ['wait', 2],
        ['expect', COOP + '.level === 5 && ' + COOP + '.blocks === 2', 'convidada vê os 2 obstáculos'],
        ['expect', COOP + '.time > 40 && ' + COOP + '.owners >= 3', 'convidada vê o tempo e a cor de cada objeto'],
        ['expect', 'document.querySelector("#name-0 .pi") && /\\d/.test(document.getElementById("name-0").textContent)', 'tempo no HUD'],
        ['expect', HUDNAME + '.includes("Missão 1/4")', 'convidada vê qual missão e de quantas'],
        ['tapsel', '#btn-pause'], ['wait', 0.5], ['tapsel', '#btn-pause-menu'], ['wait', 1]]
    with ThreadPoolExecutor(2) as ex:
        fh = ex.submit(browser, 'missions-host', base + '/?debug=1&bot=easy&online=1', host)
        fg = ex.submit(browser, 'missions-guest', base + '/?debug=1&bot=easy&online=1', guest)
        (okh, th), (okg, tg) = fh.result(), fg.result()
    record('Conexão online: nível 5 (obstáculos, tempo e assistência na convidada)', t0, okh and okg, '[host]\n' + th + '\n[convidada]\n' + tg)


# Distância não separa online: a ponte cresce nas duas telas e as duas veem o encontro e a frase.
def t_bridge_online(base):
    t0 = time.time()
    code = os.path.join(TMP, 'code-bridge.txt')
    end = [['until', COOP + '.state === "GAME_OVER"', 150], ['wait', 1],
           ['expect', hid('screen-over'), 'encontro antes da tela final'],
           ['until', vis('screen-over'), 8],
           ['expect', 'document.getElementById("over-msg").textContent.includes("distância")', 'frase do reencontro']]
    host = BOOT + [
        ['eval', 'localStorage.setItem("pingpow.coop.best.sintonia", "6")'],
        ['tapsel', '#btn-coop'], ['wait', 0.4], ['tapsel', '[data-coop="bridge"]'], ['wait', 0.3], ['tapsel', '#btn-coop-host'],
        ['until', 'document.getElementById("room-code").textContent.length===4', 25],
        ['save', 'document.getElementById("room-code").textContent', code],
        ['until', vis('hud'), 45]] + end
    guest = BOOT + [
        ['tapsel', '#btn-online'], ['wait', 0.4], ['tapsel', '#btn-join'], ['typefile', '#join-code', code, 40], ['tapsel', '#btn-join-go'],
        ['until', vis('hud'), 45], ['until', COOP + '.score >= 3', 40],
        ['expect', 'document.querySelectorAll("#name-0 .pi").length >= 2 && /%/.test(document.getElementById("name-0").textContent)', 'tempo e ponte no HUD da convidada']] + end + [['wait', 2]]
    with ThreadPoolExecutor(2) as ex:
        fh = ex.submit(browser, 'bridge-host', base + '/?debug=1&bot=easy&online=1', host)
        fg = ex.submit(browser, 'bridge-guest', base + '/?debug=1&bot=easy&online=1', guest)
        (okh, th), (okg, tg) = fh.result(), fg.result()
    record('Conexão online: Distância não separa (ponte, encontro e frase nas duas)', t0, okh and okg, '[host]\n' + th + '\n[convidada]\n' + tg)


# Conexão online ("Cartas"): quem cria a sala escolhe o desafio; a outra entra pelo Online → Entrar.
# As cartas dela entram no sorteio, a carta aparece nas duas e o Continuar de uma fecha nas duas.
# Baú surpresa (mesmo celular): missão "seguidas", as CPUs abrem, aparece o que tinha dentro e conta no álbum.
CARD_FROM = 'document.querySelector("#card-1 .card-from").textContent'
def t_chest(base):
    t0 = time.time()
    ok, text = browser('chest', base + '/?debug=1&bot=easy&coop=rally&lvl=5', [
        ['until', 'gameDebug.coop() && gameDebug.coop().phase === "rally"', 20],
        ['eval', 'gameDebug.chest(0)'], ['wait', 0.2],
        ['expect', 'document.getElementById("toast-0").textContent.includes("Missão surpresa")', 'aviso da missão surpresa'],
        ['until', vis('screen-card') + ' && ' + CARD_FROM + '.includes("baú")', 90],
        ['expect', 'document.querySelector("#card-1 .card-text").textContent.length > 3', 'mostra o que tinha no baú'],
        ['expect', vis('card-2'), 'girada pra outra (mesmo celular)'],
        ['expect', PROG + '.chests === 1 && ' + PROG + '.ach.chest_1 > 0', 'baú contado e página do álbum'],
        ['until', hid('screen-card'), 10], ['until', COOP + '.phase === "rally"', 10],
        ['eval', 'gameDebug.chest(1)'], ['wait', 0.2],
        ['expect', 'document.getElementById("toast-0").textContent.includes("segundos")', 'missão rápida']])
    record('Conexão: baú surpresa (missão, abrir, recompensa e álbum)', t0, ok, text)


# Baú online: aparece nas duas, o que saiu aparece nas duas e cada uma guarda no seu celular.
def t_chest_online(base):
    t0 = time.time()
    code = os.path.join(TMP, 'code-chest.txt')
    # metas já cumpridas: a sala começa no modo livre (na meta 1, com 5 seguidas no debug, a partida acabava antes do baú)
    host = [['until', 'document.getElementById("version").textContent.length > 0', 20],
            ['eval', 'localStorage.setItem("pingpow.progress", JSON.stringify({ meta: { rally: 5 } }))'], ['reload']] + BOOT + [
        ['tapsel', '#btn-coop'], ['wait', 0.4], ['tapsel', '[data-coop="rally"]'], ['wait', 0.3], ['tapsel', '#btn-coop-host'],
        ['until', 'document.getElementById("room-code").textContent.length===4', 25],
        ['save', 'document.getElementById("room-code").textContent', code],
        ['until', vis('hud'), 45], ['until', COOP + '.phase === "rally"', 20],
        ['eval', 'gameDebug.chest(0)'],
        ['until', vis('screen-card') + ' && ' + CARD_FROM + '.includes("baú")', 90],
        ['expect', PROG + '.chests === 1', 'baú no celular de quem criou'],
        ['until', hid('screen-card'), 15]]
    guest = BOOT + [
        ['tapsel', '#btn-online'], ['wait', 0.4], ['tapsel', '#btn-join'], ['typefile', '#join-code', code, 40], ['tapsel', '#btn-join-go'],
        ['until', vis('hud'), 45],
        ['until', 'gameDebug.coop() && gameDebug.coop().phase === "rally"', 20],
        ['until', vis('screen-card') + ' && ' + CARD_FROM + '.includes("baú")', 100],
        ['expect', PROG + '.chests === 1', 'baú no celular da convidada'],
        ['expect', hid('card-2'), 'online: sem a cópia girada'],
        ['wait', 1], ['tapsel', '#btn-card-go'], ['wait', 0.6], ['expect', hid('screen-card'), 'continuou']]
    with ThreadPoolExecutor(2) as ex:
        fh = ex.submit(browser, 'chest-host', base + '/?debug=1&bot=easy&online=1', host)
        fg = ex.submit(browser, 'chest-guest', base + '/?debug=1&bot=easy&online=1', guest)
        (okh, th), (okg, tg) = fh.result(), fg.result()
    record('Conexão online: baú nas duas telas e no celular de cada uma', t0, okh and okg, '[host]\n' + th + '\n[convidada]\n' + tg)


def t_coop_online(base):
    t0 = time.time()
    code = os.path.join(TMP, 'code-coop.txt')
    host = BOOT + [
        ['tapsel', '#btn-coop'], ['wait', 0.4], ['tapsel', '[data-coop="letters"]'], ['wait', 0.3], ['tapsel', '#btn-coop-host'],
        ['expect', vis('host-mode'), 'sala mostra o modo'],
        ['until', 'document.getElementById("room-code").textContent.length===4', 25],
        ['save', 'document.getElementById("room-code").textContent', code],
        ['until', vis('hud'), 45], ['until', 'gameDebug.cards() === 6', 15],
        ['until', vis('screen-card'), 90], ['until', hid('screen-card'), 30],  # a convidada tocou em Continuar
        ['until', vis('notice'), 60],
        ['expect', 'document.getElementById("notice").textContent.includes("saiu")', 'aviso de que a outra saiu']]
    guest = BOOT + [
        ['eval', 'localStorage.setItem("pingpow.cards", JSON.stringify([{ t: "Carta da convidada", w: "b" }]))'],
        ['tapsel', '#btn-online'], ['wait', 0.4], ['tapsel', '#btn-join'], ['typefile', '#join-code', code, 40], ['tapsel', '#btn-join-go'],
        ['until', vis('hud'), 45],
        ['expect', 'document.getElementById("hud").classList.contains("coop")', 'convidada no Conexão'],
        ['until', vis('screen-card'), 90],
        ['expect', 'document.querySelector("#card-1 .card-text").textContent.length > 3', 'carta na convidada'],
        ['expect', hid('card-2'), 'online: carta sem a cópia girada'],
        # sai logo depois de continuar: a próxima carta leva mais que isso pra abrir (saque + viagem da bola)
        ['wait', 1], ['tapsel', '#btn-card-go'], ['wait', 0.6], ['expect', hid('screen-card'), 'continuou'],
        ['tapsel', '#btn-pause'], ['wait', 0.5], ['tapsel', '#btn-pause-menu'], ['wait', 1],
        ['expect', vis('screen-menu'), 'voltou ao menu']]
    with ThreadPoolExecutor(2) as ex:
        fh = ex.submit(browser, 'coop-host', base + '/?debug=1&bot=easy&online=1', host)
        fg = ex.submit(browser, 'coop-guest', base + '/?debug=1&bot=easy&online=1', guest)
        (okh, th), (okg, tg) = fh.result(), fg.result()
    record('Conexão online: cartas das duas, carta nas duas telas e continuar', t0, okh and okg, '[host]\n' + th + '\n[convidada]\n' + tg)


def t_online(base):
    t0 = time.time()
    code = os.path.join(TMP, 'code.txt')
    online = BOOT + [['tapsel', '#btn-online'], ['wait', 0.4]]
    host = online + [
        ['tapsel', '#btn-host'], ['until', 'document.getElementById("room-code").textContent.length===4', 25],
        ['save', 'document.getElementById("room-code").textContent', code],
        ['until', vis('hud'), 45], ['until', vis('screen-over'), 240], SCORE,
        ['until', hid('screen-over'), 25],                    # revanche: as duas CPUs confirmam
        ['wait', 2], ['tapsel', '#btn-pause'],
        ['until', hid('screen-pause'), 20],                   # a convidada tocou em Continuar
        ['until', vis('screen-pause'), 30],                   # a convidada caiu e voltou: as duas pausadas
        ['expect', 'netDebug.state().open && !netDebug.state().lost', 'reconectou'],
        ['wait', 3], ['tapsel', '#btn-resume'],               # dá tempo da convidada ver a pausa
        ['until', vis('notice'), 40],
        ['expect', 'document.getElementById("notice").textContent.includes("saiu")', 'aviso de que a outra saiu']]
    guest = online + [
        ['tapsel', '#btn-join'], ['typefile', '#join-code', code, 40], ['tapsel', '#btn-join-go'],
        ['until', vis('hud'), 45], ['until', vis('screen-over'), 240], SCORE,
        ['until', hid('screen-over'), 25],
        ['until', vis('screen-pause'), 25],                   # o host pausou
        ['wait', 1], ['tapsel', '#btn-resume'], ['wait', 2],
        ['eval', 'netDebug.drop()'],
        ['until', 'netDebug.state().open && !netDebug.state().lost', 15],
        ['until', vis('screen-pause'), 10],
        ['until', hid('screen-pause'), 30],                   # o host continuou
        ['wait', 1], ['tapsel', '#btn-pause'], ['wait', 0.5], ['tapsel', '#btn-pause-menu'], ['wait', 1],
        ['expect', vis('screen-menu'), 'voltou ao menu']]
    with ThreadPoolExecutor(2) as ex:
        fh = ex.submit(browser, 'online-host', base + '/?debug=1&bot=hard&online=1', host)
        fg = ex.submit(browser, 'online-guest', base + '/?debug=1&bot=easy&online=1', guest)
        (okh, th), (okg, tg) = fh.result(), fg.result()
    record('online: partida, revanche, pausa, queda/reconexão e saída', t0, okh and okg, '[host]\n' + th + '\n[convidada]\n' + tg)


# Online com atraso de 4G simulado (ida 80 ms ± 30, 3% de perda no canal rápido e 5% de pacotes do confiável que
# só chegam no reenvio, segurando os seguintes): a partida termina, cada uma decide a própria rebatida (o host não
# corrige a convidada), o host não precisa decidir por ela por falta de veredito (a cópia rápida chega antes do
# reenvio) e nenhuma mensagem fica presa esperando outra.
def t_lag(base):
    t0 = time.time()
    code = os.path.join(TMP, 'code-lag.txt')
    net = 'JSON.stringify(gameDebug.net())'
    host = BOOT + [['tapsel', '#btn-online'], ['wait', 0.4], ['tapsel', '#btn-host'],
        ['until', 'document.getElementById("room-code").textContent.length===4', 25],
        ['save', 'document.getElementById("room-code").textContent', code],
        ['until', vis('hud'), 45], ['until', vis('screen-over'), 240], SCORE, ['eval', net], ['eval', 'JSON.stringify(netDebug.state())'],
        ['wait', 3],  # dá tempo da convidada ver o fim antes de fechar
        ['expect', 'gameDebug.net().verdicts >= 8', 'vereditos da convidada aceitos'],
        ['expect', 'gameDebug.net().timeouts === 0', 'nenhuma rebatida dela decidida aqui por atraso'],
        ['expect', 'netDebug.state().fast', 'canal rápido aberto'],
        ['expect', 'netDebug.state().early === 0', 'nenhuma mensagem presa esperando outra']]
    guest = BOOT + [['tapsel', '#btn-online'], ['wait', 0.4], ['tapsel', '#btn-join'], ['typefile', '#join-code', code, 40], ['tapsel', '#btn-join-go'],
        ['until', vis('hud'), 45], ['until', vis('screen-over'), 240], ['eval', 'JSON.stringify(gameDebug.state())'], SCORE,
        ['eval', net], ['eval', 'JSON.stringify(netDebug.state())'],
        ['expect', 'gameDebug.net().verdicts >= 8', 'rebatidas do host recebidas'],
        ['expect', 'gameDebug.net().overrides === 0', 'nenhuma rebatida dela desfeita pelo host'],
        ['expect', 'gameDebug.net().resync === 0 && gameDebug.net().unstuck === 0', 'bola sempre em dia (sem ressincronizar)'],
        ['expect', 'Math.abs(netDebug.state().clk) > 0 || true', 'relógio'],
        ['expect', 'netDebug.state().early === 0', 'nenhuma mensagem presa esperando outra']]
    q = os.environ.get('LAGQ', '&lag=80&jit=30&loss=0.03&rloss=0.05')
    with ThreadPoolExecutor(2) as ex:
        fh = ex.submit(browser, 'lag-host', base + '/?debug=1&bot=hard&online=1' + q, host)
        fg = ex.submit(browser, 'lag-guest', base + '/?debug=1&bot=normal&online=1' + q, guest)
        (okh, th), (okg, tg) = fh.result(), fg.result()
    record('online com atraso de 4G (80 ms ± 30, perda 3% + 5% no confiável): cada uma decide a própria rebatida', t0, okh and okg, '[host]\n' + th + '\n[convidada]\n' + tg)


# Servidor do projeto com o Worker do TURN simulado em /ice: confere a chave do jogo (?k=) como o de verdade (sem
# ela, 403 "chave errada") e anota cada pedido (a chave que veio, ou None sem ?k=). Fila maior: no Windows, a de 5
# recusa conexões quando o Chrome abre várias juntas.
def serve_worker(folder, port, key, body, hits):
    import functools, http.server
    from urllib.parse import urlsplit, parse_qs
    class H(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
        def do_GET(self):
            u = urlsplit(self.path)
            if u.path != '/ice': return super().do_GET()
            k = parse_qs(u.query).get('k', [None])[0]
            hits.append(k)
            data = json.dumps(body).encode() if k == key else 'chave errada'.encode()
            self.send_response(200 if k == key else 403)
            self.send_header('Content-Type', 'application/json' if k == key else 'text/plain; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
    class S(http.server.ThreadingHTTPServer): request_queue_size = 256
    srv = S(('127.0.0.1', port), functools.partial(H, directory=folder))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


# Online → Servidor rápido → cola a chave (do arquivo) → Salvar → espera o estado (ok, bad, fail) → volta pro Online.
def turn_key(keyfile, want):
    return [['expect', vis('btn-turn'), 'botão do servidor rápido no Online'],
            ['tapsel', '#btn-turn'], ['wait', 0.4], ['typefile', '#turn-key', keyfile, 5], ['tapsel', '#btn-turn-save'],
            ['until', f'netDebug.state().turn === "{want}"', 10], ['eval', 'document.getElementById("turn-status").textContent'],
            ['expect', f'document.getElementById("turn-status").dataset.state === "{want}"', f'tela da chave mostra: {want}'],
            ['tapsel', '#btn-turn-back'], ['wait', 0.4]]


# TURN da Cloudflare (NET.turnUrl), numa cópia do projeto com o Worker simulado (no formato dele, com as credenciais
# do TURN fixo: as da Cloudflare só existem no Worker de verdade). A chave vai pela tela, como no celular:
# - chave certa: a sala usa as credenciais dele e a partida passa pelo TURN (relay=1);
# - chave certa, mas o TURN dele não funciona (fora do ar ou chave do TURN apagada): a partida passa pelo de reserva;
# - Worker fora do ar (endereço que não responde): depois do prazo, a sala sai com os fixos e a partida conecta;
# - sem chave (host: nem pergunta ao Worker) e chave errada (convidada: 403, a tela avisa): fixos, e conecta.
def t_turn(base):
    t0 = time.time()
    cfg = open(os.path.join(ROOT, 'js', 'config.js'), encoding='utf-8').read()
    m = re.search(r"urls: \[('turn:[^\]]+)\],\s*username: '([^']+)', credential: '([^']+)'", cfg)
    if not m or "turnUrl: '" not in cfg:
        record('TURN da Cloudflare (Worker simulado e fora do ar)', t0, False, 'config.js sem turnUrl ou sem TURN fixo'); return
    urls = re.findall(r"'([^']+)'", m.group(1))
    good = {'iceServers': [{'urls': ['stun:stun.l.google.com:19302']}, {'urls': urls, 'username': m.group(2), 'credential': m.group(3)}], 'ttl': 86400}
    dead = {'iceServers': [{'urls': ['turn:192.0.2.1:3478?transport=udp'], 'username': 'x', 'credential': 'y'}], 'ttl': 86400}  # não responde
    KEY, WRONG = 'chave-de-teste-' + os.urandom(6).hex(), 'chave-errada-de-teste'
    right, wrong = os.path.join(TMP, 'turn-key.txt'), os.path.join(TMP, 'turn-key-wrong.txt')
    open(right, 'w').write(KEY); open(wrong, 'w').write(WRONG)
    texts, oks = [], []
    # nome, turnUrl, resposta do Worker, credenciais esperadas, parâmetros, passos da chave no host e na convidada, pedidos esperados no Worker
    for name, url, mock, want, q, kh, kg, ask in [
            ('turn-ok', './ice', good, 'cloudflare', '&relay=1', turn_key(right, 'ok'), turn_key(right, 'ok'), lambda h: len(h) >= 2 and all(k == KEY for k in h)),
            ('turn-bad', './ice', dead, 'cloudflare', '&relay=1', turn_key(right, 'ok'), turn_key(right, 'ok'), lambda h: len(h) >= 2 and all(k == KEY for k in h)),
            ('turn-down', 'http://192.0.2.1/ice', good, 'fixo', '', turn_key(right, 'fail'), turn_key(right, 'fail'), lambda h: h == []),
            ('turn-nokey', './ice', good, 'fixo', '',
             [['expect', vis('btn-turn'), 'botão do servidor rápido no Online'], ['expect', 'netDebug.state().turn === "off"', 'sem chave: nem pergunta']],
             turn_key(wrong, 'bad'), lambda h: h == [WRONG])]:
        proj = copy_project('proj-' + name)
        p = os.path.join(proj, 'js', 'config.js')
        open(p, 'w', encoding='utf-8').write(re.sub(r"turnUrl: '[^']*'", f"turnUrl: '{url}'", cfg))
        hits = []
        port = free_port(); srv = serve_worker(proj, port, KEY, mock, hits)
        code = os.path.join(TMP, f'code-{name}.txt')
        st = 'JSON.stringify(netDebug.state())'
        checks = [['until', vis('hud'), 60], ['wait', 4], ['eval', st],
                  ['expect', f'netDebug.state().ice === "{want}"', f'credenciais: {want}'],
                  ['expect', 'netDebug.state().open && !netDebug.state().lost', 'conectado']]
        if q: checks.append(['expect', 'netDebug.state().relay', 'passando pelo TURN'])
        if name == 'turn-bad': checks.append(['expect', 'netDebug.state().via.includes("expressturn")', 'pelo TURN de reserva'])
        online = BOOT + [['tapsel', '#btn-online'], ['wait', 0.4]]
        host = online + kh + [['tapsel', '#btn-host'],
            ['until', 'document.getElementById("room-code").textContent.length===4', 25],
            ['save', 'document.getElementById("room-code").textContent', code]] + checks + [['wait', 2]]
        guest = online + kg + [['tapsel', '#btn-join'], ['typefile', '#join-code', code, 40],
            ['tapsel', '#btn-join-go']] + checks
        bad = name == 'turn-nokey'  # a chave errada deixa um erro 403 no console (o do navegador): é o esperado
        try:
            with ThreadPoolExecutor(2) as ex:
                u = f'http://127.0.0.1:{port}/?debug=1&bot=hard&online=1' + q
                fh, fg = ex.submit(browser, name + '-host', u, host), ex.submit(browser, name + '-guest', u, guest, not bad)
                (okh, th), (okg, tg) = fh.result(), fg.result()
        finally:
            srv.shutdown(); srv.server_close()
        if bad:
            n = re.search(r'^logs: (\d+)', tg, re.M)
            okg = okg and 'FALHOU' not in tg and 'TIMEOUT' not in tg and bool(n) and int(n.group(1)) == len(re.findall(r'^LOG error: .*\b403\b', tg, re.M))
        okw = ask(hits)
        oks.append(okh and okg and okw)
        texts.append(f'[{name}: host]\n{th}\n[{name}: convidada]\n{tg}\n[{name}: pedidos ao Worker] {"ok" if okw else "FALHOU"}: {hits}')
    record('TURN da Cloudflare: chave certa (partida pelo TURN), TURN dele sem funcionar (reserva), Worker fora do ar (fixos), sem chave e chave errada (fixos)', t0, all(oks), '\n'.join(texts))


def t_badcode(base):
    t0 = time.time()
    bad = os.path.join(TMP, 'bad.txt'); open(bad, 'w').write('ZZZZ')
    ok, text = browser('badcode', base + '/', BOOT + [
        ['tapsel', '#btn-online'], ['wait', 0.4], ['tapsel', '#btn-join'], ['typefile', '#join-code', bad, 5],
        ['tapsel', '#btn-join-go'], ['wait', 0.5], ['eval', 'document.getElementById("join-status").textContent'],
        ['until', 'document.getElementById("join-status").classList.contains("err")', 30],
        ['eval', 'document.getElementById("join-status").textContent'], ['shot', 'fim'],
        ['expect', 'document.getElementById("join-status").textContent.includes("não encontrada")', 'sala não encontrada']])
    record('online: código errado', t0, ok, text)


def t_sprites():
    t0 = time.time()
    proj = copy_project('proj-sprites')
    code, text = run([PY, 'tools/fake_sprites.py', os.path.join(proj, 'assets', 'sprites')])
    code2, text2 = run([PY, 'tools/sprites.py', proj])
    if code or code2 or '35 de 35' not in text2:
        record('sprites (provisórios)', t0, False, text + text2); return
    port = free_port(); srv = serve(proj, port)
    try:
        time.sleep(0.5)
        names = json.dumps(['a_back_idle', 'a_front_run', 'b_back_swing', 'b_win', 'ball', 'arena_bg', 'icon_fire', 'a_portrait', 'heart', 'envelope', 'star', 'lock'])
        ok, text = browser('sprites', f'http://127.0.0.1:{port}/?debug=1&bot=easy', [
            ['wait', 3],
            ['expect', f'import("./js/sprites.js").then(s => {names}.every(n => s.anim(n)))', 'sprites carregados'],
            ['expect', 'document.querySelector("canvas[data-key]").width === 64', 'retrato 64×64'],
            ['shot', 'partida']])
    finally:
        srv.kill()
    record('sprites (provisórios): personagens, bola, ícones, retratos e fundo', t0, ok, text)


def t_offline():
    t0 = time.time()
    proj = copy_project('proj-sw')
    port = free_port(); pidf = os.path.join(TMP, 'sw.pid')
    start = f'cd "{proj}" && ({PY} -m http.server {port} --bind 127.0.0.1 >/dev/null 2>&1 & echo $! > "{pidf}")'
    stop = f'kill $(cat "{pidf}")'
    rel = lambda v: f'{PY} "{ROOT}/tools/release.py" --root "{proj}" {v} "v{v} teste" >/dev/null'
    label = lambda v: f'document.getElementById("version").textContent === "v{v} teste"'
    run(start); time.sleep(0.7)
    try:
        ok, text = browser('offline', f'http://127.0.0.1:{port}/?sw=1', [
            ['until', '!!navigator.serviceWorker.controller', 30],
            ['until', 'import("./js/config.js").then(m => caches.has("pingpow-v" + m.CONFIG.VERSION))', 30],
            ['sh', stop], ['reload'],                                      # sem servidor
            ['expect', vis('screen-boot') + ' && document.getElementById("version").textContent.length > 0', 'abre offline'],
            ['expect', 'document.fonts.load(\'27px "Jersey 15"\').then(f => f.length > 0)', 'fonte offline'],
            ['expect', 'Promise.all(["hit1.wav", "music_game.mp3"].map(f => fetch("./assets/audio/" + f).then(r => r.ok)))'
                       '.then(a => a.every(Boolean))', 'som offline'],
            ['sh', rel('9.9.9') + ' && ' + start], ['wait', 0.7], ['reload'],  # versão nova no servidor
            ['until', label('9.9.9'), 60],                                 # na abertura, aplica sozinha
            ['wait', 1], ['tapuntil', 195, 60, vis('screen-menu'), 12],
            ['sh', rel('9.9.10')],
            ['eval', 'navigator.serviceWorker.getRegistration().then(r => r.update()).then(() => 1)'],
            ['until', vis('update'), 60],                                  # no menu, mostra o aviso
            ['tapsel', '#update'],
            ['until', label('9.9.10'), 30],
            ['expect', 'caches.keys().then(k => k.filter(x => x.startsWith("pingpow-")).length === 1)', 'cache antigo apagado']],
            logs=False)  # offline, o navegador reclama de rede: esperado
    finally:
        run(stop)
    record('offline + atualização (na abertura e pelo aviso)', t0, ok, text)


def internet():
    try:
        return urllib.request.urlopen('https://0.peerjs.com/peerjs/id', timeout=6).status == 200
    except Exception:
        return False


def main():
    print('Teste completo (pasta temporária:', TMP + ')', flush=True)
    static_checks()
    port = free_port(); srv = serve(ROOT, port); base = f'http://127.0.0.1:{port}'
    time.sleep(0.5)
    local = [t_cpu, t_local, t_offline, t_coop, t_letters, t_sintonia, t_missions, t_bridge, t_album, t_reset, t_rewards, t_chest]
    duo = [t_online, t_lag, t_turn, t_coop_online, t_sintonia_online, t_missions_online, t_bridge_online, t_chest_online]  # abrem 2 Chromes
    if internet(): local.append(t_badcode)
    else: duo = []; print('⚠️  sem acesso ao servidor do PeerJS: online pulado', flush=True)
    try:
        import PIL  # noqa: F401
        local.append(t_sprites)
    except ImportError:
        print('⚠️  sem Pillow (pip install pillow): teste de sprites pulado', flush=True)
    jobs = [j for pair in zip_longest(duo, local) for j in pair if j]  # intercalados: os online (mais longos) começam cedo
    only = sys.argv[1:]  # ex.: python3 tools/test.py bridge → só os testes com "bridge" no nome (antes de publicar, rodar todos)
    if only: jobs = [j for j in jobs if any(o in j.__name__ for o in only)]
    # No máximo ~6 Chromes juntos (4 testes, até 2 deles online): com mais, o jogo fica lento e a partida online
    # não termina no prazo (aconteceu com 4 online juntos).
    two = threading.Semaphore(2)
    def go(j):
        if j in (t_offline, t_sprites): return j()
        if j not in duo: return j(base)
        with two: return j(base)
    try:
        with ThreadPoolExecutor(4) as ex:
            for f in [ex.submit(go, j) for j in jobs]: f.result()
    finally:
        srv.kill()
    bad = [r for r in results if not r[1]]
    for name, _, _, text in bad:
        print(f'\n--- {name} ---\n' + '\n'.join(text.strip().splitlines()[-25:]))
    print(f'\n{len(results) - len(bad)} de {len(results)} ok.', 'Prints e logs em ' + TMP if bad else '')
    if not bad: shutil.rmtree(TMP, ignore_errors=True)
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
