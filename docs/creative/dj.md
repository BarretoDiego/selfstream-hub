# App de DJ da suite — estudo e especificação (Fase 1)

> **Atualização (2026-11-25):** DJ, Pads e DAW foram unificados num app só, o **Sarau**, onde viraram os modos DJ, Pads e Estúdio. Ver [`sarau.md`](sarau.md). A recomendação de app separado deste estudo fica substituída; o resto continua valendo.

> Estado: **proposta para decisão do dono**, sem código de produto. Data da pesquisa: 2026-11-25.
> Escopo: dois decks + mixer tocando a biblioteca do **Vitrola** (Navidrome/OpenSubsonic, FLAC lossless), em celular e tablet primeiro, com desktop depois.
> Documentos irmãos: [`audio-engine.md`](audio-engine.md) e [`sound-library.md`](sound-library.md) (thread da DAW, donos dos contratos), [`pads.md`](pads.md) (thread do Pad) e `daw.md`. Este documento **segue as decisões já tomadas** nesses contratos: motor em Rust (`ssa-*`), Signalsmith Stretch, Symphonia, Oboe/RemoteIO, desktop em Tauri, e Acervo nas portas `8560–8562`. Ele não as redefine. Os requisitos do DJ para o motor foram acrescentados em `audio-engine.md` §11, como aquele documento pede. Os pedidos ao Acervo estão na seção 7, para a thread da DAW decidir.

---

## 0. Resumo executivo

1. **Recomendação: app separado da suite**, com a mesma família visual do Vitrola (vidro e cores tiradas da capa). Nome provisório **Agulha**, slug `agulha`, bundle `org.selfstream.agulha`, scheme `agulha://`. O Vitrola ganha só um atalho "Mixar no Agulha" via deep link. O motivo principal é técnico: o DJ precisa de um motor de áudio nativo próprio e de layout paisagem, e o Vitrola foi desenhado como player "calmo", com a regra anti-cockpit em `apps/discoteca/docs/market-players-benchmark.md`. Os detalhes estão na seção 5.
2. **Motor**: o motor compartilhado da suite (`audio-engine.md`: núcleo Rust `ssa-*`, módulo Expo `selfstream-audio`, C ABI). Ele já prevê decks com varispeed reverso, keylock por **Signalsmith Stretch (MIT)**, decodificação por **Symphonia**, RemoteIO/`multiRoute` no iOS e Oboe no Android. O `expo-audio` atual do Vitrola não serve para DJ.
3. **Análise híbrida sem servidor novo**: o **worker do Acervo** (`8561`) roda o mesmo `ssa-analysis` dos clientes e analisa a biblioteca do Vitrola uma vez (BPM, beatgrid, tom, waveform de 3 bandas, loudness, sugestões de cue e, sob demanda, stems). O cliente analisa na hora só as faixas que ainda não têm análise, com o mesmo detector. O resultado fica em cache por `songId` + hash do arquivo. Isso exige pequenas extensões no Acervo (seção 7). Se a thread da DAW recusar, o plano B é um hub próprio.
4. **Licenças**: o binário de loja leva **apenas dependências permissivas**, como já decidido em `audio-engine.md` §8. Código GPL de terceiros (Mixxx, libKeyFinder, QM-DSP) só serve de referência de comportamento ou de comparação de precisão no homelab. A seção 3.7 detalha.
5. **Plano**: F0 é um spike de motor com metas de latência medidas. F1 é o MVP P0 (dois decks completos, mixer, sync, cues, loops, pré-escuta, gravação, automix básico). F2 traz stems, FX avançados, pads e MIDI. F3 traz desktop, HID e Link.

---

## 1. Benchmark de recursos

### 1.1 Estado dos concorrentes (novembro de 2026)

| Produto | Plataformas | Destaques atuais | Licença / modelo |
|---|---|---|---|
| **djay Pro** (Algoriddim) | iOS, iPadOS, macOS, Android, Windows | **Neural Mix** (stems em tempo real; desde o djay Pro 5 usa tecnologia da AudioShake), **Crossfader Fusion** (presets de transição no crossfader), **Fluid Beatgrid** (tempo variável), **Automix AI** reescrito, pré-escuta por *Split Output*, a referência visual de toca-discos. | Proprietário, assinatura. |
| **Serato DJ Pro** | macOS, Windows | Linha 4.0.x focada numa biblioteca nova. **Serato Stems** com níveis e FX por stem e *Combo Pad Mode*, Spotify em crates. Desbloqueado por hardware. | Proprietário. |
| **rekordbox 7** (AlphaTheta) | macOS, Windows, iOS, Android | STEMS com 3 ou 4 stems (v7.2.8, dez/2025), SMART CUE (v7.2.14), gravação no app mobile, integração CDJ/XDJ, SoundSwitch. | Proprietário, assinatura e hardware. |
| **Traktor Pro 4** (NI) | macOS, Windows | Separação de stems com tecnologia iZotope RX e o controle por stem mais flexível (volume, filtro, FX send e mapeamento MIDI), **flexible beatgrids**, Pattern Player, Ozone Maximizer. | Proprietário. |
| **VirtualDJ 2026** | macOS, Windows | **Stems 2.0** em tempo real (modo rápido e modo de qualidade), pads de stems, IA para letras e para montar sets anunciada para 2026. | Proprietário, grátis para uso doméstico. |
| **Mixxx** | Linux, macOS, Windows | A referência open source: Auto DJ, centenas de mapeamentos de controlador (XML + JS), beat tracker QM-DSP, tom via libKeyFinder, suporte a arquivos de stems (formato NI `.stem.mp4`) no 2.6. Não separa stems por conta própria. | **GPL-2.0-or-later**, verificado no `LICENSE` do repositório; o README diz só "GPLv2". |

Ressalvas da pesquisa: não confirmei novidades de 2026 no Traktor nem um Serato depois da 4.0.8, e a data final do Mixxx 2.6 não apareceu (a 2.5.6 saiu em 2026-03-27). Os detalhes de Neural Mix e Automix vêm em parte de notas antigas (2020–2023). Valem como direção, não como tabela de paridade fechada.

### 1.2 Matriz de recursos e prioridade para o Agulha

Prioridades: **P0** entra no MVP (F1) e sem ele não é app de DJ. **P1** é o que nos põe no nível dos líderes (F2). **P2** é diferencial ou depende de hardware/plataforma (F3+).

