# Pads: sampler e groovebox da suite (estudo e especificação, fase 1)

> **Atualização (2026-11-25):** DJ, Pads e DAW foram unificados num app só, o **Sarau**, onde viraram os modos DJ, Pads e Estúdio. Ver [`sarau.md`](sarau.md). A recomendação de app separado deste estudo fica substituída; o resto continua valendo.

> **Estado:** estudo, sem código de produto. Autor: thread do Pad. Data: 2026-11-25.
> **Docs irmãos:** [`daw.md`](daw.md) (thread da DAW), [`dj.md`](dj.md) (thread do DJ), [`audio-engine.md`](audio-engine.md) e [`sound-library.md`](sound-library.md), **ambos da thread da DAW**. Este documento não edita esses arquivos. A seção 3 lista o que o Pad precisa deles, para a thread da DAW incorporar.
> **Nome provisório neste texto:** "Pad" (a proposta de nome está na seção 5).

O objetivo é um sampler/groovebox no espírito da MPC, mais polido que os apps de referência, que usa a biblioteca lossless do Vitrola como fonte de samples e que funciona no celular, no iPad e, depois, no desktop, com controladores MIDI de qualquer porte.

---

## 1. Benchmark de recursos

### 1.1 Estado atual das referências (pesquisado em nov/2026)

| Produto | O que importa para nós |
|---|---|
| **Akai MPC 3.x** (One+, Live, X, Studio; software 3.10) | É a referência de fluxo. Programas **Drum** e **Keygroup** (motor Advanced Keygroup / Keygroup XL), Q-Links, 16 Levels, Note Repeat com swing, Time Correct, Arrange Mode (linha do tempo MIDI + áudio, estilo DAW), automação por faixa, bus e master. **MPC Stems** separa 4 stems (vocal, baixo, bateria, outros) e roda no próprio hardware (zplane Stems Efficient no hardware, Stems Pro no desktop). O **Slice Motion** randomiza os cortes de um loop para gerar variações. A versão 3.9 (jun/2026) adicionou osciladores (analógico, FM, ring mod, wavetable) como fonte de programas Drum/Keygroup. |
| **Native Instruments Maschine 3** (nov/2024) | Separação de stems integrada (tecnologia iZotope RX) que cria um Group com 4 slots; bounce in place; importa MP3/MP4/FLAC/OGG; edição MIDI; tempo por cena. Reviews: bom no stem, morno no resto. |
| **Koala Sampler** (iOS/Android, elf audio) | É a referência de *velocidade* no celular. Sampleia qualquer coisa, chop rápido, sequenciador de alta resolução, resample da saída (passando pelos FX), **Split Stems** desde 2022. Em mai/2026 passou a hospedar instrumentos e FX AUv3. Os FX também são vendidos como app separado (Koala FX). |
| **BeatMaker 3** (INTUA, iPad) | Não encontrei BeatMaker 4 publicado. É a referência de "MPC completa no iPad": AUv3/IAA, editor de padrões e de song em linha do tempo, e arrastar um MIDI para um pad troca o padrão ao vivo. Sem versão para iPhone. |
| **Novation Circuit Rhythm** | Grid FX ao vivo (lo-fi, stutter, beat repeat), sampleamento no aparelho, slice, reverse e resample, MIDI DIN in/out/thru, sync analógico. Reviews sentem falta de time-stretch. É a referência de **performance com grid e LED**. |
| **1010music Blackbox / Blackbox 2** (fw 3.1.9 e 1.1.5, nov/2026) | Loop, slice, one-shot, multisample e instrumentos MIDI externos em 4 faixas, com sequenciamento e edição de sample na tela de toque. O fw 1.1.5 trouxe automação. É a referência de **UI de toque para sample edit**. |
| **iMPC Pro 2** (Akai, iOS) | Referência histórica de "MPC no iPad" e da gravação de áudio interno. Está parado. |

**Lacunas em que podemos ser melhores (alvo de "mais polido"):**

1. **Fonte de samples integrada à biblioteca lossless.** Ninguém tem: nos outros apps o usuário importa arquivo por arquivo. Aqui ele busca no Vitrola, ouve, marca o trecho e corta.
2. **Stems no homelab.** O MPC roda no hardware e o Koala no celular. Nós podemos rodar o Demucs no servidor, com qualidade maior, cache por faixa e nenhum custo de bateria.
3. **Um único formato entre Pad, DAW e DJ.** No mercado, levar um beat da MPC para a DAW é exportar WAV e MIDI e montar tudo à mão.
4. **UI com o visual de vidro e cor da capa do Vitrola**, em vez do visual "hardware de plástico" dos apps de referência.
5. **Controladores MIDI sem fricção.** Perfis prontos para MPC, Maschine, Launchpad, APC, MPD e teclados, com LED de volta e MIDI learn em qualquer controle.

### 1.2 Matriz de recursos com prioridade

**P0** = sem isso não vale lançar. **P1** = versão "completa". **P2** = diferencial ou futuro.

