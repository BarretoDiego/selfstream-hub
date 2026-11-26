# Sarau: um app só para DJ, Pads e Estúdio (decisão e plano)

> **Estado:** implementação iniciada em 2026-11-25. Esta thread orquestra o app; a thread do Vitrola cuida só do player.
> **Substitui** as recomendações de "três apps separados" de [`dj.md`](dj.md) §5, [`pads.md`](pads.md) §4 e [`daw.md`](daw.md) §6.1. O resto desses estudos (benchmark, requisitos, layouts, critérios de aceite) continua valendo.
> **Contratos compartilhados:** [`audio-engine.md`](audio-engine.md) (motor) e [`sound-library.md`](sound-library.md) (Acervo).

## 1. Decisão: unificar

**Um app, `Sarau`** (slug `sarau`, bundle `org.selfstream.sarau`, scheme `sarau://`, AGPL-3.0-or-later), com modos:

| Modo | Origem | Formato principal |
|---|---|---|
| **DJ** | `dj.md` (antes "Agulha") | celular em paisagem, iPad |
| **Pads** | `pads.md` (antes "Batuque") | celular em retrato, iPad |
| **Estúdio** | `daw.md` (antes "Sarau" só DAW) | iPad e Mac |
| **Instrumentos** *(etapa 2)* | pedido novo: estilo GarageBand | iPad e celular |
| **Código** | pedido novo: live coding estilo Strudel/Sonic Pi + editor de nós ([`codigo.md`](codigo.md)) | iPad e Mac (celular compacto) |
| **Fones** *(área de ajustes)* | pedido novo: EQ e controle de fones | todos |

### Por que um app, e não três

Os três estudos recomendavam apps separados. O argumento mais forte de cada um era o conflito com o **Vitrola** (sessão de áudio de player em segundo plano contra motor de baixa latência), e esse argumento continua valendo: o Sarau não vira modo do Vitrola. **Entre os três apps criativos, porém, os motivos se invertem:**

1. **Mesmo motor, mesma sessão de áudio.** Os três usam `playAndRecord`, buffers curtos e o motor Rust compartilhado. Em três apps, o mesmo motor de dezenas de MB iria três vezes para o aparelho, e cada app brigaria pela interface de áudio.
2. **Os fluxos atravessam os modos.** "Samplear o trecho que está tocando no deck", "levar o beat dos Pads para o arranjo" e "tocar o set no Estúdio" viram uma ação dentro da mesma sessão. Separados, cada um desses fluxos exige exportar arquivo, usar *deep link* e sincronizar pelo Acervo.
3. **Custo de manutenção para uma pessoa.** Três apps significam três listagens de loja, três pipelines de CI, três políticas de privacidade, três telas de pareamento e três versões para manter compatíveis. Com um app só, fica um de cada.
4. **O mercado faz assim.** MPC 3, Maschine e Koala juntam pads, sequenciador e arranjo; o Ableton tem Session e Arrangement no mesmo app; o GarageBand junta instrumentos e gravador.

**O que o estudo tinha de certo e continua valendo:**
- **Cada modo é uma tela cheia**, sem misturar painéis. O seletor de modo é a tela inicial e o app abre direto no último modo usado.
- **O Estúdio no celular é compacto** (esboço, gravador, mixer remoto). A versão completa é no iPad e no Mac, como em `daw.md` §6.2.
- **Tamanho do download:** os modelos pesados, como o de stems, rodam no homelab, nunca no binário.

## 2. Repositório e componentes

`apps/sarau` (repositório próprio):