| # | Recurso | Referência de mercado | Prioridade | Especificação para o Agulha |
|---|---|---|---|---|
| 1 | **Dois decks**, carregar da biblioteca | todos | **P0** | Arrastar ou tocar em "A"/"B" na linha da faixa. Carregar exige o arquivo inteiro acessível (seção 3.3). Quatro decks fica como **P2**, só no iPad/desktop. |
| 2 | **Jog/prato com scratch** | djay (prato de vinil), Serato | **P0** (toque) | Duas superfícies: borda (*nudge*/pitch bend) e centro (*scratch*, com modo vinil ligável). Física de prato com inércia, *backspin* e *brake* configuráveis. O braço do toca-discos é cosmético e mostra a posição na faixa, como na referência 1. |
| 3 | **Pitch/tempo** ±8/±16/±50 % | todos | **P0** | Fader vertical com *detent* háptico no 0 %, mais um ajuste fino. Resolução de 0,01 BPM. |
| 4 | **Keylock** (master tempo) | todos | **P0** | Time-stretch de qualidade (Signalsmith Stretch). Ligado por padrão. Se a CPU ficar curta, cai para o modo "vinil" com aviso; nunca solta *dropouts*. |
| 5 | **BPM e beatgrid** | todos; grade flexível no djay e no Traktor | **P0** (grade constante) / **P1** (grade flexível) | Detecção automática, edição manual (tap, deslocar grade, ×2/÷2, marcar o downbeat). A grade editada sincroniza entre aparelhos. Grade variável para música tocada ao vivo (MPB, rock, jazz, comum na biblioteca do dono) é **P1** e um diferencial real. |
| 6 | **Detecção de tom e mixagem harmônica** | todos | **P0** (detecção + Camelot) / **P1** (key shift, sugestões) | Tom em notação Camelot e musical (configurável), cor por compatibilidade com o deck oposto. *Key shift* ±12 semitons e "match key" em P1. |
| 7 | **SYNC** (tempo + fase) | todos | **P0** | Modelo líder/seguidor com "deck mestre" automático, sync de fase quantizado na batida, *half/double tempo* automático (ex.: 87↔174). |
| 8 | **Quantize** | todos | **P0** | Cues, loops e saltos caem na grade (1/4 a 4 batidas). |
| 9 | **Hot cues** | todos (8 no Serato/djay; rekordbox até 16) | **P0** (8 por deck) | Cores, rótulos, modo *gate* e *latch*. Sugestão automática de cues pelo analisador (intro, drop, refrão), no estilo do SMART CUE, em **P1**. |
| 10 | **Loops** (auto, manual, roll, *beat jump*) | todos | **P0** | Auto-loop de 1/32 a 32 batidas, metade/dobro, *loop roll* (*slip mode*), *beat jump*, loops salvos. |
| 11 | **Slip mode / censor** | Serato, rekordbox | **P1** | A posição "fantasma" continua andando durante scratch, loop ou reverse. |
| 12 | **EQ de 3 bandas + kill** | todos | **P0** | Baixo/médio/agudo com *kill* (isolador, até −∞) ou EQ clássico (−26 dB), configurável. Double-tap volta ao centro. *Detent* háptico. |
| 13 | **Filtro** (HP/LP em um knob) | todos | **P0** | Knob bipolar com ressonância leve. |
| 14 | **Ganho, VU, limiter de master** | todos | **P0** | Auto-gain a partir de ReplayGain/LUFS (o Vitrola já lê `replayGain`), VU por canal e master, limiter *true-peak* no master para não clipar. |
| 15 | **Crossfader com curvas** | todos; Crossfader Fusion no djay | **P0** (curvas) / **P1** (transições no crossfader) | Curvas suave, linear e corte (scratch), *hamster* (reverso). P1: "fader de transição", em que o crossfader dirige EQ, filtro e echo ao mesmo tempo, à moda do Crossfader Fusion. |
| 16 | **FX** | todos (pacotes de 20 a 60 efeitos) | **P0** (4 essenciais) / **P1** (pacote completo) | P0: Echo, Reverb, Filter sweep, Flanger, com *beat-sync* e parâmetro *wet/dry*. P1: Gate, Phaser, Bitcrusher, Roll, Brake, Spiral, Noise e a tela **FX / PAD / INSTANT / MANUAL** da referência 4 (pad XY, cadeia de 3 por deck). |
| 17 | **Performance pads** | Serato, rekordbox, djay | **P1** | Modos Hot Cue, Loop Roll, Beat Jump, Sampler e Stems. Layout compartilhado com a thread de Pads (seção 7). |
| 18 | **Pré-escuta (cue) em fone** | todos | **P0** | Botão de cue por deck, *cue mix* (cue↔master) e volume do fone. Rotas (os três modos de `audio-engine.md` §5): **interface ou controladora de 4+ canais** (master 1/2, cue 3/4); **iOS `multiRoute`** (master na interface USB e cue no fone ao mesmo tempo); e **Split Output** (mono L=master, R=cue, com cabo divisor). O djay no iOS só oferece split ou 4 canais, então o `multiRoute` é um diferencial, mas precisa ser validado com hardware real no F0. Bluetooth e AirPlay desligam a pré-escuta, com aviso. |
| 19 | **Gravação do set** | todos | **P0** | Gravação local do master em FLAC 24-bit (ou WAV), com *tracklist* automática com horário de cada faixa (cue sheet `.cue` + JSON). Enviar ao Vitrola fica em **P1** (seção 4). |
| 20 | **Automix** | djay (Automix AI), VDJ, Mixxx (Auto DJ), rekordbox | **P0** (básico) / **P1** ("IA") | P0: fila com transição beat-matched num ponto de frase (8, 16 ou 32 compassos) escolhido pela análise, EQ swap e duração configurável. P1: escolhe o tipo de transição (troca de graves, filtro, echo-out, troca de vocal com stems) pela energia e estrutura das faixas, e sugere a próxima faixa por tom, BPM ±6 %, energia e similaridade. Tudo local, sem nuvem. |
| 21 | **Separação de stems** | djay (Neural Mix), Serato, rekordbox, Traktor, VDJ | **P1** (pré-renderizado no homelab) / **P2** (no aparelho) | Quatro stems (vocal, bateria, baixo, harmonia), com volume, mute/solo e FX send por stem e um "acapella/instrumental" em um toque. Detalhes na seção 2.6. |
| 22 | **Biblioteca com busca, filtros e crates** | todos | **P0** | Busca do Vitrola (`search3`), playlists do Navidrome como crates, filtros por BPM, tom e energia, histórico do set, colunas configuráveis e "preparar set" (fila marcada). Seção 4. |
| 23 | **Preparar set offline** | rekordbox (export USB), djay | **P0** | Baixa e analisa uma playlist ou crate inteira antes da festa. **O set não pode depender da rede no local** (Tailscale em 4G numa festa é um risco). Cota e indicador de "pronto para tocar offline". |
| 24 | **Controladores MIDI** (Pioneer DDJ, Numark, Hercules) | todos | **P1** | MIDI *class-compliant* via CoreMIDI (iOS/macOS) e `android.media.midi`, com USB e BLE MIDI. Primeiro alvo sugerido: **Pioneer DDJ-FLX4** (tem placa de 4 canais, o que resolve a pré-escuta), depois DDJ-200 (BLE) e Numark Mixtrack. MIDI *learn* e mapeamentos em formato compatível com o Mixxx (seção 3.6). |
| 25 | **Controladores HID** (Traktor Kontrol, etc.) | Traktor, Serato, Mixxx | **P2** | Só desktop e Android (USB host). O iOS não expõe HID USB genérico para apps de loja. |
| 26 | **Ableton Link** | todos; no Mixxx o status não foi confirmado | **P2** | Sync de tempo com outros apps e aparelhos na LAN, via `ssa-midi`. É P1 no motor por causa da DAW, mas P2 no DJ. Para builds de loja, o motor pede a licença proprietária à Ableton (`audio-engine.md` §8). |
| 27 | **Saída para hardware de DJ / DVS** (timecode) | Serato, Traktor, djay | **P2+** | Fora do escopo até o dono pedir. |
| 28 | **Vídeo / letras na tela** | VDJ, djay | **P2** | Letras sincronizadas já existem no Vitrola (LRC/OpenSubsonic). "Karaokê de set" é um bônus barato, mas não prioritário. |
| 29 | **Importar cues de outros apps** | rekordbox XML, tags Serato | **P2** | Lê rekordbox XML e tags GEOB do Serato. Os parsers do Mixxx servem de referência; a licença vale para o código, então seria uma implementação própria ou no homelab. |
| 30 | **Streaming de terceiros** (Spotify, Beatport, Tidal) | todos | **Fora de escopo** | O Agulha toca a biblioteca própria. Comprar ou baixar música é papel do Vitrola (Lidarr/importador). |