| Área | Recurso | Prio | Observação |
|---|---|---|---|
| **Fonte** | Navegar e buscar a biblioteca do Vitrola (OpenSubsonic `search3`, `getAlbum`), pré-escuta | P0 | Reusa o cliente `opensubsonic.ts` (ver 3.2). |
| | Baixar o original (`download.view`, FLAC) e decodificar para um cache PCM local | P0 | Nunca samplear o stream transcodificado. |
| | Importar arquivo local (Arquivos/SAF), gravar do microfone ou da entrada de áudio | P0 / P1 | Microfone é P0 (é o que se espera de um sampler); entrada USB multicanal é P1. |
| | Sons do acervo central (kits, one-shots, loops, multisamples) | P1 | Depende de `sound-library.md`. |
| | Gravar a saída de outro app (iOS: AUv3/IAA não existe mais para isso) | P2 | No Android, `AudioPlaybackCapture` com restrições. Pouco valor, dado que temos a biblioteca. |
| **Chop** | Chop **manual** (marcadores arrastáveis, zoom, snap a zero-crossing) | P0 | |
| | Chop por **transientes** (sensibilidade ajustável, preview de cada fatia) | P0 | Detecção de onset com fluxo espectral no aparelho. |
| | Chop por **grid** (N fatias iguais, ou por compasso/batida com o BPM detectado) | P0 | Precisa de detecção de BPM e downbeat (ver "time-stretch"). |
| | Chop por **regiões** (selecionar um trecho de uma faixa de 6 min e só então cortar) | P0 | É o caso de uso central com a biblioteca. |
| | Fatias para pads (sequencial 1–16 por banco) ou para keygroup chromático | P0 | |
| | Slice Motion/variações aleatórias, reverse por fatia | P1 / P2 | |
| **Stems** | Separar vocal / bateria / baixo / outros a partir de uma faixa da biblioteca | P1 | Job no homelab com cache (ver 3.4). Pedir stems de uma faixa já processada é instantâneo. |
| | Stems no aparelho (offline, sem servidor) | P2 | Modelo leve; a qualidade cai. |
| **Programas** | **Drum program**: 16 pads × **8 bancos (A–H)** = 128 pads. Por pad: até 4 camadas (velocity/round-robin), ADSR, filtro, pitch, pan, choke group, mute/solo, modo one-shot/note-on/loop | P0 | O hardware tem 4 bancos visíveis (A–D) e 8 no total. 4 camadas por pad é o padrão MPC. |
| | **Keygroup program** (sample multi-zona tocado cromaticamente, ADSR, filtro, LFO, glide) | P1 | Mesmo motor do instrumento "Sampler" da DAW. |
| | Clip/loop program (loops com warp, disparo quantizado) | P1 | Aproxima do Circuit/Blackbox e da DAW. |
| | Osciladores como fonte (estilo MPC 3.9) | P2 | Sobreposição com instrumentos da DAW: reusar. |
| **Pads** | 16 pads multitoque com **velocidade** | P0 | Na tela: posição vertical no pad, raio do toque ou fixa (ver 2.4). |
| | **Full Level** (127), **Half Level**, **16 Levels** (velocidade, afinação, filtro, decay, ataque, pan) | P0 / P1 | Full Level P0; 16 Levels P1. |
| | **Aftertouch** (canal e polifônico) de controladores MIDI e pressão do Apple Pencil | P1 | Na tela de vidro não existe pressão no iPhone (sem 3D Touch). |
| | **Note Repeat** com divisão (1/4…1/32T), **swing** 50–75 %, latch, velocidade seguindo pressão/aftertouch | P0 | |
| | Roll/ratchet por passo e arpejador em keygroup | P1 | |
| | Pad Mute / Track Mute, Pad Copy, Erase com pad segurado | P0 / P1 | |
| **Sequenciador** | Gravação em **tempo real** (Rec / Overdub), loop de N compassos, **undo** ilimitado | P0 | |
| | **Quantização** (Time Correct) na entrada e depois, com força, swing e janela | P0 | |
| | **Step sequencer** (grid de 16 passos por pad, com páginas, velocidade, probabilidade e microtiming) | P0 | Probabilidade e microtiming são P1. |
| | Piano roll / grid de eventos com edição de velocidade | P1 | |
| | Várias sequências por projeto (padrões) e troca quantizada | P0 | |
| | **Song mode** (lista de sequências com repetições) | P1 | |
| | Cenas/matrix ao vivo (estilo Clip launcher), Arrange (linha do tempo) | P2 | Arrange fica para a DAW; ver seção 4. |
| | Automação de parâmetros por sequência (Q-Link gravado) | P1 | |
| **Q-Links** | 4 (celular) a 16 (iPad/desktop) controles atribuíveis por página: projeto, programa, pad, FX | P1 | |
| **FX** | Por pad: filtro, distorção/bitcrusher. Por programa/bus: 2–4 inserts. Master: compressor + limiter | P0 (filtro, master) / P1 (catálogo) | Catálogo P1: reverb, delay sincronizado, chorus, EQ, compressor com sidechain, lo-fi/vinil, stutter/beat repeat. |
| | Grid FX de performance (Circuit) | P2 | |
| **Tempo/pitch** | Detecção de BPM e tom da fonte | P0 (BPM) / P1 (tom) | O Vitrola já tem metadados; validar contra a detecção. |
| | **Time-stretch** e pitch independentes, offline (render) e em tempo real nos loops | P1 | Biblioteca MIT ou compatível com a AGPL (ver 2.5). |
| | Repitch clássico (velocidade = afinação, tipo SP-1200) | P0 | Barato e é o som "MPC". |
| **Resample** | Gravar a saída (master, programa ou pad) para um novo sample, com FX | P1 | |
| | Bounce/flatten de pad ou programa | P1 | |
| **Metrônomo** | Clique com volume, som, count-in, só no Rec ou sempre | P0 | |
| | Tap Tempo | P0 | |
| **Exportação** | Mixdown WAV (16/24 bit, 44,1/48 kHz) e compartilhar | P0 | |
| | Stems por pad/programa (WAV) e MIDI (SMF) por sequência | P1 | |
| | Projeto completo (pacote autocontido) e envio à DAW | P1 | Ver 3.5. |
| | Exportar DAWproject (Bitwig/Studio One e afins) | P2 | Formato aberto. |
| | Importar programas `.xpm` da MPC | P2 | O dono tem MPC: reaproveita kits. |
| **MIDI** | **MIDI in** de controladores (USB, BLE) com perfis e MIDI learn | P1 | P1 e não P0 só porque o P0 já é grande; é o primeiro item do P1. |
| | MIDI out (o Pad controla synths externos), clock in/out, start/stop, Song Position | P1 | |
| | LED/cor de volta para controladores com grid (Launchpad, APC, MPC/Maschine em modo MIDI) | P1 | |
| | **Ableton Link** | P2 | Licença GPLv2+ (compatível com AGPLv3). Só sincroniza na mesma LAN: o multicast não atravessa a tailnet. |
| | MIDI 2.0 / UMP | P2 | iOS e Android 13+ suportam. |
| **Plugins** | Hospedar AUv3 (iOS/macOS), rodar o próprio Pad como AUv3 dentro de outra DAW | P2 | O Koala acabou de ganhar isso, mas o custo é alto. |
| **Colaboração** | Projeto sincronizado entre aparelhos (celular → iPad → Mac) | P1 | Ver 3.3. |

---

## 2. Motor de áudio: necessidades do Pad

O motor é compartilhado e o contrato é da thread da DAW (`audio-engine.md`). Esta seção só registra **requisitos do Pad**, que devem entrar lá como critérios.

### 2.1 Orçamento de latência

"Tocar o pad em menos de 10 ms" precisa de definição honesta, porque o toque na tela tem latência própria que o app não controla:

| Trecho | iPhone/iPad recente | Android topo (S24) | Controlador MIDI USB |
|---|---|---|---|
| Toque físico → evento no app | 8–17 ms (amostragem de toque 120–240 Hz e processamento) | 10–20 ms | 1–3 ms (USB MIDI) |
| Evento → buffer de áudio (motor) | ≤ 1 buffer: 64–128 quadros a 48 kHz = 1,3–2,7 ms | idem com AAudio MMAP | idem |
| Buffer → som no alto-falante/fone com fio | ~5–8 ms | ~8–12 ms em "low latency" | idem |
| **Fones Bluetooth** | **150–250 ms**: inutilizável para tocar | idem | idem |

**Metas propostas (critério de aceite):**

