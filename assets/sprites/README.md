# Sprites (Fase 3)

Coloque os PNGs nesta pasta com os nomes abaixo e rode:

```
python3 tools/sprites.py
```

O script gera o `assets/sprites.json` e avisa o que falta, o que está com tamanho errado e os nomes que ele não reconhece.
Arquivo que faltar não quebra nada: o jogo usa o desenho atual no lugar. Dá pra ir colocando aos poucos.

## Lista enxuta: 10 arquivos bastam

`a` e `b` são as duas personagens (as mesmas do `PLAYERS` no `js/config.js`). Cada animação é uma tira de quadros de 32×32 (4 quadros = 128×32; de 2 a 6 também funciona).

**1. Essencial (6), com isso o jogo já fica em pixel art:**

| Arquivo | Tamanho | O que é |
|---|---|---|
| `a_back_idle.png`, `b_back_idle.png` | 128×32 | de costas, parada (respirando). É a jogadora de baixo |
| `a_front_idle.png`, `b_front_idle.png` | 128×32 | de frente, parada. É a jogadora de cima |
| `a_portrait.png`, `b_portrait.png` | 64×64 | busto de frente (1 imagem), pro menu e a tela de vitória |

**2. Recomendado (4), dá vida à rebatida:**

| Arquivo | Tamanho | O que é |
|---|---|---|
| `a_back_swing.png`, `b_back_swing.png` | 128×32 | de costas, golpe com a raquete (do começo ao fim) |
| `a_front_swing.png`, `b_front_swing.png` | 128×32 | de frente, golpe |

**3. Opcional, só se sobrar tempo** (o que faltar já tem substituto no jogo):

| Arquivo | Tamanho | Sem ele |
|---|---|---|
| `a_back_run.png`, `b_back_run.png`, `a_front_run.png`, `b_front_run.png` | 128×32 | ela desliza com a animação parada |
| `a_win.png`, `b_win.png` | 128×32 | comemora pulando com a animação de frente. **Se for fazer só um opcional, faça este:** mandando beijo ou fazendo coração com as mãos |
| `ball.png` | 8×8 | bola desenhada pelo jogo |
| `icon_fire.png`, `icon_curve.png`, `icon_ice.png` | 16×16 | emojis 🔥 🌀 ❄️ no botão |
| `arena_bg.png` | 270×480 | piso desenhado pelo jogo |

**Regras:**
- Fundo transparente (menos na arena) e pixel art puro, sem suavização. A mesma paleta nas duas.
- Animações em **tira horizontal**: quadros lado a lado, sem espaço entre eles.
- Pés da personagem na **última linha** do quadro, no meio. Se sobrar espaço embaixo, ajuste o `anchor` no `sprites.json`.
- **De costas** = a personagem de baixo (vista por trás, olhando pra mesa). **De frente** = a de cima (olhando pra câmera).
- A raquete é desenhada pelo jogo (é ela que vale pra colisão). A personagem pode segurar uma raquete pequena ou só esticar o braço.
- Na arena, a mesa ocupa x 25–245 e y 80–400, então o que ficar atrás dela não aparece. As faixas que sobram em cima e embaixo da tela pegam a cor da primeira e da última linha da arena.

## Modo Conexão: arte por desafio

Na ordem em que os desafios vão ficando prontos. Tudo tem substituto desenhado pelo jogo, então dá pra ir mandando aos poucos.
**Ferramenta:** GPT pra imagens paradas (objetos, ícones, cenários e tiles) e PixelLab pra animações das personagens.

| Desafio | Arquivo | Tamanho | Onde fazer | O que é |
|---|---|---|---|---|
| Não deixa cair! | `heart.png` | 16×16 | GPT | coração que aparece na mesa (também é o objeto ❤️) |
| Cartas | `envelope.png` | 16×16 | GPT | envelope fechado na mesa (também é o objeto 💌) |
| Nossa Sintonia | `flower.png`, `star.png`, `plane.png` | 16×16 | GPT | objetos 🌷 flor, ⭐ estrela e ✈️ aviãozinho |
| Nossa Sintonia | `lock.png` | 8×8 | GPT | cadeado do objeto que ainda não abriu |
| Níveis 3 a 5 | `obstacle.png` | 16×16 | GPT | obstáculo na mesa (ex.: vasinho de flor ou caixa de presente) |
| Distância não separa | `city_top.png`, `city_bottom.png` | 270×240 | GPT | a cidade de cada uma: a de cima e a de baixo da tela |
| Distância não separa | `bridge.png`, `barrier.png` | 16×16 | GPT | tile da ponte e tile da barreira do meio (rio, nuvens…), que se repetem |
| Distância não separa | `a_back_walk.png`, `b_back_walk.png` | 128×32 | PixelLab | de costas, andando pra frente (a de baixo indo pro meio) |
| Distância não separa | `a_front_walk.png`, `b_front_walk.png` | 128×32 | PixelLab | de frente, andando (a de cima indo pro meio) |
| Distância não separa | `hug.png` | 64×64 | GPT | as duas se abraçando, no encontro do final (use os retratos como referência) |