| Pasta | O quê | Estado |
|---|---|---|
| `engine/` | Workspace Cargo do motor (`ssa-*`, ver `audio-engine.md` §2) | em construção |
| `engine/crates/ssa-dsp` | EQ isolador 3 bandas (Linkwitz-Riley), filtro DJ, crossfader (3 curvas), limiter, **EQ paramétrico de audição (10 bandas, pré-amp)**, `AudioBuffer` | ✅ |
| `engine/crates/ssa-stretch` | Keylock (Signalsmith Stretch, MIT) | ✅ |
| `engine/crates/ssa-core` | Motor em tempo real: decks (scratch, keylock, cue CDJ, 8 hot cues, loops, beat jump, SYNC com fase), mixer (trim, EQ, filtro, fader, crossfader, PFL), barramento de fone, sampler dos pads (vozes, choke, mono, note repeat com swing), eventos com precisão de amostra, telemetria sem lock | ✅ |
| `engine/crates/ssa-media` | Decodificação FLAC/WAV/MP3/Ogg (progressiva) e escrita WAV | ✅ |
| `engine/crates/ssa-io` | Saída de áudio (cpal), modos de fone: só master, mono dividido, 4 canais | ✅ |
| `engine/crates/ssa-analysis` | BPM e grade (erro ≤ 0,0014 BPM nos testes sintéticos), tom (Camelot), transientes, waveform 3 bandas, loudness R128, true peak; 5 min analisados em 0,47 s | ✅ (falta o teste com 400 faixas reais) |
| `engine/crates/ssa-pattern` | Motor de padrões do modo Código: mini-notação compatível com Strudel, AST em JSON (`schema: 1`) para os nós, consulta de eventos, impressão para código, agendador com erro ≤ 0,5 frame em 10 min | ✅ (faltam `|`, `{}`, funções P1 e a DSL/editores no app) |
| `engine/crates/ssa-ffi` + `app/modules/sarau-engine` | C ABI (cbindgen), comandos em JSON e atalhos para gestos, carga e análise em segundo plano, telemetria em struct C; xcframework iOS (17 MB) e módulo Expo (Swift/Kotlin) | ✅ iOS compila; Android escrito sem build (falta NDK); nada rodado em aparelho ainda |
| `server/` | Servidor do homelab: **Acervo** (catálogo com busca por BPM e tom, blobs por SHA-256 com Range e ETag, importação de arquivos e zips com análise, favoritos, área do usuário com revisões e trava por aparelho, cache de análise do Vitrola), pareamento v2 do kit, `tailscale serve` 8560–8562, Headscale + Caddy, `DEMO_MODE` | ✅ MVP (stems e varredura do Vitrola no servidor: 501, P1) |
| `app/` | App Expo (SDK 58): seletor de modos; DJ (celular paisagem/retrato, iPad), Pads (4×4 × 8 bancos, velocidade pela posição do toque), Estúdio (iPad); pareamento v2 com QR + código; bibliotecas Vitrola (OpenSubsonic) e Acervo; família visual do Vitrola, com a cor de cada deck seguindo o crossfader | ✅ shell (som ainda simulado até a ponte nativa) |

Garantias já provadas por teste no motor: **zero alocação no caminho de áudio** com todos os recursos ativos, render determinístico, evento de pad no frame exato, **SYNC sem deriva de fase em 30 s** entre faixas de 44,1 e 48 kHz, keylock mantendo a altura a 1,25×, limiter nunca acima do teto.

## 3. Integração com a malha Tailscale

- **Servidor** (`server/`): portas já registradas 8560 (hub), 8561 (worker), 8562 (admin), só em `127.0.0.1`, publicadas com `tailscale serve --bg --https=<porta>`. No modo self-hosted, Headscale + Caddy, sem `*.ts.net` no código (sufixo lido de `tailscale status --json`). `/.well-known/suite-service.json` com `app: "sarau"` e capacidades `acervo.*`.
- **App:** pareamento v2 igual ao do Vitrola (QR, código de 6 dígitos, descoberta na malha primeiro, **Avançado** recolhido), com dois servidores:
  1. o **Vitrola** (OpenSubsonic) para a biblioteca lossless;
  2. o **Sarau** (Acervo) para sons, projetos e análise compartilhada.
- **Análise compartilhada:** o aparelho que analisa uma faixa do Vitrola (BPM, grade, tom, waveform) publica o resultado no Acervo, e os outros aparelhos não analisam de novo.
- **Deep links do Vitrola** (pedidos à thread do Vitrola, para depois): `sarau://dj/load?song=<id>` e `sarau://pads/sample?song=<id>`.

## 4. EQ e fones (pedido novo)