- **Evento → saída de áudio ≤ 10 ms (p95)**, medida por loopback (saída → entrada) com um evento MIDI e um toque simulado. É a parte que depende só de nós.
- **Toque na tela → som ≤ 20 ms (p95)** no iPhone/iPad (120 Hz) e ≤ 25 ms no S24, medida com câmera de alta velocidade ou microfone de contato. Esse é o número que o usuário sente; os apps de referência ficam nessa faixa.
- **Controlador MIDI USB → som ≤ 12 ms (p95).**
- Aviso visível e persistente quando a rota for Bluetooth ("Fone Bluetooth: atraso de ~200 ms. Use fone com fio ou USB para tocar"), com compensação automática de latência na gravação (o que se toca é registrado no lugar certo, mesmo com atraso de monitoração).

**Requisitos derivados para o motor:**

- Thread de áudio em tempo real, sem alocação, lock, I/O ou chamada ao runtime JS no callback. Eventos chegam por fila lock-free (SPSC) com carimbo de tempo do sistema; o motor agenda o evento no quadro exato do buffer (sample-accurate), em vez de "no próximo buffer". Isso elimina o jitter, que pesa mais que a latência média para quem toca ritmo.
- **O toque não passa pelo JS.** A superfície dos pads é nativa e escreve direto na fila do motor (ver 2.4). O JS só recebe eventos para a UI e para gravar a sequência, de forma assíncrona.
- Sessão de áudio própria, diferente da do Vitrola: iOS `AVAudioSession` categoria `playAndRecord` (ou `playback` quando não há gravação), modo `measurement` ou default, `preferredIOBufferDuration` de 64–128 quadros. Android: Oboe/AAudio com `PerformanceMode::LowLatency`, `SharingMode::Exclusive` e MMAP quando houver. Este é **um dos motivos para não ser um modo do Vitrola** (ver 4).
- Exposição da latência real (ida e volta) medida pelo motor, para compensar gravação e para a tela de diagnóstico.

### 2.2 Polifonia e voice stealing

- **Polifonia alvo:** 64 vozes estéreo simultâneas no celular, 128 no iPad/desktop, com o FX do programa ativo e CPU de áudio < 50 % no S24 e num iPhone de 3 anos atrás.
- **Por pad:** modo **mono/poly** e **choke groups** (hi-hat aberto cortado pelo fechado), com fade de 2–5 ms no corte, nunca clique.
- **Voice stealing**, quando o limite estoura: primeiro as vozes em release, depois a de menor amplitude, depois a mais antiga; nunca a do pad que acabou de ser tocado. Cada roubo tem um fade de ~3 ms.
- **Retrigger do mesmo pad**: no modo one-shot, a nova voz começa e a anterior entra em fade curto (comportamento MPC). Note Repeat em 1/32 a 180 BPM gera ~24 disparos/s por pad e não pode acumular vozes.
- O motor conta vozes por instância (programa), e a UI mostra o medidor de vozes e CPU.

### 2.3 Streaming de samples grandes

O caso típico é uma faixa FLAC de 6 min (~60 MB comprimido, ~130 MB em PCM float estéreo a 48 kHz) da qual o usuário usa 8 fatias. Requisitos:

- **Cache de decodificação.** Ao samplear, o FLAC é baixado (`download.view`) e decodificado uma única vez para um arquivo PCM no cache do app (WAV/CAF de 32 bits float ou 24 bits inteiros), com chave `sha256` do original. O decodificador FLAC é nativo (libFLAC ou dr_flac, ambos com licença permissiva).
- **Só as fatias usadas vão para o projeto.** Ao confirmar o chop, cada fatia (com margem de 50 ms) vira um arquivo no projeto. A faixa inteira só fica no cache, que pode ser apagado.
- **Amostras curtas (< ~10 s) ficam inteiras na RAM.** Amostras longas (loops, stems, trechos inteiros) usam **streaming do disco**: os primeiros ~200–500 ms ficam em RAM (para o ataque sair na hora) e uma thread de I/O enche ring buffers adiante da posição de leitura, no padrão "direct from disk" do Kontakt. Leitura por `mmap` onde o SO permitir.
- **Orçamento de memória:** um projeto típico (8 bancos, 2–3 programas, 2 stems) tem de caber em ~300 MB no celular. O app mostra o uso e oferece "converter para 16 bits" e "descarregar não usados".
- **Resample e taxa:** o motor trabalha na taxa do aparelho (48 kHz quase sempre) e converte na carga, com um resampler de qualidade. 44,1 kHz da biblioteca → 48 kHz na carga, sem conversão em tempo real por voz (exceto o repitch).
- Formato de sample do projeto: WAV (interoperável). Stems e loops longos: FLAC no armazenamento e PCM no cache, para economizar espaço na sincronização.

### 2.4 Superfície dos pads: nativa, multitoque e háptica

**Recomendação:** pads numa **view nativa** que trata o toque e escreve direto no motor, com a casca do app em React Native (Expo) como no Vitrola.

| Opção | Toque → motor | Renderização | Avaliação |
|---|---|---|---|
| RN puro (`Pressable`/Gesture Handler → JS → motor) | Passa pela ponte/JS: +1 quadro de jitter, travadas quando o JS está ocupado | RN views | **Não serve** para os pads; serve para o resto da UI. |
| **React Native Skia + handler de toque nativo** | Toque capturado em C++/nativo (JSI) e escrito na fila do motor; animação na thread de UI do Skia | Skia (Metal no iOS, Vulkan/GL no Android) | **Bom** e multiplataforma, inclusive desktop e web. Exige escrever o handler nativo de toque; o detector padrão do Skia passa pelo JS. |
| **View nativa por plataforma** (UIView/Metal no iOS, View/Canvas no Android, exposta como Expo Module) | Direto: `touchesBegan` → fila do motor, sem JS | Core Animation/Metal, Android Canvas/RenderThread | **Menor latência** e controle total do toque (raio, força, previsão), mas duplica código por plataforma. |

Proposta: **view nativa fina por plataforma só para capturar o toque** (é pouco código: posição, raio, força, id do dedo) e **desenho com Skia** compartilhado para os pads, as formas de onda e o grid do sequenciador. Validar no spike F0 se o Skia com um handler nativo atinge a meta; se não atingir, desenhar os pads também no nativo.

**Detalhes de toque:**