### 1.3 Onde dá para ser "mais polido" que eles

- **Cor da capa por deck.** Cada deck herda a paleta da sua capa (`deriveArtworkPalette`), e o brilho ambiente da tela acompanha o crossfader: com o fader todo em A, o fundo tem a cor de A; no meio, mistura as duas. Ninguém no mercado faz isso, e é a assinatura visual da família Vitrola.
- **Hápticos com propósito.** *Detent* no 0 % do pitch, no centro do EQ e do filtro e no meio do crossfader. Pulso leve na batida do deck em cue quando o fone está desligado (opcional).
- **Waveform de 3 bandas** (graves em vermelho ou âmbar, médios em verde, agudos em azul, como o rekordbox RGB), desenhada na GPU a 120 Hz, com zoom por pinça e marcas de frase a cada 16 compassos.
- **Grade flexível de verdade** para música tocada ao vivo. Com o acervo do dono (MPB, rock), isso pesa mais do que para um DJ de house.
- **Zero conta e zero nuvem**: a análise, os stems e a "IA" do automix rodam em casa.
- **Calma por padrão.** Em celular retrato aparece só o essencial (camada 0). FX, pads e stems surgem por gesto ou aba, seguindo as camadas 0/1/2 de `market-players-benchmark.md`.

---

## 2. Necessidades do motor de áudio para DJ

> Estes são **requisitos** do DJ. A arquitetura do motor está decidida em `audio-engine.md` (Rust, `ssa-core`/`ssa-io`/`ssa-stretch`/`ssa-analysis`). Os itens abaixo dizem o que o DJ cobra desse motor e foram resumidos em `audio-engine.md` §11.

### 2.1 Por que o player atual não serve

O Vitrola mobile usa `expo-audio` (ExoPlayer/AVPlayer) com um patch de amostragem de sinal (`patches/expo-audio+58.0.12.patch`). Players de alto nível não fazem mixagem de dois sinais com relógio comum, time-stretch por deck, reprodução reversa, scratch com variação de velocidade por amostra, EQ e filtro por canal, nem duas saídas (master e cue). O DJ precisa de um **grafo de áudio próprio num thread de tempo real**, controlado do JS sem passar pela bridge (JSI ou memória compartilhada). É exatamente o que o motor compartilhado entrega. Descartado: `react-native-audio-api` (Software Mansion). O DSP de DJ (stretch, física do prato) teria de ser nativo de qualquer forma, e os worklets em JS somam latência a cada nó encadeado.

### 2.2 Latência (metas para o spike F0)

| Métrica | Meta iOS/iPadOS | Meta Android (S24 e intermediário) | Meta desktop |
|---|---|---|---|
| Buffer de saída (segue `audio-engine.md` §4.1) | iPad 128, iPhone 256 @ 48 kHz | Oboe/AAudio MMAP, o menor estável (96–192) | 128–256 frames |
| Toque no prato → som | **iPad ≤ 20 ms, iPhone ≤ 25 ms** (o digitalizador domina) | **≤ 35 ms** (S24); ≤ 45 ms (intermediário) | ≤ 15 ms (mouse/trackpad) |
| MIDI (jog da controladora) → som | ≤ 10 ms | ≤ 20 ms | ≤ 10 ms |
| Desvio entre decks em SYNC | 0 amostras de deriva acumulada em 60 min (relógio único) | idem | idem |
| *Dropouts* | 0 em 30 min com 2 decks + keylock + 2 FX | idem | idem |

Mais três requisitos:
- **Compensação de latência visual.** O playhead da waveform é desenhado na posição *audível* (posição do motor menos a latência de saída informada pelo SO), não na posição do buffer.
- **Thread de áudio sem alocação nem locks.** Comandos da UI entram por fila *lock-free*; posição, níveis e VU saem por memória compartilhada lida na UI (Reanimated/Skia), sem eventos por frame na bridge.
- **Sessão de áudio**: categoria *playback* com mixagem exclusiva, sem *ducking*. Tratar interrupções (ligação, alarme) pausando com *fade* curto.

### 2.3 Time-stretch e keylock

Decisão do motor (`audio-engine.md` §1 e §8), que o DJ endossa:

| Biblioteca | Licença | Qualidade / CPU | Situação |
|---|---|---|---|
| **Signalsmith Stretch** | **MIT** (verificado) | Boa qualidade, C++11 header-only, FFT com Accelerate opcional, crates Rust existentes, tempo real previsto pelo autor | **Padrão** (`ssa-stretch`) |
| **Bungee** | MPL-2.0 | Alternativa em tempo real | Segunda opção do motor |
| Rubber Band (R2/R3) | GPL-2.0+ ou comercial | Referência de qualidade (R3), mais pesado; sem licença comercial não pode ir para a Mac App Store | Não usar |
| SoundTouch | LGPL-2.1 | Leve, qualidade inferior | Não necessário |
| Superpowered, zplane élastique | comerciais | Excelentes | Incompatíveis com a filosofia da suite |

Em CPU, keylock em dois decks (oito, com stems) num Android intermediário é o caso mais arriscado. O F0 mede esse cenário.

Requisitos: troca de razão de tempo sem *glitch* a cada buffer (o fader de pitch mexe continuamente), pitch independente para *key shift*, latência do stretch compensada na fase do SYNC e modo "vinil" (resampling puro, sem stretch) para scratch, já que scratch nunca passa pelo stretch.

### 2.4 Decodificação FLAC e formatos

- **Formatos**: FLAC 16/24-bit até 192 kHz (o grosso da biblioteca), mais MP3, AAC/ALAC e Opus/Vorbis, que existem na biblioteca. Decodificação pelo **Symphonia** (MPL-2.0), decisão do motor, com AudioToolbox/MediaCodec como *fallback* para AAC/ALAC se for preciso.
- **Taxa de amostragem**: converter na carga para a taxa do dispositivo (normalmente 48 kHz) com resampler de boa qualidade. O DJ não precisa do caminho bit-perfect do Vitrola; o mix soma sinais de qualquer jeito.
- **Memória**: 6 min de PCM estéreo em float32 a 48 kHz ocupam ~138 MB. Dois decks mais quatro stems cada não cabem na RAM de um celular. Estratégia: manter o **arquivo comprimido em cache de disco**, decodificar sob demanda com um cache de blocos PCM em volta do playhead e de cada hot cue/loop (pré-decodificação de ~10 s), e usar a *seektable* do FLAC (ou indexar os frames na análise) para saltos instantâneos. Scratch reverso lê os blocos já decodificados.

### 2.5 Streaming versus download prévio

| Modo | Quando | Comportamento |
|---|---|---|
| **Pré-cache (padrão)** | "Preparar set", playlists marcadas e faixas carregadas no deck | Baixa o original via `download.view` (ou `stream.view?format=raw`) para o cache do Agulha. O deck só fica "pronto" (cues, scratch e reverse liberados) com o arquivo 100 % local. |
| **Carga progressiva** | O usuário carrega uma faixa que não está em cache | Começa a tocar depois de ~5 s baixados. Enquanto baixa, **bloqueia** saltos para regiões ainda ausentes e mostra o progresso na própria waveform. Na rede da tailnet, um FLAC de 40 MB leva poucos segundos. |
| Streaming puro | — | **Não suportado** para decks. Só a pré-escuta rápida na biblioteca (botão de preview no fone) pode usar streaming. |