**GPT (imagem parada):**
1. Peça uma coisa por imagem: *"pixel art 16x16 de um coração fofo, fundo transparente, um objeto só, centralizado, contorno escuro, sem anti-aliasing, paleta rosa, lilás e dourado"*. Pra cenário: *"pixel art 270x240, vista de cima, de uma cidade à noite com luzinhas, paleta rosa, lilás e dourado"*.
2. O GPT entrega a imagem grande (~1024 px). Salve o PNG original em `referencias/arte/` com o nome da tabela (ex.: `heart.png`): eu reduzo pro tamanho certo, pixel por pixel, e coloco aqui.
3. Mantenha a paleta e o contorno iguais em todos os objetos (dá pra mandar uma imagem anterior como referência).

**PixelLab (animação):** parta da mesma personagem das outras animações (a pose base com a foto), gere a animação de andar nas vistas *north* (de costas) e *south* (de frente) e exporte cada uma como tira de quadros de 32×32.

## Direção de arte: romântica

Pedido da cliente: o jogo é um presente de namoro e deve ser **o mais romântico possível**, não só casual.

- Paleta suave: rosa, lilás, vinho e dourado.
- Expressões fofas: olhos grandes e brilhantes, bochechas coradas, sorriso.
- Roupas que combinam, estilo casal (ex.: a mesma peça em cores diferentes).
- Parada: balancinho tranquilo e feliz. Golpe: animado, mas fofo.
- Retrato: sorrindo, com um coraçãozinho ou brilho perto do rosto.
- Comemoração: mandando beijo ou fazendo coração com as mãos.
- A bola, as raquetes e os ícones dos poderes continuam fáceis de ver: o romântico não pode atrapalhar o jogo.

## Como gerar no PixelLab

Os nomes dos botões podem mudar no site; a ideia é esta:

1. **Pose base:** crie a personagem usando a foto (em `referencias/`, fora do Git) como referência. Estilo chibi, 32×32, vista de cima com 4 direções. *South* = de frente; *north* = de costas.
2. **Animações a partir da pose base**, com 4 quadros cada: parada (respirando) e rebatida (golpe com a raquete), nas vistas *south* e *north*. Corrida e comemoração só se sobrar tempo.
3. **Consistência:** use o mesmo prompt de estilo nas duas e mude só o cabelo, o rosto e a roupa. A roupa pode usar a cor de cada uma no jogo (rosa `#ff5d8f` e azul `#4cc9f0`), ou essas cores mudam no `config.js` pra combinar com a arte.
4. **Limpeza:** acerte os detalhes no Aseprite, LibreSprite ou Piskel e exporte cada animação como tira de 1 linha (no Piskel: Exportar → PNG → spritesheet).
5. **Retrato** 64×64: busto de frente, no mesmo estilo.

Exemplos de prompt (adaptar o cabelo, o rosto e a roupa de cada uma):
- Personagem: *cute chibi girl, long dark wavy hair, rosy blush cheeks, big sparkly eyes, soft pink outfit, holding a ping pong paddle, romantic, soft pastel palette, pixel art, 32x32, top-down view, transparent background, clean outline*
- Retrato: *(mesma descrição) bust portrait, smiling, small pink heart near the face, 64x64*
- Comemoração: *(mesma descrição) blowing a kiss* ou *making a heart shape with both hands*

Se o MCP do PixelLab for configurado no Claude Code, dá pra gerar direto por ele.

## Depois de colocar os arquivos

- `python3 tools/sprites.py` e conferir os avisos.
- Testar no servidor local com `?debug=1&bot=easy`.
- Ajustes:
  - posição da personagem em relação à raquete: `SPRITES.footY` no `js/config.js`;
  - velocidade das animações: `fps` no `sprites.json`;
  - corrida desenhada pra um lado só: `"flip": true` no `sprites.json` (o jogo espelha quando ela vai pra esquerda);
  - cores da mesa e da rede: `COLORS` no `js/config.js`.