- Multitoque real: 10 dedos, cada dedo com seu id, e um deslize entre pads dispara o novo pad (opcional, como "pad roll" do Koala).
- **Velocidade na tela:** três modos à escolha do usuário. (a) **posição vertical** dentro do pad (embaixo = forte; é a escolha do iMPC e do Koala e é a mais previsível); (b) **raio/área do toque** (`UITouch.majorRadius`, `MotionEvent.getSize/getTouchMajor`), menos confiável; (c) **fixa** (Full Level). Padrão: (a), com uma curva configurável.
- **Pressão:** Apple Pencil (`UITouch.force`) no iPad vira aftertouch. No iPhone não existe pressão de dedo.
- **Háptica:** iOS `UIImpactFeedbackGenerator` pré-aquecido (`prepare()`) ou Core Haptics com transiente curto; Android `VibrationEffect.Composition` com `PRIMITIVE_CLICK`/`TICK` (S24 tem motor de qualidade). A háptica dispara **depois** de enfileirar o evento de áudio e nunca o atrasa. É desligável e vem desligada quando há controlador MIDI.
- **Feedback visual** no mesmo quadro do toque (brilho do pad com a cor do banco) e meter de velocidade. Em 120 Hz, um quadro = 8,3 ms.
- **Acessibilidade:** cada pad é um elemento acessível ("Pad 5, Kick, banco A"), com ação de tocar pelo VoiceOver/TalkBack, contraste AA entre o rótulo e a cor do pad, e alvos ≥ 44 pt mesmo no celular (4×4 numa largura de 360 pt dá ~80 pt por pad).

### 2.5 Escolhas de DSP (para a thread da DAW avaliar)

- **Time-stretch/pitch:** **Signalsmith Stretch** (MIT, leve, bom para tempo real) como padrão; **Rubber Band R3** (GPLv2+, compatível com a AGPLv3) para render offline de alta qualidade. Evitar zplane/élastique (comercial).
- **Separação de stems:** **Demucs v4 (htdemucs / htdemucs_ft, MIT)** no homelab. Para o modo P2 no aparelho, um modelo menor (variante leve do htdemucs exportada para Core ML/ONNX, ou outro modelo leve com licença compatível).
- **Detecção de transientes, BPM e tom:** implementação própria (fluxo espectral + autocorrelação) ou **aubio** (GPLv3, compatível) no aparelho. Essentia é AGPLv3, compatível, mas pesada.
- **Base multiplataforma do motor:** a decisão é da DAW. Para registro: o **JUCE 8** passou a ser oferecido em **AGPLv3**, que é a licença da suite, e cobre iOS, Android, macOS, Windows, Linux, MIDI e hospedagem de plugins. A alternativa alinhada ao roteiro Rust/Go é um núcleo em **Rust** (`cpal` para I/O, `midir` para MIDI, Oboe no Android via binding) exposto por FFI/JSI. Requisito do Pad para qualquer uma: núcleo C ABI estável chamável de Swift, Kotlin e JSI.

---

## 3. Integração com a suite

### 3.1 Acesso à biblioteca do Vitrola (OpenSubsonic, pareamento v2, Lobby)

- **Fonte de dados:** o Navidrome do Vitrola (`:8470`) via OpenSubsonic. O Pad usa `search3`, `getAlbumList2`, `getAlbum`, `getArtist`, `getCoverArt`, `stream` (pré-escuta, `format=raw`) e `download` (original para samplear).
- **Pareamento:** o Pad pareia com o **servidor do Vitrola** pelo protocolo v2 (`vitrola://pair` ou via Lobby SSO). Isso evita outra conta e respeita a regra "tokens por aparelho". O Lobby é o caminho principal: "Parear com a suite" dá ao Pad, de uma vez, o Vitrola e o acervo central.
- **Crítica 1, duplicação de código:** hoje `opensubsonic.ts`, `pairing.ts` e `artwork-palette.ts` vivem dentro de `apps/discoteca/expo-client`. Copiar para o novo app cria duas cópias que vão divergir. **Antes do F1**, extrair para pacotes compartilhados: o cliente OpenSubsonic e o pareamento para `@selfstream/kit` (ou um `@selfstream/opensubsonic`), e a paleta/vidro para um pacote de UI (`@selfstream/ui-glass`). Isso mexe no repositório do Vitrola e precisa de aval do dono e da thread do Vitrola.
- **Crítica 2, permissões no Navidrome:** `download.view` exige a permissão de download na conta. Em contas de amigo ela pode estar desligada; o Pad precisa detectar isso e explicar ("Este servidor não permite baixar originais nesta conta"). Não usar o stream transcodificado como sample sem avisar.
- **Crítica 3, direitos autorais:** samplear a biblioteca é uso pessoal. A exportação e o compartilhamento de um beat com samples de faixas comerciais são responsabilidade do usuário. O app registra a origem de cada sample (artista, faixa, trecho) no projeto, e a tela de exportação mostra os "créditos de sample" do beat. Nenhum sample da biblioteca entra no acervo central compartilhado com amigos sem ação explícita.
- **Vitrola → Pad:** no menu de toque longo de uma faixa no Vitrola, "Samplear no <Pad>" abre `<slug>://sample?server=<id>&song=<songId>&start=<s>&end=<s>`. É uma mudança pequena no Vitrola, para uma fase posterior, combinada com a thread do Vitrola.

### 3.2 Onde guardar kits e projetos

| Objeto | Onde fica | Formato |
|---|---|---|
| **Projeto** (sequências, programas, mixer, FX, referências) | **Local-first** no aparelho (`Documents/Projects/<uuid>.pad/`); sincroniza com o homelab | Pasta-pacote: `project.json` (versionado por schema) + `samples/<sha256>.wav` (endereçado por conteúdo) + `renders/` |
| **Samples do projeto** | Dentro do projeto, endereçados por SHA-256; deduplicados no servidor | WAV (fatias), FLAC (stems/loops longos) |
| **Origem** | Referência, não cópia: `{"source":"vitrola","server":"<id do manifesto>","songId":"…","sha256":"…","start":…,"end":…}` | Permite "abrir a faixa original" e refazer o chop; o projeto continua tocando se a faixa sumir, porque a fatia está no projeto. |
| **Kits, programas, presets** do usuário | **Acervo central** (`sound-library.md`), na área do usuário | Formato de programa do motor compartilhado (não um formato só do Pad) |
| **Stems gerados** | Cache no servidor, chave `sha256 do original + modelo + versão` | FLAC 4 stems; o projeto guarda só os stems usados |
| **Cache de decodificação** | Cache do app, descartável | PCM |

**Crítica:** não criar um servidor só do Pad se o serviço do acervo central (DAW) puder receber projetos e blobs de usuário com o mesmo pareamento. Um servidor a mais é porta, unit systemd, backup e auditoria a mais. A proposta é que o **serviço do acervo central** tenha:

- `/v1/library/…` para os packs curados (escopo de leitura, inclusive para amigos);
- `/v1/users/<id>/projects/…` e `/v1/blobs/<sha256>` (upload/download endereçado por conteúdo, resumível) para os projetos dos apps criativos;
- `/v1/jobs/stems` (fila de separação, ver 3.4).