Cache: cota configurável com expulsão LRU, nunca apagando faixas do set marcado. Se o dono aprovar (pergunta Q6), o Agulha pode ler **os downloads do Vitrola** por um App Group compartilhado e evitar baixar o mesmo FLAC duas vezes. Isso acopla os dois apps, então está como opção, não como padrão. Já para os blobs do Acervo (samples dos pads, stems), o Agulha entra no App Group `group.org.selfstream.creative` previsto em `sound-library.md` §6, junto com a DAW e o Pad.

### 2.6 Análise (BPM, tom, waveform, energia) e stems: cliente ou homelab?

**Decisão proposta: híbrido, com o worker do Acervo como fonte principal e o mesmo `ssa-analysis` nos dois lados.**

| Etapa | Onde | Ferramenta | Saída |
|---|---|---|---|
| Waveform de 3 bandas (picos por banda) | Acervo worker; cliente como *fallback* | `ssa-analysis` (picos multi-resolução), com extensão de 3 bandas pedida na seção 7 | ~150 pontos/s × 3 bandas em `uint8`; ~160 KB por faixa de 6 min, comprimível |
| BPM + beatgrid (constante; flexível em P1) | Acervo worker; cliente como *fallback* | `ssa-analysis`. A grade flexível pede saída como lista de batidas, não só BPM (seção 7) | batidas (s), downbeats, BPM médio e por trecho, confiança |
| Tom | Acervo worker; cliente como *fallback* | `ssa-analysis` (Krumhansl/Temperley + chroma) | tom + confiança, Camelot |
| Energia, frases, intro/outro, sugestões de cue | Acervo worker | heurística do DJ sobre a saída do `ssa-analysis` (compassos de 16/32 batidas) | segmentos, pontos de mix para o automix |
| Loudness | Acervo worker | `ssa-analysis` (EBU R128, true peak) | LUFS, *true peak*; o ReplayGain existente é *fallback* |
| **Stems (4)** | **Acervo worker, em segundo plano** (`sound-library.md` §5.5, já aceita `vitrolaSongId`) | Demucs/HTDemucs (**código MIT**; **pesos com termos contestados**, ver abaixo) | 4 arquivos (FLAC 16-bit, ou o contêiner NI `.stem.mp4` com ALAC, legível pelo Mixxx) |
| Stems no aparelho | **P2** | HTDemucs em Core ML fp16 (Neural Engine) / NNAPI; há conversões públicas, mas **sem benchmark de tempo real em iPhone** | Só para faixas sem stems prontos |

Por que o homelab é o principal:
- Analisa a biblioteca inteira **uma vez** e serve celular, iPad e Mac, sem gastar bateria e sem resultados diferentes entre aparelhos (o detector é o mesmo crate em todos os lados).
- Stems de qualidade custam minutos de CPU por faixa. Com 10 mil faixas, é trabalho de fila noturna. Prioridade: faixas de sets preparados primeiro, depois as mais tocadas.

Ressalvas críticas:
- **Precisão do `ssa-analysis` é o maior risco técnico do DJ.** BPM e grade errados quebram o SYNC. Proposta: no homelab, comparar o `ssa-analysis` contra Essentia (AGPL) e libKeyFinder/QM-DSP (GPL), **só como banco de teste** e nunca no produto, num conjunto rotulado de 400 faixas do próprio acervo (critério em F1).
- **Pesos de modelos de stems**: o código do Demucs é MIT, mas os pesos foram treinados com MusDB, que tem termos de pesquisa (`audio-engine.md` §12). Os pesos rodam no homelab do usuário, instalados por ele, e o app não os distribui. Outros modelos (BS-RoFormer, MDX/UVR) só com licença explícita.
- **Modelos de ML do Essentia** (TempoCNN e similares) têm licenças próprias, algumas CC BY-NC. Mais um motivo para o Essentia ficar só como referência de teste.
- Stems de 10 mil faixas em FLAC ocupam ~4× o acervo em disco. Por isso o padrão proposto é **sob demanda** (sets preparados, favoritos), com cota (pergunta Q5).

**Cache e identidade**: a chave é `songId` do Navidrome **+ hash do conteúdo** (SHA-256 dos primeiros MB e do tamanho, ou o hash completo calculado uma vez). Se o arquivo for retagueado, o `songId` pode mudar e o hash não; se o arquivo for substituído, o hash muda e a análise é refeita. O resultado é versionado (`analysisVersion`) para reanalisar quando o algoritmo melhorar. **Edições do usuário** (grade corrigida, hot cues, loops salvos) ficam separadas da análise automática e nunca são sobrescritas por reanálise.

### 2.7 Saídas, rotas e gravação

- Grafo: deck → (stretch/scratch) → stems → EQ → filtro → FX → fader de canal → crossfader → master (limiter) → saída principal. Em paralelo: o *tap* pré-fader de cada canal com cue ligado vai para o barramento de cue, que vai para a saída de fone.
- Rotas: **estéreo** (sem pré-escuta), **split mono** (L master / R cue), **multicanal** (canais 1-2 master, 3-4 cue) com seleção de dispositivo. No desktop, dois dispositivos distintos com compensação de *drift* em F3.
- Gravação: *tap* do master pós-limiter, gravado por um thread fora do tempo real (ring buffer → arquivo), sem nunca bloquear o áudio.

---

## 3. Arquitetura proposta (apenas o que o DJ precisa)

### 3.1 Componentes

```text
┌──────────────── Agulha (Expo/React Native, iOS/iPadOS/Android) ──────────────┐
│  UI (RN + Reanimated + Skia)   ← memória compartilhada (posição, VU, níveis)   │
│  Estado do set (decks, fila, cues editados)                                   │
│  Módulo Expo `selfstream-audio` ──comandos──► motor `ssa-*` (Rust, C ABI)     │
│                                              • decks: varispeed/scratch,       │
│                                                keylock (ssa-stretch)           │
│                                              • mixer DJ, EQ, FX, gravação      │
│                                              • I/O: RemoteIO/multiRoute | Oboe │
│  MIDI: ssa-midi (UMP) → scripts de controlador (Lua, mlua)                    │
└──────────┬────────────────────────────────────────────┬──────────────────────┘
           │ OpenSubsonic (pareamento Vitrola)           │ API do Acervo (pareamento v2)
           ▼                                             ▼
   Navidrome :8470 (Vitrola)               Acervo :8560 / worker :8561 (homelab, Rust)
   (faixas, capas, busca, playlists)       • análise de faixas do Vitrola (ssa-analysis)
                                           • jobs de stems (§5.5 do sound-library)
                                           • edições do DJ por usuário (grade, cues, loops)
                                           • samples/kits para os pads do DJ
                                           • lê o volume da música só para leitura
```

### 3.2 Servidor: estender o Acervo, não criar outro

A crítica que o `pads.md` faz ao próprio Pad vale também aqui: cada servidor a mais é porta, unit systemd, backup e auditoria a mais. O Acervo (`sound-library.md`) já tem worker com `ssa-analysis`, jobs de stems que aceitam `vitrolaSongId`, pareamento v2, favoritos sincronizados e o App Group criativo. **Proposta: o DJ é cliente do Acervo**, com as extensões da seção 7:
- análise de faixas do Vitrola (não de samples), chaveada por `vitrolaSongId` + hash;
- edições do usuário (grade, hot cues, loops salvos) em `/v1/me/...`, com concorrência otimista por `rev`;
- recebimento de sets gravados, repassados ao `inbox/` do Vitrola (seção 4).

O worker precisa **ler os arquivos originais da biblioteca do Vitrola** (montagem somente leitura do `MUSIC_ROOT`, como o `homelab-music` faz) ou baixá-los via OpenSubsonic. A montagem é mais simples e evita tráfego.