- **EQ no app (pronto no motor):** EQ paramétrico de 10 bandas com pré-amp, separado para o **master** e para o **fone** (cue), aplicado ao áudio do próprio Sarau em todas as plataformas. Serve para preset de audição e para **curva de correção do seu fone** (perfis AutoEq, baixados na hora, com atribuição, por causa da licença CC BY-SA dos dados).
- **Controle dos fones JBL, Edifier e Sony** (ANC, ambiente, EQ gravado no fone, bateria etc.): viabilidade em [`headphones.md`](headphones.md). Resumo:
  - **Android, Mac, Windows e Linux:** dá para fazer, porque os três usam canais Bluetooth proprietários (RFCOMM, e BLE em parte da Edifier e da JBL).
  - **iPhone e iPad:** quase nada pelo canal do fabricante. A Apple não libera RFCOMM e o External Accessory exige liberação MFi do fabricante. Sobram o EQ no app, a identificação do fone e o BLE onde o fone oferecer.
  - **Sony:** é a mais documentada, com projetos MIT reaproveitáveis.
  - **JBL:** a menos documentada; só os modos de ruído de alguns modelos estão confirmados.
  - **Segurança:** nada de firmware, reset ou comandos de memória. Começa só com leitura.
- **Onde fica:** área **Fones** nas configurações do Sarau, como você pediu, implementada numa biblioteca da suite que o Vitrola também possa usar depois (lá ela combina até mais).

## 5. Etapa 2: Instrumentos (estilo GarageBand)

Modo **Instrumentos**, para tocar sem saber teoria, com visual caprichado e a cor da capa do projeto:
- **Violão e guitarra inteligentes:** faixas de acordes (8 acordes do campo harmônico do tom, mais acordes personalizados), dedilhado automático por padrões, cordas tocáveis, troca entre nylon, aço e elétrica e efeitos de pedal.
- **Bateria inteligente:** grade de complexidade × volume por peça, como o Smart Drums, e kits do Acervo.
- **Teclado:** escala travada, arpejador, acordes com um dedo.
- **Baixo e cordas inteligentes.**
- **Tudo grava como MIDI** no Estúdio e nos Pads, com o mesmo formato de instrumento (`.ssinst`) e o mesmo sampler do motor. Os sons vêm do Acervo: multisamples de violão e bateria, livres de direitos ou importados por você.

Pré-requisitos: sequenciador MIDI e faixas do Estúdio (Fase 1 da DAW) e multisamples no Acervo. O estudo dessa etapa (benchmark do GarageBand, layouts e sons) começa quando a Fase 1 do Estúdio estiver de pé.

## 6. Fases (unificadas)

| Fase | Entrega | Aceite principal |
|---|---|---|
| **F0 motor** (em andamento) | Motor, análise, ponte nativa, CLI de bancada | Testes do motor verdes; latência medida em iPhone, iPad, Mac e S24 (`audio-engine.md` §4.1) |
| **F1 DJ + Pads** | Os P0 de `dj.md` e `pads.md` no mesmo app; Acervo MVP; pareamento com o Vitrola | Critérios de `dj.md` §8 F1 e `pads.md` §6 F1 |
| **F2 Estúdio MVP + Fones P0** | P0 de `daw.md` (iPad e Mac); EQ com AutoEq; leitura do estado dos fones Sony e Edifier no Android e no Mac | `daw.md` §9 Fase 1 |
| **F2b Código** | Modo Código ([`codigo.md`](codigo.md) §6): linguagem tipo Strudel, editor de nós, saída para Pads, instrumentos e Estúdio | Paridade de eventos com 50 padrões de referência; troca ao vivo sem clique |
| **F3 Instrumentos** | Etapa 2 acima | Uma música feita só com violão, bateria e baixo inteligentes, exportada em FLAC |
| **F4** | Stems, controladoras MIDI e HID, Link, desktop Windows e Linux, controle completo dos fones | Por fase, como nos estudos |

## 7. Perguntas abertas para o dono

1. **Nome:** **Sarau** está bom para o app que junta tudo?
2. **Fones:** quais são os modelos exatos (Configurações → Bluetooth → nome do aparelho) e em quais aparelhos você usa cada um? A lista completa de perguntas está em `headphones.md` §5.
3. **Ordem:** DJ e Pads primeiro (F1) e Estúdio depois (F2), ou o contrário? Onde entra o Código (`codigo.md` §7)?
4. As perguntas de `dj.md` §9, `pads.md` §7 e `daw.md` §11 continuam valendo, exceto as que tratavam de app separado ou modo do Vitrola, que esta decisão já responde.