Se a thread da DAW preferir manter o acervo só para leitura, o Pad precisa de um hub próprio (`<SUITE_DATA_ROOT>/<slug>/`, faixa de portas no bloco `8560+`). **Nenhuma porta é reservada nesta fase**: a reserva entra em `docs/ports-and-routes.md` quando a decisão sair, coordenada com DAW e DJ para não colidirem no mesmo bloco.

O Baú Drive foi considerado para guardar projetos (já deduplica por SHA-256), mas um projeto não é um "arquivo de usuário" comum: ele tem dependências e versões. Usar o Baú misturaria os papéis. O Baú pode receber **exportações** (WAV/stems) por ação explícita, "Salvar no Baú".

**Sincronização:** last-writer-wins por projeto, com histórico de versões no servidor (snapshots do `project.json`). Edição simultânea em dois aparelhos não é suportada no P1: o segundo aparelho abre em modo leitura e oferece "duplicar".

### 3.3 Separação de stems (homelab)

- `POST /v1/jobs/stems {source: {vitrola songId, sha256}, model: "htdemucs_ft"}` → `202 {jobId}`; progresso por SSE; resultado: 4 FLAC no cache do servidor.
- O worker do homelab precisa ler o original. Duas opções: (a) o worker baixa via OpenSubsonic com uma conta de serviço; (b) lê o arquivo direto do `MUSIC_ROOT` do Vitrola (mais rápido, mas acopla os dois apps ao mesmo disco). **Recomendação: (a)**, que funciona até com o Vitrola em outro nó.
- Custo: htdemucs em CPU leva ~1× a duração da faixa; com GPU, segundos. O cache por SHA-256 faz a segunda pessoa que pede a mesma faixa receber na hora.
- O worker é do acervo central (DAW), compartilhado com o DJ (acapellas e instrumentais ao vivo) e com a DAW. É mais um motivo para não ficar dentro do Pad.

### 3.4 Do Pad para a DAW e de volta

O ponto crítico é **não inventar um formato de projeto do Pad que a DAW precise reimplementar**. Proposta para o contrato da DAW:

1. **Programas são instrumentos do motor.** Um Drum program do Pad é a mesma estrutura que o instrumento "Drum Sampler" da DAW; um Keygroup é o "Sampler". A DAW abre o programa sem conversão.
2. **Sequência = clip MIDI.** Cada sequência do Pad é um conjunto de clips MIDI (um por programa) com automação. "Enviar para a DAW" cria uma faixa de instrumento por programa, com os clips na linha do tempo, na ordem do song mode.
3. **Exportação universal** para DAWs de fora: WAV por pad/programa, SMF e (P2) DAWproject.
4. **DAW → Pad:** "Enviar ao Pad" numa região de áudio ou num clip abre o editor de chop do Pad com aquele trecho, e o resultado volta como programa. "Abrir no Pad" num instrumento Drum Sampler da DAW abre a superfície de pads para tocar e gravar.
5. **DJ:** os kits do Pad podem ser carregados no sampler do DJ, já que é o mesmo formato de programa.

O que isso exige do `audio-engine.md`: um schema de projeto/instrumento único, versionado, com o Pad como um dos editores. O que o Pad **não** deve ter: Arrange com áudio multipista, mixagem avançada, plugins de masterização. Esses ficam na DAW.

### 3.5 Descoberta e família visual

- Se houver serviço do Pad, ele expõe `/.well-known/suite-service.json` com `app: "<slug>"` e capacidades como `["projects","stems"]`. Se o Pad for só cliente do acervo central, quem declara as capacidades é o acervo.
- **Visual:** a mesma família do Vitrola. O brilho ambiente (`AmbientGlow`) usa a capa da faixa de origem do sample selecionado, ou a capa do kit; a barra de controles e as folhas usam o vidro (`GlassSurface`, `expo-glass-effect` no iOS 26+, blur no resto). **Os pads não são de vidro:** são superfícies opacas, com a cor do banco (como os LEDs RGB da MPC) e brilho no toque. Blur em 16 pads animados custa GPU e reduz o contraste para tocar no escuro. A cor de cada pad pode ser escolhida pelo usuário ou derivada da capa de origem do sample (com a mesma `deriveArtworkPalette` e garantia de contraste).
- Modo escuro por padrão (é usado em palco e estúdio), e modo claro disponível.

### 3.6 Controladores MIDI

- **Transporte:** iOS/iPadOS/macOS CoreMIDI (USB class-compliant, rede e BLE via `CABTMIDICentralViewController`); Android `android.media.midi` (`MidiManager`, USB host e BLE); desktop com o MIDI nativo do motor (CoreMIDI/ALSA/WinMM ou `midir`). Web MIDI só se a UI de desktop for web.
- **Camadas:** (1) **Genérico**: nota → pad (mapa padrão de pads da MPC: notas 36–51, banco A), CC → Q-Link, transporte por MMC/CC; (2) **Perfis** com LEDs e cores: Launchpad (Mini/X/Pro), APC mini/40, Akai MPD/MPK, Launchkey, **MPC One/Live/Studio em modo controlador MIDI** e **Maschine em modo MIDI** (via Controller Editor/NI MIDI mode; o protocolo HID das telas da Maschine fica fora do escopo); (3) **MIDI learn** em qualquer controle da tela (toque longo → "Aprender MIDI").
- **Aftertouch:** canal e polifônico; os pads da MPC e da Maschine mandam ambos. Destino configurável (volume, filtro, Note Repeat).
- **Clock:** mestre ou escravo, com suavização do clock de entrada (filtro de jitter) e compensação de latência configurável.
- **Teclados:** um teclado de 25 a 88 teclas toca o Keygroup cromaticamente, ou os pads em grupos de 16 notas.
- **Teclado de computador** no desktop/iPad com teclado: mapa QWERTY de 4×4 (`1234/QWER/ASDF/ZXCV`), como no MPC Software.

---

## 4. Recomendação: modo do Vitrola, app separado ou junto da DAW

### Opções

| Critério | **Modo dentro do Vitrola** | **App separado (Pad)** | **Modo dentro da DAW** |
|---|---|---|---|
| Sessão de áudio | Conflita: o Vitrola é `playback` em segundo plano com `doNotMix`; o Pad precisa de baixa latência, `playAndRecord` e buffers curtos. Alternar a sessão no mesmo app derruba o player. | Própria e otimizada | Própria, mas também otimizada para a linha do tempo da DAW |
| Motor | O Vitrola usa `expo-audio` (player). Teria de embutir o motor nativo inteiro só para o modo Pad: binário maior para quem só ouve música. | Embute o motor compartilhado | Mesmo motor, mesmo binário |
| Público e loja | Confunde o player ("app de música" com sampler) e a revisão nas lojas | Claro: "sampler/groovebox" | Dilui: a DAW é um produto de desktop e iPad, o Pad é de celular primeiro |
| Ciclo de release | Atrelado ao Vitrola | Independente | Atrelado à DAW, que vai demorar mais |
| Acesso à biblioteca | Direto | Via pareamento (o Lobby resolve em 1 toque) e deep link do Vitrola | Via pareamento |
| Integração com a DAW | Fraca | Por formato compartilhado (3.4) | Máxima |
| UI no celular | O Vitrola já tem 3 abas e player; o Pad precisa da tela toda | Tela inteira para pads | A UI da DAW não cabe no celular |