- **Portas**: nenhuma nova; usa `8560`/`8561`. **Plano B**, se a thread da DAW mantiver o Acervo restrito a samples: hub próprio do Agulha numa faixa nova (ex.: `8570–8572`), reservada em `docs/ports-and-routes.md` só quando decidido.
- **Sem servidor**: o Agulha **funciona só com um Navidrome puro** (de amigo ou de outra pessoa). Analisa no aparelho com o mesmo `ssa-analysis` e guarda edições localmente. Análise e stems no servidor são capability anunciada no discovery do Acervo.

### 3.3 Cliente

- Base: Expo SDK 58 / RN 0.88, o mesmo stack do Vitrola, para reaproveitar `opensubsonic.ts`, a camada de pareamento, `artwork-palette.ts`, `glass.tsx` e `ambient.tsx`.
- **Reuso de UI**: hoje esses arquivos vivem dentro de `apps/discoteca/expo-client/src/ui`. Com um segundo consumidor (o Agulha), vale extraí-los para um pacote compartilhado (ex.: `packages/suite-ui-native`, publicado do monorepo da suite), em vez de copiar. Decisão na pergunta Q4.
- Waveforms, pratos e VU em **react-native-skia**, com animação lendo *shared values* alimentados pelo motor (sem `setState` por frame).
- Orientação: o app inteiro aceita retrato e paisagem. O layout muda por tamanho de janela, não por aparelho (seção 6).

### 3.4 Desktop (futuro)

Segue a decisão do motor (`audio-engine.md` §9): **Tauri v2** linka os crates direto, e a mesma UI React roda via react-native-web e Skia CanvasKit. Mac, Linux e Windows saem do mesmo shell. Um app SwiftUI separado no estilo do `mac-companion` só faria sentido se o Tauri falhar no polimento visual; nesse caso a decisão volta ao dono.

### 3.5 MIDI

O motor já prevê **scripts de controlador em Lua** (`mlua`) sobre `ssa-midi` (UMP), com MIDI *learn* na UI. O Agulha usa esse runtime. Os mapeamentos oficiais (FLX4 primeiro) são escritos do zero sob AGPL. Importar mapeamentos do Mixxx (XML + JS) daria acesso a centenas de controladoras, mas eles são GPL e em outra linguagem: fica para **P2** como conversor executado pelo usuário, nunca embutido no binário de loja.

### 3.6 Algoritmos para estudar ou reaproveitar do Mixxx

O Mixxx é **GPL-2.0-or-later** (confirmado no `LICENSE`), o que permite combiná-lo com AGPL-3.0: GPL-2+ pode ser usado como GPL-3, e GPL-3 e AGPL-3 se combinam pela cláusula 13 de ambas. Vale estudar o modelo de SYNC (líder/seguidor), o *quantize*, o *beat jump*, o formato de mapeamento de controladoras, o Auto DJ, os parsers de rekordbox/Serato e o suporte a `.stem.mp4`. A licença permitiria reaproveitar código, mas o motor da suite é Rust e mantém copyleft de terceiros fora do binário (seção 3.7). Por isso o Mixxx entra como **estudo de comportamento e fonte de casos de teste**, não como código copiado.

### 3.7 Licenças: o ponto crítico das lojas

A suite é **AGPL-3.0-or-later** e o dono é titular do próprio código. Pode publicá-lo na App Store e, como propõe `audio-engine.md` §8, acrescentar uma permissão adicional (AGPL §7) que autorize as lojas. O que ele **não pode** é conceder exceções em nome de terceiros: os termos da App Store conflitam com a GPL/AGPL, e há precedente de app GPL retirado da loja por reclamação de um coautor. O Agulha segue a tabela de licenças do motor e acrescenta:

| Onde | Pode levar |
|---|---|
| Binário de loja (iOS/iPadOS, Google Play) | Código próprio AGPL (com a permissão §7) + o motor (só dependências permissivas, `audio-engine.md` §8) + react-native-skia. Ableton Link só com a licença proprietária da Ableton. |
| Homelab (Acervo) | O mesmo `ssa-analysis`; pesos do Demucs instalados pelo usuário; Essentia/libKeyFinder/QM-DSP **apenas** como banco de comparação de precisão. |
| Desktop fora de loja (GitHub Releases, Homebrew), F-Droid | Igual ao binário de loja. Não há motivo para divergir; manter um só conjunto de dependências simplifica. |
| **Não usar** | Código e mapeamentos do Mixxx dentro do app (só estudo de comportamento), Rubber Band, JUCE, Superpowered, zplane. |

---

## 4. Integração com a suite (avaliação crítica)

| App | Integração | Veredito |
|---|---|---|
| **Vitrola** | Biblioteca via OpenSubsonic (Navidrome `:8470`): `search3`, `getAlbumList2`, `getPlaylists`, `getSong` (`bpm`, `replayGain`, `musicBrainzId` já existem no tipo `Song` de `opensubsonic.ts`), `download.view`/`stream.view?format=raw`, capas e `scrobble` opcional. Atalho "Mixar no Agulha" no menu de faixa e playlist do Vitrola (`agulha://load?song=<id>&deck=A`). Sets gravados vão para a biblioteca do Vitrola (P1). | **Essencial.** É a razão de existir. |
| **Vitrola: sets gravados** | O Agulha envia a gravação ao seu serviço, que a coloca no `inbox/` do Vitrola como álbum "Sets", com artista = DJ, data e tracklist como capítulos/cue sheet. O importador existente cataloga. | **P1, vale a pena.** Fecha o ciclo "toquei → ouço depois". |
| **Lobby** (pareamento v2/SSO) | Pareamento por QR + código de 6 dígitos com o serviço Agulha e, pelo mesmo convite, as credenciais do Navidrome do Vitrola. Sem o serviço, o Agulha usa só o pareamento do Vitrola (Navidrome puro). | **Essencial**, seguindo `pairing-protocol.md`. |
| **Acervo** (`8560–8562`) | Análise das faixas do Vitrola, jobs de stems, edições do DJ sincronizadas e samples/kits para os pads do DJ. | **Essencial no plano proposto** (seção 3.2), com as extensões da seção 7. |
| **Pad** (`pads.md`, nome proposto "Batuque") e **DAW** | O mesmo motor e o mesmo formato de programa: kits do Pad carregam no sampler do DJ (`pads.md` já prevê). Stems gerados para o DJ servem de material para o Pad e a DAW, e o inverso também. Um loop do set pode ir para o Pad como sample com a origem registrada. | **Alto valor e quase de graça**, porque o motor e o Acervo são os mesmos. |
| **Engine Room** | Mostra a fila de análise e stems do Acervo, a CPU e o uso de disco. | **Barato e útil**: vem das métricas e do discovery padrão do Acervo. |
| **Dita Keyboard** | Ditar uma busca na biblioteca do Agulha. | Sai de graça: é só o teclado. Nada a construir. |
| **Enxame** | Baixar música para tocar. | **Não.** Aquisição de música já é papel do Vitrola (Lidarr/importador). Ligar o DJ ao Enxame criaria um atalho de pirataria dentro de um app de performance, sem ganho real. No máximo o Enxame entrega no inbox do Vitrola, como já faz. |
| **Nota Bene** | Exportar a tracklist do set como nota Markdown. | **Fraco.** A tracklist já vai junto da gravação no Vitrola. Só se o dono pedir (P2). |
| **Almanaque** | Agenda de gigs. | **Não.** Calendário genérico resolve. |
| Revela, Matinê, Baú, Folio, Lume | — | Sem integração útil. Não forçar. |

---

## 5. Recomendação: modo do Vitrola ou app separado?

### 5.1 Comparação

