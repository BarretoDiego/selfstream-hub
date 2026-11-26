# Modo Código: live coding de beats + editor de nós

> **Estado:** especificação + início da implementação (2026-11-25). Parte do app **Sarau** ([`sarau.md`](sarau.md)).
> **Pedido do dono:** escrever beats em código, como no Strudel e no Sonic Pi, e montar o mesmo script **visualmente com nós**, configurando as propriedades de cada parte.

## 1. Referências e o que dá para reaproveitar

| Projeto | O que é | Licença | Como entra no Sarau |
|---|---|---|---|
| **Strudel** (strudel.cc, codeberg.org/uzu/strudel) | Port do TidalCycles para JavaScript: mini-notação (`"bd*2 [~ sd]"`), padrões em ciclos, funções encadeadas (`.fast(2).every(4, rev)`), REPL no navegador com WebAudio (superdough) | **AGPL-3.0** ([FAQ](https://live.strudel.cc/learn/faq/)): exige o código-fonte e o crédito **na interface** | **Não embutimos o código** no app da loja: é copyleft de terceiros, e o áudio dele (WebAudio) não passa pelo nosso motor. Seguimos a **linguagem**, que é documentada publicamente, com implementação própria compatível com um subconjunto. Nos builds de desktop e web (fora da loja), integrar o REPL original é uma opção P2 |
| **TidalCycles** | Linguagem original em Haskell | GPL-3.0 | Só referência de semântica |
| **Sonic Pi** | Ruby com `live_loop`, `sample`, `sleep`, tocando pelo SuperCollider | Código MIT; o SuperCollider é GPL ([Wikipedia](https://en.wikipedia.org/wiki/Sonic_Pi)) | Não roda no celular, porque depende de Ruby e do servidor SuperCollider. Entra como **estilo imperativo** opcional (`loop`/`sleep`, P1) e, no desktop, como **fonte externa**: o Sonic Pi manda MIDI ou OSC e o Sarau toca, sincronizado por Link (P2) |

Por que linguagem própria compatível, e não o Strudel embutido:
1. Copyleft de terceiros no binário da loja, a mesma regra de `audio-engine.md` §8.
2. **O som tem que sair do nosso motor:** o mesmo sampler dos Pads, os kits do Acervo, os instrumentos e o mixer. O padrão tem de virar eventos com precisão de amostra (`send_at`), e não chamadas WebAudio.
3. **Os nós precisam de uma árvore de padrão explícita** que dê para editar e serializar. No Strudel, o padrão é uma função JS opaca.

## 2. Arquitetura: uma árvore, duas vistas

```text
   código (TS/JS, sintaxe tipo Strudel)          editor de nós (Skia)
              │ avaliar                                   │ editar
              ▼                                           ▼
        ┌──────────────── AST do padrão (JSON, versionado) ───────────────┐
        │  canônico: salvo no projeto, sincronizado pelo Acervo           │
        └──────────────────────────────┬──────────────────────────────────┘
                                       ▼ ssa-pattern (Rust)
                    consulta por janela de ciclos → eventos (haps)
                                       ▼ agendador (thread de controle)
                         EngineHandle::send_at(frame, PadOn/NoteOn/Param)
                                       ▼
                       motor: sampler dos Pads, instrumentos, mixer
```

- **Canônico = AST.** O código é avaliado no JS do app (Hermes, sandbox simples: sem rede nem `require`, com tempo limite). As funções da DSL **não tocam som**, só montam a AST. Os nós editam a mesma AST, e um impressor gera de volta o código.
- **Ida e volta:** de nós para código é exato. De código para nós, o que é JS genérico (variáveis, `for`, `Math.random`) vira o resultado avaliado, e um aviso diz "este trecho foi achatado". Comentários e nomes de variáveis ficam presos ao bloco de código de origem (nó "Código", ver §4), para não se perderem.
- **Avaliação ao vivo:** a mudança entra na próxima fronteira de ciclo (ou de compasso, configurável), sem parar o som, como no Strudel.
- **Determinismo:** aleatoriedade com semente por ciclo (`degrade`, `?`, `rand`), então o mesmo padrão toca igual em qualquer aparelho e no render offline.

## 3. Linguagem (subconjunto compatível com o Strudel)

### 3.1 Mini-notação (P0)

| Sintaxe | Significado |
|---|---|
| `"bd sd hh sd"` | sequência que divide o ciclo |
| `~` | pausa |
| `[a b]` | subdivisão |
| `<a b c>` | alterna a cada ciclo |
| `a*n` / `a/n` | mais rápido / mais lento |
| `a!n` | repete n vezes (ocupando passos) |
| `a@n` | alonga (peso n) |
| `[a, b]` | camadas (polifonia) |
| `a?` / `a?0.3` | toca com 50 % / 70 % de chance (semente por ciclo) |
| `a(3,8)` / `a(3,8,2)` | euclidiano (pulsos, passos, rotação) |
| `bd:3` | variação 3 do som |
| `a . b c` | agrupamento por ponto |
| números e notas | `"0 2 4"`, `"c3 e3 g3"`, `"c#4"` |

### 3.2 Funções (P0 → P1)

- **Fontes:** `s()`/`sound()`, `note()`, `n()`, `sequence()`/`seq()`, `stack()`, `cat()`/`slowcat()`, `silence`.
- **Tempo:** `.fast()`, `.slow()`, `.early()`, `.late()`, `.rev()`, `.ply()`, `.off()`, `.every(n, f)` (P1: `.sometimes`, `.chunk`, `.iter`, `.palindrome`, `.swingBy`).
- **Estrutura:** `.struct()`, `.euclid()`, `.degradeBy()`, `.mask()`.
- **Controles** (P0, para o motor): `.gain()`, `.pan()`, `.speed()`, `.begin()`/`.end()`, `.cut()` (grupo de corte, igual ao choke), `.bank()` (kit do Acervo), `.lpf()`/`.hpf()`, `.room()`, `.delay()` (P1, quando o motor tiver efeitos por voz ou por envio).
- **Saída:** `.pads(bank)` para tocar os pads do modo Pads, `.inst("violao")` para um instrumento do Acervo e `.track("Beat 1")` para gravar numa faixa do Estúdio.
- **Tempo global:** `setcps()` / `setbpm()`, ligado ao relógio do Sarau (e ao Link).
- **Estilo Sonic Pi** (P1, opcional): `loop("drums", () => { sample("bd"); sleep(0.5) })` vira a mesma AST, com um nó "Loop" de passos temporizados.

## 4. Editor de nós

- **Tipos de nó:**
  - **Fonte:** Som, Nota, Sequência (mini-notação, com edição inline e prévia em grade).
  - **Transformação:** Rápido, Lento, Inverter, A cada N, Euclidiano, Degradar, Desloca (off), Ply.
  - **Combinação:** Camadas (stack), Alternar (cat).
  - **Controle:** Volume, Pan, Velocidade, Filtro, Envio de efeito.
  - **Saída:** Pads, Instrumento, Faixa do Estúdio.
  - **Código:** um trecho em código como nó, para o que a linguagem visual ainda não cobre.
- **Fios:** padrão → padrão (o tipo do fio mostra se carrega som, nota ou controle). Um controle pode receber **outro padrão** como valor (`.gain("<0.8 1 0.6>")`), ligado na porta do parâmetro.
- **Painel de propriedades:** cada nó tem os seus campos (números com arraste fino, mini-notação com realce, seletor de som do Acervo com prévia, curvas). É o "configurar facilmente as propriedades" do pedido.
- **Visualização ao vivo:** cada nó mostra a timeline de 1 a 4 ciclos dos eventos que produz, com o playhead. Os eventos acendem quando tocam. O mesmo realce aparece no código (como no Strudel).
- **Layout:** iPad e Mac, com código e nós lado a lado (ou alternando); no celular, uma vista por vez e propriedades em folha inferior.
- **Visual:** família do Vitrola (vidro na moldura, cor da capa do projeto), com nós opacos coloridos por categoria, como os pads.

## 5. Componentes e responsáveis

| Componente | Onde | Estado |
|---|---|---|
| `ssa-pattern`: AST, tempo racional, parser de mini-notação, consulta de eventos, transformações, agendador para frames | `apps/sarau/engine/crates/ssa-pattern` | **em implementação** |
| Formato JSON da AST (`schema: 1`) | `ssa-pattern` com serde, e tipos TS gerados ou espelhados no app | junto |
| DSL TypeScript tipo Strudel (monta a AST), parser de mini-notação espelhado (62 casos dourados gerados pelo Rust), avaliação em sandbox (globais bloqueados, limite de 200 ms) e impressor AST → código | `app/src/code/` | ✅ |
| Editor de código (realce, autocompletar, erros na linha) | `app/src/code/editor` | ✅ (não testado em aparelho) |
| Editor de nós (Skia, pan/zoom, fios, prévia de 2 ciclos por nó, painel de propriedades) | `app/src/code/nodes` | ✅ (não testado em aparelho) |
| Ponte: `ssa-ffi` expõe validação, consulta (com spans e ids de nó para realce), parse/print, agendamento por slot com troca quantizada, mapa de sons → pads e cps ligado ao BPM | `ssa-ffi` + módulo Expo | ✅ batidas no frame exato no teste offline; saídas `inst`/`track` aguardam o motor do Estúdio |

## 6. Critérios de aceite (fase Código MVP)

1. `s("bd*2 [~ sd] hh*4").bank("acervo:kit-808")` toca pelos pads do motor com jitter ≤ 1 ms no render offline em relação ao tempo teórico.
2. Paridade com o Strudel em **50 padrões de referência** da documentação pública: mesma lista de eventos (início, duração e valor) em 4 ciclos, comparada com saída capturada do Strudel (a captura é só dado de teste, sem código do Strudel no repositório).
3. Mudar o código durante a execução troca o padrão na próxima fronteira de ciclo, sem clique nem evento perdido.
4. Ida e volta: um padrão montado só com nós gera código que, avaliado, produz AST idêntica (teste de propriedade sobre ASTs aleatórias).
5. Um beat feito no modo Código vira, com um toque, uma sequência dos Pads e uma faixa MIDI do Estúdio.
6. Código malicioso ou em loop infinito não trava o app: tempo limite de 200 ms na avaliação e sem acesso a rede ou arquivos.

## 7. Perguntas para o dono

1. Prioridade frente às outras fases: o Código entra junto dos Pads (F1) ou depois do Estúdio?
2. Você usa ou pretende usar o Sonic Pi no Mac? Se sim, vale a ponte MIDI/OSC + Link no desktop.
3. Quer o REPL original do Strudel (AGPL, com o crédito na tela) no build de desktop/web como alternativa?