### Recomendação

**App separado da suite, com o motor, o formato de projeto e o acervo compartilhados com a DAW e o DJ.** Motivos, em ordem:

1. A **sessão de áudio** e o motor de baixa latência são incompatíveis com o player do Vitrola dentro do mesmo processo sem degradar o player.
2. O Pad é **celular e iPad primeiro**; a DAW é iPad e desktop primeiro. Juntar força uma UI que não serve bem a nenhum dos dois.
3. O que dá a sensação de "um só sistema" (biblioteca, kits, projetos, formato de instrumento) vem dos **contratos compartilhados**, não de estar no mesmo binário. Com esses contratos, "Abrir no Pad" e "Enviar para a DAW" funcionam entre apps.
4. A porta de entrada a partir do Vitrola continua existindo: "Samplear no <Pad>" no menu da faixa.

**Ponto a reavaliar:** se a thread da DAW decidir por uma DAW também no celular, com o mesmo código de UI (React Native), vale a pena considerar **um app "estúdio" com dois modos (Pad e DAW)**. Isso fica como pergunta para o dono (seção 7).

### Nome, slug e bundle sugeridos

Seguindo a linha de nomes brasileiros e de "objeto de música" da suite (Vitrola, Matinê, Almanaque):

| Nome | Slug | Bundle / scheme | Comentário |
|---|---|---|---|
| **Batuque** *(recomendado)* | `batuque` | `org.selfstream.batuque` / `batuque://` | Remete a ritmo, percussão e roda; curto e fácil de dizer; combina com "Vitrola". |
| Retalho | `retalho` | `org.selfstream.retalho` | Remete ao chop ("retalhar uma faixa"). |
| Ginga | `ginga` | `org.selfstream.ginga` | Remete a swing/groove; mais abstrato. |

Pasta sugerida: `apps/batuque` (repositório próprio, AGPL-3.0-or-later, `DEMO_MODE=1` com um kit de demonstração livre de direitos). Confirmar se o nome está livre nas lojas antes de fechar.

---

## 5. Layout por formato

Convenções: **[ ]** = pad; ▒ = superfície de vidro; o fundo tem o brilho ambiente da capa.

### 5.1 Celular, retrato (alvo principal no P0)

```text
┌──────────────────────────────┐
│▒ ◀ Beat 3   92.0 BPM  ● ▶ ■ ▒│  transporte: Rec · Play · Stop · BPM (Tap: toque longo)
│▒ Seq 1 ▾   Bar 2.3.120   ⏱︎  ▒│  sequência, posição, metrônomo
├──────────────────────────────┤
│  ▁▃▇▅▂▁▃▆▇▃  Kick – "Faixa X" │  "tela": forma de onda do pad selecionado
│  ░░█░░░█░░░█░░█░░  ← grid     │  ou grid do step seq (alterna com um deslize)
├──────────────────────────────┤
│ [Full] [16L] [NoteRpt 1/16 ▾] │  modos de pad (chips)
│ ┌────┬────┬────┬────┐         │
│ │ 13 │ 14 │ 15 │ 16 │         │
│ ├────┼────┼────┼────┤         │  4×4, ~80 pt por pad em 360 pt
│ │  9 │ 10 │ 11 │ 12 │         │
│ ├────┼────┼────┼────┤         │
│ │  5 │  6 │  7 │  8 │         │
│ ├────┼────┼────┼────┤         │
│ │  1 │  2 │  3 │  4 │         │
│ └────┴────┴────┴────┘         │
│▒  A  B  C  D  │ ◐Q1 ◐Q2 ◐Q3 ◐Q4▒│  bancos + 4 Q-Links (deslize na barra troca a página)
│▒ Pads · Chop · Seq · Mix · Lib ▒│  modos principais
└──────────────────────────────┘
```

- **Chop** (tela própria): forma de onda grande da região, botões Transiente / Grid / Manual, sensibilidade, e embaixo um 4×4 com as fatias para pré-escutar.
- **Lib**: busca na biblioteca do Vitrola, nos kits do acervo e nos arquivos, com pré-escuta e seleção de região.

### 5.2 Celular, paisagem (estilo MPC One)

```text
┌───────────────────────────────────────────────┐
│ ┌────┬────┬────┬────┐ │▒ transporte · BPM    ▒│
│ │ 13 │ 14 │ 15 │ 16 │ │ forma de onda / grid  │
│ ├────┼────┼────┼────┤ │                       │
│ │  9 │ 10 │ 11 │ 12 │ │ ◐Q1 ◐Q2 ◐Q3 ◐Q4       │
│ ├────┼────┼────┼────┤ │ [Full][16L][NoteRpt]  │
│ │  5 │  6 │  7 │  8 │ │  A  B  C  D           │
│ ├────┼────┼────┼────┤ │▒Pads Chop Seq Mix Lib▒│
│ │  1 │  2 │  3 │  4 │ │                       │
│ └────┴────┴────┴────┘ │                       │
└───────────────────────────────────────────────┘
```

Lado dos pads configurável (canhoto/destro).

### 5.3 iPad (paisagem; estilo MPC One+/Live)

```text
┌───────────────────────────────────────────────────────────────────────┐
│▒ Projeto ▾ │ Seq 1 ▾ │ ● ▶ ■ │ 92.0 BPM · Tap │ 4/4 │ ⏱︎ │ CPU 23% · 18 voz ▒│
├─────────────────────────────────────────────┬─────────────────────────┤
│  TELA PRINCIPAL (conforme o modo)            │ ◐Q1 ◐Q2 ◐Q3 ◐Q4         │
│  · Grid/piano roll da sequência              │ ◐Q5 ◐Q6 ◐Q7 ◐Q8         │
│  · Chop: forma de onda + marcadores          │ (16 Q-Links em 4 páginas)│
│  · Programa: camadas, ADSR, filtro, FX       ├─────────────────────────┤
│  · Mixer: faixas de pad/programa             │ ┌───┬───┬───┬───┐       │
│                                              │ │13 │14 │15 │16 │       │
│                                              │ ├───┼───┼───┼───┤       │
├─────────────────────────────────────────────┤ │ 9 │10 │11 │12 │       │
│ Biblioteca (gaveta): Vitrola · Acervo ·     │ ├───┼───┼───┼───┤       │
│ Arquivos · Stems   [busca……………]          │ │ 5 │ 6 │ 7 │ 8 │       │
│ capa · faixa · BPM · tom · ▶ pré-escuta      │ ├───┼───┼───┼───┤       │
│                                              │ │ 1 │ 2 │ 3 │ 4 │       │
│                                              │ └───┴───┴───┴───┘       │
│                                              │ A B C D │ E F G H        │
│▒ Main · Chop · Program · Step · Song · Mix ▒│ Full 16L NoteRpt Erase  │
└─────────────────────────────────────────────┴─────────────────────────┘
```