| Critério | Modo dentro do Vitrola | App separado (Agulha) |
|---|---|---|
| Motor de áudio | Dois motores no mesmo app (`expo-audio` para ouvir e motor DJ para mixar), com conflito de sessão de áudio e de Now Playing | Um motor próprio, sessão de áudio exclusiva |
| Tamanho e permissões | O Vitrola leva motor nativo, MIDI, gravação e, no futuro, modelos de stems (dezenas a centenas de MB) para todo ouvinte | Só quem quer DJ instala |
| UX | Fere a regra "anti-cockpit" do Vitrola; o player calmo e o DJ têm modelos mentais opostos (fila vs. dois decks ao vivo) | Cada app otimiza seu próprio modelo |
| Orientação | O Vitrola é retrato-primeiro; o DJ é paisagem-primeiro | Livre |
| Ciclo de release e lojas | Bugs de DJ seguram releases do player | Independentes; categoria de loja "Música" com perfil próprio |
| Reuso | Máximo, mesmo código | Alto, via pacote compartilhado de UI e cliente OpenSubsonic (Q4) |
| Descoberta pelo usuário | Já está lá | Precisa de atalho no Vitrola e de entrada no Lobby/Portal |
| Ecossistema criativo (DAW, Pads) | Fica preso ao app de ouvir | Agulha, Pads e DAW formam a família "criativa" sobre o mesmo motor |

**Veredito: app separado.** O único custo real é a descoberta, e um botão "Mixar no Agulha" no Vitrola resolve. Para reduzir o custo de reuso, extrair o design system nativo para um pacote compartilhado.

### 5.2 Identidade sugerida

| Campo | Proposta | Alternativas |
|---|---|---|
| Nome | **Agulha** (a agulha do toca-discos, que conversa com "Vitrola") | **Pista**, **Baile**, **Platô** |
| Slug | `agulha` | `pista`, `baile` |
| Bundle / Application ID | `org.selfstream.agulha` | `org.selfstream.<slug>` |
| Scheme | `agulha://` | — |
| Pasta | `apps/agulha` (repositório próprio) | — |
| Dados no servidor | Nenhum diretório próprio no plano proposto (vive no Acervo). No plano B: `<SUITE_DATA_ROOT>/agulha/` | — |
| Licença | AGPL-3.0-or-later | — |

---

## 6. Layouts por formato

Princípios: **um layout por classe de tamanho**, não por aparelho; alvos de toque ≥ 44 pt; a cor de cada deck vem da capa; vidro (`GlassSurface`) nos painéis, nunca atrás da waveform (contraste); VoiceOver/TalkBack com rótulos ("Deck A, 124,0 BPM, tom 8A, tocando, 2 minutos e 59 restantes") e ajustes por gesto de acessibilidade nos knobs.