Em retrato: tela em cima, pads embaixo (como a MPC One em pé). Arrastar um item da biblioteca para um pad atribui o sample; arrastar para a tela de chop abre o editor. Apple Pencil: pressão como aftertouch e edição fina de marcadores.

### 5.4 Desktop (futuro: Mac/Linux/Windows)

```text
┌──────────────┬────────────────────────────────────────────┬──────────────┐
│ Biblioteca   │ Arrange de sequências (song) / Grid / Chop │ Pads 4×4     │
│ Vitrola      │                                            │ (clicáveis,  │
│ Acervo       │                                            │  QWERTY 1234 │
│ Projetos     │                                            │  QWER ASDF   │
│ Stems        │                                            │  ZXCV)       │
│              ├────────────────────────────────────────────┤ Q-Links 16   │
│              │ Programa / Mixer / FX                      │ MIDI: perfis │
└──────────────┴────────────────────────────────────────────┴──────────────┘
```

No desktop, o normal é usar um controlador (MPC/Maschine/Launchpad) e o mouse para editar. A UI de desktop não é foco agora; a decisão de tecnologia (RN macOS/Windows, Tauri com UI web, ou UI do próprio JUCE) depende da decisão de motor da DAW.

---

## 6. Plano em fases e critérios de aceite

Fases do Pad, alinhadas com o motor da DAW. O F0 depende do motor existir ao menos como spike.

### F0: spike de latência e toque (2–3 semanas)

Protótipo descartável (Expo dev client + motor nativo mínimo + view nativa de pads).

- [ ] 16 pads com samples curtos tocam em iPhone recente, iPad e S24.
- [ ] **Evento → saída ≤ 10 ms p95** e **toque → som ≤ 20 ms (iOS) / ≤ 25 ms (S24) p95**, medidos e registrados num relatório com o método.
- [ ] 64 vozes simultâneas sem dropout por 10 min (contador de xruns = 0), CPU de áudio < 50 %.
- [ ] Note Repeat 1/32 a 180 BPM sem acúmulo de vozes nem jitter audível (desvio ≤ 1 ms no render offline).
- [ ] Decisão registrada: Skia + toque nativo ou pads 100 % nativos.

### F1: MVP "samplear uma faixa e fazer um beat" (P0)

- [ ] Pareamento via Lobby ou com o servidor do Vitrola (v2, QR + código de 6 dígitos; **Avançado** recolhido).
- [ ] Buscar uma faixa, pré-escutar, escolher uma região, baixar o original e cortar por transiente, grid e manual; fatias atribuídas aos pads em ≤ 3 toques após escolher a região.
- [ ] Drum program com 8 bancos, choke, mono/poly, ADSR, filtro, pitch e pan por pad.
- [ ] Gravação em tempo real com quantização, overdub, undo/redo, metrônomo com count-in, Tap Tempo, Full Level, Note Repeat com swing e latch.
- [ ] Step sequencer de 16 passos com páginas e velocidade; várias sequências com troca quantizada.
- [ ] Filtro por pad e compressor/limiter no master.
- [ ] Projeto salvo localmente (pasta-pacote, schema versionado, samples por SHA-256); reabrir reproduz o beat de forma idêntica (render offline bit a bit igual).
- [ ] Exportar mixdown WAV e compartilhar, com os créditos de sample.
- [ ] Visual da família Vitrola (brilho da capa, vidro nos controles, pads opacos), modo escuro e claro, VoiceOver/TalkBack nos pads.
- [ ] `DEMO_MODE=1` com um kit livre; CI (typecheck, testes do motor e do schema), política de privacidade, bundle `org.selfstream.<slug>`.

### F2: "completo" (P1, parte 1)

- [ ] MIDI in por USB e BLE com perfis (MPC em modo controlador, Maschine em modo MIDI, Launchpad, APC, MPD, teclado genérico), LED de volta e MIDI learn.
- [ ] Velocidade e aftertouch de controladores; Apple Pencil como aftertouch.
- [ ] MIDI out, clock in/out, start/stop.
- [ ] 16 Levels, Keygroup program, Q-Links com automação gravada.
- [ ] Catálogo de FX (reverb, delay sincronizado, EQ, compressor com sidechain, lo-fi, stutter) por pad, programa e master.
- [ ] Time-stretch e pitch independentes; detecção de BPM e tom; loops com warp.
- [ ] Song mode.

### F3: suite (P1, parte 2)

- [ ] Stems de qualquer faixa via job no homelab, com progresso; a segunda solicitação da mesma faixa é instantânea (cache).
- [ ] Resample da saída e bounce de pad/programa.
- [ ] Sincronização de projetos com o homelab, com histórico de versões; abrir no iPad um projeto iniciado no celular.
- [ ] Kits e presets do acervo central; salvar o kit do usuário no acervo.
- [ ] Exportar stems WAV e MIDI; "Enviar para a DAW" e "Enviar ao Pad" funcionando nos dois sentidos com o formato compartilhado.
- [ ] Atalho "Samplear no <Pad>" no Vitrola (mudança combinada com a thread do Vitrola).

### F4: diferenciais e desktop (P2)

- [ ] Desktop (Mac primeiro) com QWERTY e controladores.
- [ ] Ableton Link, MIDI 2.0, stems no aparelho, importação `.xpm`, DAWproject, AUv3 (hospedar e ser hospedado), Grid FX, cenas.

---

## 7. Perguntas e decisões para o dono