### 6.1 Celular em paisagem (referências 1 e 2), principal no celular

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│124.0 8A  Título A   -02:59  ◉REC  -03:08   Título B  10A 124.0               │
│▁▃▅█▅▃▁▂▅██▅▂ waveform A (3 bandas) │ ▂▅█▅▂▁▃▅██▅▃ waveform B                │
├──────┬──────────────────────────┬──────────┬──────────────────────────┬──────┤
│ PITCH│      ╭──────────╮  ╲braço │   ⚙ FX   │      ╭──────────╮  ╲      │PITCH │
│  ║   │     │  CAPA A   │        │  EQ A|B  │     │  CAPA B   │         │  ║   │
│  ╫ 0 │     │  (prato)  │        │ H ◯  ◯ H │     │  (prato)  │         │  ╫ 0 │
│  ║   │      ╰──────────╯         │ M ◯  ◯ M │      ╰──────────╯         │  ║   │
│ SYNC │  [CUE] [▶]  [♪+] [⊞ pads] │ L ◯  ◯ L │  [♪+] [⊞ pads] [CUE] [▶]  │ SYNC │
├──────┴──────────────────────────┴──────────┴──────────────────────────┴──────┤
│ [1][2][3][4] hot cues A   ◁ ═════╪═════ ▷ crossfader   hot cues B [1][2][3][4]│
│ [LOOP 4] [½][2×]          ▶ AUTOMIX              [LOOP 4] [½][2×]             │
└──────────────────────────────────────────────────────────────────────────────┘
```

- Toque longo no prato alterna "prato" ↔ "waveform rolante grande" (como o djay Pro).
- A coluna central alterna EQ ↔ FX ↔ Stems por abas pequenas ou deslize vertical.
- A biblioteca é uma *sheet* que sobe do rodapé com arrasto e cobre metade da tela, com a busca focada.

### 6.2 Celular em retrato

```text
┌──────────────────────────────┐
│ ▁▃▅█▅▃ waveform A  124.0 8A  │
│ ▂▅█▅▂▁ waveform B  124.0 10A │
├──────────────────────────────┤
│  ╭────╮ A          B ╭────╮  │
│  │capa│ ▶ CUE  CUE ▶ │capa│  │   pratos menores, lado a lado
│  ╰────╯ SYNC     SYNC╰────╯  │
├──────────────────────────────┤
│ [EQ] [FX] [PADS] [STEMS]     │   segmentado: um painel por vez
│  H ◯   ◯ H                   │
│  M ◯   ◯ M      ║A   ║B      │   faders de canal
│  L ◯   ◯ L      ║    ║       │
├──────────────────────────────┤
│ ◁ ══════╪══════ ▷   AUTOMIX  │
├──────────────────────────────┤
│ 🔍 Biblioteca (sheet)         │
└──────────────────────────────┘
```

O retrato é o modo "casual e automix": o essencial cabe, e o resto fica a um toque.

### 6.3 iPad / tablet em paisagem (referência 3)

```text
┌───────────────────────────────────────────────────────────────────────────────┐
│[capa A] Título · Artista  KEY 8A  -01:58   ◉   -03:20  KEY 10A Título [capa B]│
├────────────┬───────────────────────────────────────────────────┬──────────────┤
│  ◯ jog A   │  ▁▃▅█▅▃▁▂▅█ waveform A (zoom, fase) ▅▃▁▂▅██▅▂      │   ◯ jog B     │
│ 110.0 BPM  │ ─────────────────────── playhead ─────────────────│  110.0 BPM    │
│ -4.3 %     │  ▂▅█▅▂▁▃▅██ waveform B (zoom, fase) █▅▃▁▂▅█▅▂      │  0.0 %        │
│ [SYNC]  ║  │  overview A ▁▂▃▅▃▂▁▂▃▅  ·  overview B ▁▂▃▅▃▂▁▂▃▅    │  ║  [SYNC]    │
├────────────┴───────┬───────────┬───────────────┬───────────┬──┴──────────────┤
│ [▶] [CUE] [SET] ↷  │ EQ A ◯◯◯ ║ │ ◁ ══╪══ ▷     │ ║ ◯◯◯ EQ B │ ↷ [SET][CUE][▶]  │
│ PADS: HOT LOOP ROLL│ FX A  ◯   │ HEADPHONE mix │   ◯ FX B  │ PADS: HOT LOOP  │
├──────────┬─────────┴───────────┴───────────────┴───────────┴─────────────────┤
│ Sidebar  │ Bass House · 18 faixas · 58 min      [BPM ▾][Tom ▾][Energia ▾] 🔍  │
│ Playlists│ ▶ It's time      The Fountastics   02:48  115  8A  ▮▮▮▯  [A][B]   │
│ Crates   │   Porridge        …                 03:10  118  9A  ▮▮▯▯  [A][B]   │
│ Histórico│   Mirage          Sonic Alchemist   03:20  110  10A ▮▮▮▮  [A][B]   │
│ Preparar │   (cor do tom = compatibilidade com o deck tocando)               │
└──────────┴───────────────────────────────────────────────────────────────────┘
```

A divisória entre decks e biblioteca é arrastável, com três posições: decks em tela cheia, metade, ou biblioteca grande.

### 6.4 iPad em retrato

Pilha vertical: as duas waveforms em cima, depois os decks lado a lado (jog + transporte), o mixer e, embaixo, a biblioteca ocupando 40 % da tela. É o mesmo componente do 6.3, reorganizado.

### 6.5 Desktop (F3)

Layout do 6.3 com teclado e mouse: atalhos à moda do Mixxx (Q/W cues, setas para navegar na biblioteca, Shift+setas para carregar no deck) e opção de 4 decks e da janela da biblioteca destacável.

### 6.6 Tela FX / PAD (referência 4)

Por deck: seletor **PAD / INSTANT / MANUAL**.
- **PAD**: pad XY (X = tempo de batida, Y = wet/dry).
- **INSTANT**: 8 botões que aplicam o efeito enquanto pressionados (Echo out, Brake, Roll…).
- **MANUAL**: cadeia de 3 slots com liga/desliga e 2 parâmetros cada.

O centro mostra as waveforms empilhadas em vertical (estilo da referência 4) com os VUs. No celular, essa tela substitui a coluna central em paisagem.

---

## 7. Pedidos aos contratos compartilhados (para a thread da DAW)

**Motor (`audio-engine.md`)**: os requisitos foram acrescentados em `audio-engine.md` §11 → DJ, sem mexer nas decisões das seções 1 a 10. Resumo:
1. Saída do `ssa-analysis` com **lista de batidas e downbeats** (grade flexível), não só BPM; picos de **3 bandas** (graves, médios, agudos) para a waveform RGB.
2. Deck com velocidade variável e **reversa por amostra** (scratch), independente do keylock; troca contínua da razão do stretch sem glitch e latência do stretch informada, para compensar a fase no SYNC.
3. Leitura de arquivos maiores que a RAM com **salto instantâneo** (cache de blocos em volta do playhead, hot cues e loops); carga progressiva que avisa quais regiões já estão disponíveis.
4. Posição **audível** (descontada a latência de saída) exposta na memória compartilhada; VU por canal e master.
5. Barramento de cue com *cue mix* e os três modos de saída; *limiter* true-peak no master.
6. Gravação do master com marcadores (troca de faixa) para gerar a tracklist.
7. Física de prato (inércia, backspin, brake) como nó de DSP do deck, parametrizável, testada por render determinístico.

**Acervo (`sound-library.md`)**: pedidos, ainda sem decisão:
1. **Análise de faixas do Vitrola**: `GET/POST /v1/tracks/{vitrolaSongId}/analysis` (fila com prioridade, chave `songId` + hash, `analysisVersion`) e leitura somente leitura do `MUSIC_ROOT`. É um tipo novo, "faixa de biblioteca", que não vira item do catálogo de samples.
2. **Edições do DJ por usuário**: `GET/PUT /v1/me/tracks/{vitrolaSongId}/dj` (grade corrigida, hot cues com cor e rótulo, loops salvos) com `rev` otimista, mais o feed `/v1/changes` para sincronizar aparelhos.
3. **Stems** (§5.5 já existe): prioridade para faixas de sets preparados; o resultado é servido por `Range`, para o deck carregar sem esperar o arquivo inteiro.
4. **Sets gravados**: `POST /v1/sets` (upload em chunks, como as importações), que entrega a gravação + `.cue` no `inbox/` do Vitrola com o nome do álbum "Sets".
5. **Pads do DJ**: busca de one-shots e loops por tipo e BPM, e os kits do Pad, já cobertos pela API atual.
6. Escopo `acervo:dj` (ou reuso de `acervo:write`) no token do aparelho.

---

## 8. Plano em fases e critérios de aceite

### F0: Spike de motor (1–2 semanas, descartável)
- Feito **junto com a Fase 0 do motor** (thread da DAW), com o DJ como caso de teste de keylock e saída de cue: Expo dev client + `selfstream-audio`; 2 decks tocando FLAC do Navidrome; keylock Signalsmith; scratch no toque; crossfader; os três modos de cue (incluindo `multiRoute` com hardware real).
- **Aceite**: medições publicadas (seção 2.2) em iPhone, iPad e Galaxy S24 + um Android intermediário. 30 min sem *dropout* com 2 decks + keylock. CPU do áudio < 25 % de um núcleo no iPhone. Precisão do `ssa-analysis` medida no conjunto de teste (F1).

### F1: MVP (todos os P0)
- Biblioteca (busca, playlists, filtros BPM/tom), carga progressiva + pré-cache "Preparar set" offline, análise no aparelho (BPM, grade constante, tom, waveform 3 bandas, loudness), dois decks com prato/scratch, pitch e keylock, SYNC e quantize, 8 hot cues, loops e beat jump, EQ 3 bandas + filtro, 4 FX, crossfader com curvas, pré-escuta (split e 4 canais), gravação com tracklist, automix básico. Layouts 6.1, 6.2 e 6.3. Pareamento com o Vitrola.
- **Aceite**:
  - Um set de 60 min em modo avião, com 20 faixas preparadas, sem nenhuma requisição de rede.
  - SYNC mantém fase de duas faixas de 124 BPM em 30 min sem deriva audível (teste automatizado de correlação de batida).
  - BPM correto (±0,1, ou dobro/metade) em ≥ 95 % de um conjunto de teste de 200 faixas eletrônicas e ≥ 85 % em 200 faixas de MPB/rock; tom compatível (mesmo ou relativo) em ≥ 75 %.
  - Pré-escuta funciona com cabo divisor e com uma controladora/interface de 4 canais.
  - Testes de unidade para grade, quantize, curvas de crossfader e automix; VoiceOver lê todos os controles.
  - `suite-audit` passa; bundle `org.selfstream.agulha`; zero URL pessoal no código.

### F2: Nível dos líderes (P1)
- Extensões do Acervo (análise da biblioteca, edições sincronizadas, stems sob demanda via Demucs; seção 7), stems nos decks, FX completos e tela FX/PAD, performance pads, grade flexível, slip mode, sugestões de cue, automix "IA" com sugestão harmônica, MIDI com FLX4 primeiro + MIDI learn + importação de mapeamentos, envio de sets ao Vitrola, atalho no Vitrola, Engine Room.
- **Aceite**: a análise de 10 mil faixas termina sem intervenção (tempo medido e publicado). Edição de grade feita no iPad aparece no celular em < 5 s. Stems de uma faixa carregam em < 3 s (pré-renderizados) e tocam em fase com o original. FLX4 cobre todo o painel (jogs, pads, EQ, fader, cue) com latência MIDI dentro da meta. Um set gravado aparece no Vitrola com tracklist navegável.

### F3: Diferenciais e desktop (P2)
- Stems no aparelho (Core ML/NNAPI) para faixas sem pré-render, 4 decks no iPad, desktop (Mac primeiro), HID no desktop/Android, Ableton Link, importação rekordbox/Serato, letras no set.
- **Aceite** definido no início da fase, a partir do que F2 ensinar.

---

## 9. Perguntas e decisões para o dono

> Pare aqui. Nenhuma implementação começa antes destas respostas e das novas referências.

1. **Q1. App separado ou modo do Vitrola?** A recomendação é app separado + atalho no Vitrola (seção 5). Concorda?
2. **Q2. Nome**: **Agulha** (`org.selfstream.agulha`), Pista, Baile ou outro?
3. **Q3. Prioridade de aparelho no MVP**: iPhone, iPad ou Galaxy S24 primeiro? Isso define onde as metas de latência são medidas antes de tudo.
4. **Q4. Design system compartilhado**: extrair `glass`, `ambient` e `artwork-palette` do Vitrola para um pacote comum (mexe no repositório do Vitrola) ou copiar e divergir?
5. **Q5. Stems**: gerar sob demanda (sets preparados e favoritos) ou para a biblioteca inteira? Qual cota de disco no homelab, e o homelab tem GPU para isso?
6. **Q6. Cache compartilhado com o Vitrola** (App Group, evita baixar o mesmo FLAC duas vezes) ou caches separados e independentes?
7. **Q7. Controladora**: você tem ou pretende ter alguma (DDJ-FLX4, DDJ-200, Numark, Traktor)? Ela vira o primeiro alvo MIDI e a forma recomendada de pré-escuta.
8. **Q8. Uso principal**: festa/apresentação (prioriza confiabilidade offline, pré-escuta e gravação), casa/diversão (prioriza automix e visual) ou criação de mixes e mashups (prioriza stems e loops)?
9. **Q9. Servidor**: aceita que o DJ **não tenha servidor próprio** e use o Acervo, com as extensões da seção 7 (análise de faixas do Vitrola, edições do DJ, sets)? Isso depende também da thread da DAW. A alternativa é um hub do Agulha numa faixa nova de portas.
10. **Q10. Gêneros do acervo**: muita música tocada ao vivo (MPB, rock, jazz) torna a grade flexível prioridade maior. Ela sobe de P1 para P0?
11. **Q11. Amigos**: o Agulha deve funcionar com o Navidrome de um amigo (só OpenSubsonic, análise local) desde o MVP, ou é só para a sua biblioteca no início?
12. **Q12. Sets gravados**: vão para a biblioteca do Vitrola (álbum "Sets") automaticamente, ou ficam só no Agulha até você mandar?
13. **Q13. Desktop**: o motor já decidiu Tauri (Mac, Linux e Windows num shell só). Para o DJ, isso basta, ou você quer um Mac nativo em SwiftUI quando chegar a hora?
14. **Q14. Mais referências**: além do djay, quer algo emprestado do Serato, rekordbox ou Traktor (ex.: waveforms RGB empilhadas do rekordbox, o painel de stems do Traktor)?

---

## Fontes

Concorrentes
- [Algoriddim: djay Pro 5 (Neural Mix, Crossfader Fusion, Fluid Beatgrid)](https://algoriddim.com/press_releases/447-algoriddim-unveils-djay-pro-5-with-next-generation-neural-mix-crossfader-fusion-and-fluid-beatgrid-) · [Engadget sobre o djay Pro 5](https://www.engadget.com/ai-joins-you-in-the-dj-booth-with-algoriddims-djay-pro-5-150007224.html) · [MusicTech: Automix e Neural Mix](https://musictech.net/news/gear/algoriddim-free-dj-software-djay-pro-ai-automix-and-neural-mix/) · [Manual djay: Neural Mix](https://help.algoriddim.com/user-manual/djay-pro-mac/neural-mix)
- [djay: áudio e pré-escuta no iOS](https://help.algoriddim.com/user-manual/djay-ios/getting-started/audio) · [Comunidade Algoriddim: interface USB de 4 canais para pré-escuta](https://community.algoriddim.com/t/usb-audio-interface-for-pre-cueing/39270.md) · [Split Cue não disponível no iOS](https://community.algoriddim.com/t/split-cue-is-not-working-for-me/14325)
- [Serato DJ Pro 4.0.1: notas de versão](https://serato.com/dj/pro/downloads/4.0.1/releasenotes) · [Serato DJ Pro 4.0.4](https://serato.com/dj/pro/downloads/4.0.4/releasenotes) · [Serato DJ Pro 4.0 em beta público](https://sonicstate.com/amped/2025/08/05/much-anticipated-serato-dj-pro-40-now-in-public-beta/)
- [rekordbox: notas de versão](https://rekordbox.com/en/support/releasenote/) · [rekordbox v7.2.8: 4 stems](https://www.digitaldjtips.com/rekordbox-v7-2-8-adds-4-stem-separation/) · [rekordbox v7.2.16](https://rekordbox.com/en/2026/07/rekordbox-v7216-release-information/)
- [Traktor Pro 4 (Sound On Sound)](https://www.soundonsound.com/news/native-instruments-release-traktor-pro-4) · [Traktor Pro 4: geração de stems (DJ TechTools)](https://djtechtools.com/2024/07/17/traktor-pro-4-generate-stem-separated-tracks-from-your-library-in-this-new-update/)
- [VirtualDJ Stems](https://virtualdj.com/stems) · [VirtualDJ 2026: letras e sets com IA](https://www.digitaldjtips.com/?p=2795020) · [Melhores softwares de DJ em 2026](https://www.digitaldjtips.com/best-dj-software-2026/)
- [Mixxx 2.6 beta](https://mixxx.org/news/2025-05-11-mixxx-2_6_beta-released) · [Mixxx 2.5.6](https://mixxx.org/news/2026-03-27-mixxx-2_5_6-released/) · [Mixxx no GitHub (LICENSE: GPL-2.0-or-later)](https://github.com/mixxxdj/mixxx)

Motor, análise e licenças
- [Signalsmith Stretch (MIT), atribuição no Qt](https://doc.qt.io/QT-6/qtmultimedia-attribution-signalsmith-stretch.html) · [Crate Rust signalsmith-stretch](https://lib.rs/crates/signalsmith-stretch)
- [Rubber Band: licença](https://breakfastquay.com/rubberband/license.html) · [Rubber Band: visão geral](https://breakfastquay.com/rubberband)
- [Ableton Link](https://ableton.github.io/link) · [LinkKit (iOS)](https://ableton.github.io/linkkit)
- [react-native-audio-api: worklets](https://docs.swmansion.com/react-native-audio-api/docs/worklets/worklets-introduction)
- [JUCE: licença AGPLv3/comercial (Wikipedia)](https://en.wikipedia.org/wiki/JUCE) · [Fórum JUCE: JUCE 8 e projetos open source](https://forum.juce.com/t/juce8-license-and-open-source-projects/60987)
- [Demucs (MIT)](https://github.com/facebookresearch/demucs) · [HTDemucs em Core ML](https://huggingface.co/schism-audio/htdemucs-coreml) · [HTDemucs FT em Core ML](https://huggingface.co/schism-audio/htdemucs-ft-coreml)
- [Essentia (AGPL-3.0)](https://github.com/MTG/essentia) · [libKeyFinder (GPL-3.0)](https://github.com/mixxxdj/libkeyfinder) · [aubio (GPL-3.0)](https://github.com/aubio/aubio)
- [Navidrome: compatibilidade com a API Subsonic](https://www.navidrome.org/docs/developers/subsonic-api) · [Navidrome: suporte a BPM (#1087)](https://git.renun.xyz/renun/navidrome/src/commit/30bb3f7b435c2396f498e68fad896999434c73c6) · [OpenSubsonic](https://opensubsonic.netlify.app/docs/)

Base local: `docs/creative/audio-engine.md`, `docs/creative/sound-library.md`, `docs/creative/pads.md`, `apps/discoteca/docs/market-players-benchmark.md`, `apps/discoteca/expo-client/ARCHITECTURE.md`, `apps/discoteca/expo-client/opensubsonic.ts`, `apps/discoteca/expo-client/src/ui/{ambient,glass,artwork-palette}.ts(x)`, `docs/ports-and-routes.md`, `docs/storage-layout.md`, `docs/architecture.md`.