1. **Produto:** app separado (recomendado), modo do Vitrola, ou um app "estúdio" com Pad e DAW juntos?
2. **Nome:** Batuque, Retalho, Ginga ou outro? Precisa ser em português como Vitrola e Matinê?
3. **Aparelhos de referência:** quais modelos exatos devem cumprir as metas de latência (S24, qual iPhone, qual iPad)? Você usa fone com fio ou interface USB para tocar, ou é preciso caprichar no Bluetooth?
4. **Controladores que você tem:** quais modelos (MPC One+? MPC Studio preta? Maschine? Launchpad? teclados)? Eles entram primeiro nos perfis do F2 e no teste.
5. **Fluxo preferido:** MPC clássica (programa + sequência + song) ou mais Koala (rápido, poucas telas)? A especificação assume MPC por baixo com a velocidade do Koala por cima.
6. **Velocidade na tela:** posição vertical no pad (iMPC/Koala), área do toque, ou fixa?
7. **Stems:** o homelab tem GPU disponível para o Demucs? É aceitável que stems dependam do homelab (sem homelab, sem stems até o P2)?
8. **Armazenamento:** concorda que projetos e kits fiquem no serviço do acervo central (da DAW), em vez de um servidor só do Pad, e que exportações possam ir ao Baú Drive?
9. **Amigos:** amigos com conta no Vitrola podem samplear a sua biblioteca e usar o Pad com o seu acervo? Ou o Pad é só do dono no início?
10. **Desktop:** quando chegar a vez do desktop, prefere um app nativo (Mac) ou um app multiplataforma com a mesma UI (incluindo Linux/Windows)?
11. **Código compartilhado:** autoriza extrair `opensubsonic.ts`, o pareamento e a paleta/vidro do Vitrola para pacotes compartilhados antes do F1?
12. **Motor:** tem preferência entre JUCE 8 (AGPLv3, maduro, C++) e um núcleo em Rust (alinhado ao roteiro Rust/Go, mais trabalho)? A decisão final é da thread da DAW.
13. **Referências:** quais apps, telas ou gestos da MPC/Koala/Maschine você mais quer copiar ou evitar? (Você comentou que vai mandar mais referências.)

---

## 8. Necessidades do Pad para `audio-engine.md` e `sound-library.md` (para a thread da DAW)

Resumo para incorporar nos contratos da DAW, sem sobrescrever o que já estiver lá:

**Motor (`audio-engine.md`):**

- Fila de eventos lock-free com carimbo de tempo e agendamento sample-accurate; API C ABI chamável de Swift, Kotlin e JSI sem passar pelo JS.
- Metas: evento → saída ≤ 10 ms p95; 64 vozes no celular e 128 no iPad/desktop; zero xruns em 10 min com CPU < 50 %.
- Instrumentos de primeira classe: **Drum Sampler** (pads, camadas, choke, mono/poly) e **Sampler/Keygroup**; mesmos objetos usados pela DAW e pelo DJ.
- Voice stealing com fades; streaming do disco com pré-carga do ataque; cache de decodificação FLAC → PCM por SHA-256.
- Note Repeat/arp e quantização no núcleo (precisam ser sample-accurate e ficam fora da UI).
- Time-stretch (Signalsmith; Rubber Band offline), detecção de transientes/BPM/tom, resampler de qualidade.
- Render offline determinístico (o mesmo projeto gera o mesmo WAV, bit a bit) para testes e exportação.
- MIDI in/out, clock mestre/escravo, compensação de latência de entrada e saída, medição de latência de ida e volta.
- Sessão de áudio por app (o Pad não herda a configuração do player do Vitrola).

**Acervo (`sound-library.md`):**

- Tipos: kit (drum program), programa keygroup, sample, loop (com BPM/tom), multisample, preset de FX e **projeto de usuário**.
- Blobs endereçados por SHA-256, upload resumível e dedupe entre usuários.
- Área por usuário (projetos, kits próprios) separada dos packs curados; escopos de leitura para amigos.
- Fila de jobs `stems` (Demucs) com cache por `sha256 + modelo + versão` e progresso por SSE; o worker lê a biblioteca via OpenSubsonic com conta de serviço.
- Registro de procedência (origem Vitrola: servidor, songId, trecho) preservado em kits e samples.

---

## Fontes

- MPC 3.x: [Akai MPC 3](https://akaipro.com/mpc3), [MPC Software – User Guide v3.10](https://cdn.inmusicbrands.com/Software/M310PCFIN26OCT/MPC%20Software%20-%20User%20Guide%20-%20v3.10.pdf), [MPC Standalone OS – User Guide v3.10](https://cdn.inmusicbrands.com/Software/M310PCFIN26OCT/MPC%20Standalone%20OS%20-%20User%20Guide%20-%20v3.10.pdf), [MPC 3.9 (Synthtopia, jun/2026)](https://www.synthtopia.com/content/2026/06/19/akai-mpc-3-9-adds-built-in-oscillators-arrange-editing-tools-time-signature-updates/), [MPC 3 (MusicRadar)](https://musicradar.com/news/akai-pro-mpc-3-software), [MPC Stems standalone (MusicRadar)](https://www.musicradar.com/news/akai-mpc-standalone-stem-separation), [MPC Stems (MusicRadar)](https://www.musicradar.com/news/akai-pro-mpc-stems-released)
- Maschine 3: [Native Instruments – press](https://www.native-instruments.com/en/press-area/music-production/maschine-3), [NI Support – Maschine 3](https://support.native-instruments.com/support/solutions/articles/69000879554-guide-to-maschine-3-features-and-compatibility), [Review MusicRadar](https://www.musicradar.com/music-tech/software-apps/musicians-that-have-invested-in-the-platform-over-the-years-deserve-more-than-this-maschine-3-0-software-review)
- Koala: [App Store](https://apps.apple.com/us/app/koala-sampler-beat-maker/id1449584007), [Split Stems (MusicRadar)](https://www.musicradar.com/news/koala-sampler-split-stems-ios-android), [AUv3 (RouteNote)](https://create.routenote.com/blog/koala-sampler-update-offers-auv3-support-heralding-in-a-whole-new-world-of-plugin-possibilities/), [Synth Anatomy](https://synthanatomy.com/tag/koala-sampler)
- BeatMaker 3: [App Store](https://apps.apple.com/app/id1060317024)
- Circuit Rhythm: [Novation](https://www.novationmusic.com/circuit/circuit-rhythm), [Sound On Sound](https://www.soundonsound.com/reviews/novation-circuit-rhythm), [Engadget](https://www.engadget.com/circuit-rhythm-review-a-solid-and-affordable-sampler-groovebox-130026004.html)
- Blackbox: [1010music downloads](https://1010music.com/downloads), [Sonicstate, out/2026](https://sonicstate.com/news/2026/10/18/brooklyn-expo-2026-1010-music-bento-and-blackbox/), [MusicRadar – Blackbox 2](https://www.musicradar.com/music-tech/1010music-updates-its-blackbox-sampling-workstation-with-a-better-screen-onboard-battery-and-usb-audio-streaming)
- Note Repeat/16 Levels: [iMPC – 16 Levels](https://www.manualsdir.com/manuals/459690/akai-impc.html?page=6), [MPC – swing](https://www.manualslib.com/manual/724425/Akai-Mpc.html?page=92)
- React Native Audio API: [docs](https://docs.swmansion.com/react-native-audio-api/), [worklets](https://docs.swmansion.com/react-native-audio-api/docs/worklets/worklets-introduction)
