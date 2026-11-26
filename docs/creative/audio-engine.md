# Motor de Áudio Compartilhado (contrato)

> **Estado:** Fase 1, especificação (2026-11-25). Nenhum código de produto ainda.
> **Dono do contrato:** thread da DAW (`docs/creative/daw.md`), porque a DAW é o caso mais exigente.
> **Consumidores:** DAW (`daw.md`), DJ (`dj.md`), Pad/MPC (`pads.md`) e o serviço de acervo de sons (`sound-library.md`), que usa só a parte de análise.
> Threads do DJ e do Pad: acrescentem requisitos na seção 11 em vez de editar as decisões das seções 1 a 10. Mudança de decisão vira pergunta para o dono.

## 1. Decisões (resumo)

| Tema | Decisão | Por quê |
|---|---|---|
| Linguagem | **Rust** no núcleo, com C++ apenas em componentes de terceiros (Signalsmith Stretch, SDK do VST3) e Objective-C/Swift ou Kotlin/JNI só nas bordas de plataforma | Segurança de memória num processo que hospeda código de terceiros; alinha com a direção Rust/Go da suite (`packages/kit-rs`); o ecossistema necessário existe com licenças permissivas (seção 8) |
| Framework | **Sem JUCE e sem Tracktion Engine** | O JUCE é AGPLv3 ou comercial, e o Tracktion Engine é GPLv3 ou comercial e ainda exige licença do JUCE. A licença combina com a AGPL, mas copyleft de terceiros dentro de um binário da App Store é um risco jurídico conhecido (o Rubber Band, por exemplo, proíbe a Mac App Store sem licença comercial). Comprar licenças comerciais resolveria, mas cria custo recorrente e dependência. Revisitar só se o spike da Fase 0 falhar |
| Tempo real | Nada de alocação, lock, syscall bloqueante, log ou I/O na thread de áudio; comunicação apenas por filas lock-free e troca atômica de grafo | Requisito básico de qualquer DAW profissional |
| MIDI interno | **UMP (MIDI 2.0)** em todo o motor; conversão para MIDI 1.0 só na borda (dispositivo ou plugin que não fala MIDI 2.0) | MPE, expressões por nota e alta resolução sem perda; Apple, Android 13+ (USB) / 15+ (virtual), Windows MIDI Services e ALSA (kernel 6.5+) já falam UMP |
| Plugins | CLAP e VST3 no desktop, AU/AUv3 em macOS e iOS/iPadOS; LV2 no Linux depois; AAP no Android só como experimento | Seção 6 |
| Time-stretch | **Signalsmith Stretch (MIT)** padrão; Bungee (MPL-2.0) como segunda opção | Licença permissiva e qualidade boa em tempo real (keylock do DJ) |
| Bindings | C ABI estável (`cbindgen`) + módulo Expo (Swift/Kotlin) no celular/tablet; crate Rust direto no shell desktop (Tauri) | Seção 9 |
| Testes | Render offline determinístico com hash, sanitizador de tempo real, validadores de plugin e bancada de latência | Seção 10 |

## 2. Organização do código

Repositório próprio do motor (ver pergunta Q3 em `daw.md`), um workspace Cargo:

| Crate | Responsabilidade | Usado por |
|---|---|---|
| `ssa-core` | Grafo de processamento, agendador multi-thread, transporte, mapa de tempo, eventos com precisão de amostra, PDC | todos |
| `ssa-io` | Backends de dispositivo (seção 4), roteamento de canais, saída de cue | todos |
| `ssa-midi` | UMP, MIDI 1.0 ⇄ 2.0, MPE, MIDI-CI, relógio MIDI, Ableton Link | todos |
| `ssa-dsp` | DSP nativo: sampler/voices, synth, EQ, dinâmica, reverb, delay, filtros, medidores (LUFS/true peak) | todos |
| `ssa-stretch` | Wrapper de Signalsmith Stretch (e Bungee), warp com marcadores, varispeed | DAW, DJ, Pad |
| `ssa-analysis` | BPM, beatgrid, tom, onsets/transientes, loudness, picos de forma de onda | todos + **servidor do acervo** |
| `ssa-plugins` | Hosts CLAP/VST3/AU/AUv3/LV2/AAP, scanner, processo-sandbox | DAW (Pad e DJ opcional) |
| `ssa-session` | Modelo de documento, comandos, undo/redo, persistência, compilação do grafo | DAW, Pad (subconjunto) |
| `ssa-ffi` | C ABI + cabeçalhos gerados; nada de lógica | bindings |
| `ssa-testkit` | Renders de referência, geradores de sinal, bancada de latência | CI |

O `ssa-analysis` compila também para Linux servidor sem dependência de áudio, para o worker do acervo (`sound-library.md`) usar exatamente o mesmo detector de BPM e tom que os clientes.

## 3. Modelo de tempo real

### 3.1 Threads

| Thread | Prioridade | Pode alocar/bloquear? | Faz |
|---|---|---|---|
| Áudio (callback do dispositivo) | tempo real do SO | **não** | Executa o grafo compilado, lê filas de eventos, escreve medidores |
| Workers de áudio (N = núcleos de performance − 1) | tempo real; no Apple via **Audio Workgroups** (`os_workgroup`), no Android com `PerformanceHintManager` | **não** | Processam nós em paralelo por contagem de dependências |
| Disco (streaming) | alta | sim | Pré-carrega trechos de áudio em ring buffers por clip (leitura antecipada de ~2–4 s) |
| Sessão/controle | normal | sim | Aplica comandos, compila grafo, undo/redo, salva |
| Coleta | baixa | sim | Libera grafos e buffers antigos devolvidos pela thread de áudio |
| Análise/render offline | baixa | sim | Picos, BPM, bounce, freeze |

### 3.2 Regras invioláveis na thread de áudio

1. Sem `malloc`/`free`, `Vec::push` que cresça, `Box::new`, `Arc` que caia a zero (o drop vai para a fila da coleta).
2. Sem mutex, `RwLock`, `Condvar`, canal bloqueante. Só `rtrb` (SPSC), triple buffer e atômicos.
3. Sem log, `println!`, acesso a arquivo, rede, Objective-C que retenha objetos, JNI.
4. Mudança estrutural (adicionar faixa, plugin, rota) = **novo grafo compilado** fora da thread, publicado por troca atômica de ponteiro no início de um bloco; o antigo volta pela fila da coleta.
5. Mudança de parâmetro = evento com carimbo de amostra na fila do nó (automação, controlador, UI), suavizado no nó.
6. Toda a memória de vozes, buffers e linhas de delay é pré-alocada pelo compilador do grafo segundo o pior caso declarado pelo nó.

Aplicação: `assert_no_alloc` nos testes, **RealtimeSanitizer** (`rtsan`, LLVM 20+) nos componentes C/C++ e o crate `rtsan-standalone` no Rust, em CI.

### 3.3 Grafo

- **Nós:** fontes (player de clip de áudio, sequenciador MIDI, entrada de dispositivo), instrumentos (nativos ou plugins), efeitos, somadores (bus/grupo/master), sends, nós de medição, nós de saída (master, cue, saídas físicas extras).
- **Arestas:** áudio (N canais, até 7.1.4 reservado para o futuro; MVP estéreo/mono), MIDI/UMP, **sidechain** como porta de entrada auxiliar, modulação (nó de modulador → parâmetro, estilo Bitwig, P2).
- **PDC (compensação de latência):** o compilador soma a latência reportada por nó em cada caminho e insere atrasos para alinhar no somador; plugins que mudam a latência disparam recompilação.
- **Agendamento:** ordem topológica; nós independentes rodam em paralelo nos workers. Faixas sem sinal e sem cauda (detecção de silêncio) são puladas.
- **Freeze/bounce:** renderiza a faixa offline para arquivo e troca o subgrafo por um player, liberando CPU (essencial no iPad).

### 3.4 Transporte e tempo

- Posição canônica: amostras (`i64`) e batidas (`f64`, PPQ fracionário). Conversão pelo **mapa de tempo** (rampas lineares de BPM e mudanças de fórmula de compasso), avaliado fora da thread e entregue como tabela.
- Loop, punch in/out, pré-roll, contagem e metrônomo (sons nativos com acento) dentro do transporte.
- Sincronia externa: **Ableton Link** (P1), relógio MIDI mestre/escravo (P2), MTC (P3).

## 4. I/O por plataforma

| Plataforma | Backend | Observações |
|---|---|---|
| iOS/iPadOS | CoreAudio via **RemoteIO** (`coreaudio-rs`), `AVAudioSession` configurado pelo módulo nativo | Categoria `playAndRecord` com `measurement`/`default`; buffer preferido 64–256 quadros; **`multiRoute`** para o DJ ter master na interface USB e cue no fone ao mesmo tempo; interrupções (ligação, Siri) e troca de rota tratadas na thread de controle |
| macOS | CoreAudio **AUHAL** | Escolha de dispositivo de entrada/saída separados, aggregate devices, buffer 32–1024 |
| Android | **Oboe** (C++, Apache-2.0) sobre AAudio, modo exclusivo + MMAP + `PerformanceMode::LowLatency` | `cpal` no Android não expõe tudo isso; ponte por `cxx`. Detectar `android.hardware.audio.pro` e informar a latência medida ao usuário |
| Windows | WASAPI exclusivo/compartilhado (via `cpal`); **ASIO** opcional | O SDK do ASIO passou a ter opção GPLv3 em 2025, compatível com AGPL fora das lojas |
| Linux | PipeWire (nativo ou via JACK API), JACK, ALSA | `cpal` cobre ALSA/JACK; PipeWire nativo é melhoria P2 |

Os backends implementam um trait único `AudioDevice` (abrir, iniciar, parar, latências reportadas, notificações de mudança). `cpal` é usado onde basta (Windows, Linux); Apple e Android têm backend próprio, porque a DAW e o Pad precisam de controle fino de sessão e latência.

### 4.1 Latência-alvo

Medida como evento → DAC (motor) e entrada → saída (monitoração), na bancada da seção 10.

| Caso | iPad (M-series) | Mac | iPhone | Android (S24 e similares) | Windows/Linux |
|---|---|---|---|---|---|
| Buffer padrão | 128 @ 48 kHz (2,7 ms) | 128 | 256 | o menor estável (tipicamente 96–192 no MMAP) | 128–256 |
| MIDI externo → som (Pad) | **≤ 6 ms** | ≤ 6 ms | ≤ 10 ms | ≤ 15 ms (meta), ≤ 25 ms (aceitável) | ≤ 10 ms |
| Toque na tela → som (Pad) | ≤ 20 ms (o digitalizador de toque domina; o motor responde por ≤ 5 ms) | n/a | ≤ 25 ms | ≤ 35 ms | n/a |
| Monitoração de gravação (interface USB) | ≤ 10 ms ida e volta | ≤ 8 ms | ≤ 12 ms | ≤ 30 ms (avisar e oferecer monitoração direta) | ≤ 10 ms |

O pedido do Pad de "abaixo de 10 ms" é cumprível com controlador MIDI ou pads físicos. Com toque na tela de vidro, nenhum app consegue garantir isso, porque o sensor de toque já consome boa parte; `pads.md` deve tratar disso explicitamente.

## 5. Recursos de DSP compartilhados

- **Sampler/voices:** streaming de disco ou RAM, multisample por zonas (tecla × velocity × round-robin), envelopes, filtro, choke groups, modos one-shot/gate/loop, interpolação de alta qualidade, roubo de voz. É o mesmo núcleo para o sampler da DAW, os pads do Pad e o preview do acervo.
- **Fatiamento (chop):** por transientes (`ssa-analysis`), grade, ou manual. Gera mapa de fatias usado pelo Pad e pelo "Slice to MIDI" da DAW.
- **Players de deck (DJ):** varispeed ±100% com direção reversa (scratch), keylock pelo `ssa-stretch`, beatgrid, sync por fase com Link ou deck mestre, loops com quantização, hot cues.
- **Crossfader/mixer DJ:** curvas configuráveis, EQ de 3 bandas com kill, filtro, PFL (cue) por canal.
- **Cue em fone:** nó de saída separado. Três modos: (a) interface com 4+ saídas → master 1/2, cue 3/4; (b) iOS `multiRoute` → master USB e cue no fone; (c) **split mono** (master mono à esquerda, cue mono à direita), para quem só tem uma saída estéreo.
- **Efeitos nativos e instrumentos:** listados em `daw.md`. Todo nó nativo expõe parâmetros com metadados (faixa, unidade, curva), para gerar UI genérica e permitir automação e mapeamento MIDI.
- **Análise:** BPM e beatgrid, tom (perfil Krumhansl/Temperley + chroma), onsets, loudness (EBU R128), true peak, picos multi-resolução para forma de onda.

## 6. Hospedagem de plugins

### 6.1 Formatos por plataforma (realidade em 2026)

| Formato | macOS | Windows | Linux | iPadOS/iOS | Android | Licença do SDK |
|---|---|---|---|---|---|---|
| **CLAP** | ✅ | ✅ | ✅ | ✗ (não há canal de distribuição) | ✗ | MIT |
| **VST3** | ✅ | ✅ | ✅ | ✗ | ✗ | **MIT desde o SDK 3.8 (out/2025)**; antes era GPLv3 ou proprietária |
| **AU v2/v3** | ✅ (v2 e v3) | ✗ | ✗ | ✅ **só AUv3**, instalado pela App Store como extensão de app | ✗ | SDK da Apple |
| **LV2** | possível, pouco usado | possível | ✅ | ✗ | ✗ | ISC (lilv) |
| **AAP** (Audio Plugins for Android) | ✗ | ✗ | ✗ | ✗ | ⚠️ experimental, ~30 apps / 500 plugins (números do autor) | MIT |
| VST2 | ✗ | ✗ | ✗ | ✗ | ✗ | Steinberg não licencia mais |
| AAX | ✗ | ✗ | ✗ | ✗ | ✗ | Fechado (Avid) |

Android: não existe padrão de plugin adotado pelo mercado. O próprio Cubasis no Android não hospeda plugins de terceiros (só compras internas). Caminhos: (1) instrumentos e efeitos nativos, que são o realista; (2) host AAP como experimento P3; (3) controlar apps de synth por MIDI 2.0 virtual (Android 15+), sem retorno de áudio padronizado; (4) investigação P3 de **WebCLAP** (CLAP compilado para WASM), que funcionaria em todas as plataformas com custo de CPU.

### 6.2 Isolamento (desktop)

- Modos por plugin, como no Bitwig: **no processo** (mais rápido, só para plugins nativos e confiáveis), **por fabricante** (padrão), **individual** (para plugins instáveis).
- Processo hospedeiro `ssa-plugin-host` com buffers de áudio e filas de eventos em **memória compartilhada**; sincronia no mesmo ciclo por semáforo (custo de ~10–50 µs por troca de contexto) ou modo **assíncrono +1 buffer** para plugins pesados.
- Queda do plugin: o nó vira silêncio, a UI marca "plugin travou", o estado salvo fica intacto e há botão "recarregar". Nunca derruba o motor nem a sessão.
- macOS fora da Mac App Store (Developer ID + notarização): *hardened runtime* com `com.apple.security.cs.disable-library-validation` no processo hospedeiro para carregar bundles de terceiros. Plugins só Intel: hospedeiro em Rosetta (P3).
- iPadOS/iOS: o sistema já roda AUv3 fora do processo. Instâncias da mesma extensão dividem um processo, então uma queda derruba todas as instâncias daquela extensão. Tratamos a desconexão da mesma forma.

### 6.3 Scan e validação

- **Desktop:** pastas padrão por formato e pastas do usuário. O scan roda em processo separado com timeout por plugin. O cache é indexado por caminho + mtime + hash do binário. A validação instancia o plugin, ativa, processa 1 s de silêncio e de ruído, salva e restaura o estado e destrói. Quem falha vai para a lista de bloqueados, que o usuário pode reverter. Na CI usamos `clap-validator` e `pluginval` (só como ferramentas, sem link).
- **iPad/Mac AUv3:** `AVAudioUnitComponentManager` lista as extensões instaladas, sem scan; validação leve na primeira instância.
- **Metadados:** fabricante, categoria, instrumento/efeito, suporte a MIDI 2.0/MPE/note expressions, latência, número de canais e sidechain. Alimentam o navegador e a busca.

### 6.4 GUI dos plugins

- **Desktop:** janela nativa flutuante, criada pelo processo hospedeiro (CLAP `gui`, VST3 `IPlugView` em NSView/HWND/X11, AU `requestViewController`). A UI da DAW controla abrir, fechar e trazer para frente.
- **iPad:** `requestViewController` do AUv3, embutido num painel/sheet via view nativa do módulo Expo, com tamanho negociado (`supportedViewConfigurations`).
- **Sempre:** UI genérica de parâmetros (sliders/knobs nossos), porque muitos plugins de desktop são ruins no toque e porque permite mapeamento por MIDI learn.

### 6.5 Presets e estado

- Estado completo do plugin (CLAP `state`, VST3 `getState`, AU `fullState`) gravado como blob no projeto (`plugins/<uuid>.bin`) e referenciado pelo `project.json`.
- Presets de fábrica: CLAP `preset-discovery`, VST3 `.vstpreset`, AU `factoryPresets`/`userPresets`. Um navegador único de presets com busca e favoritos; presets do usuário podem ir para o acervo (`sound-library.md`) e sincronizar entre aparelhos do mesmo formato.

## 7. Sessão, comandos e projeto

- O estado do projeto vive em `ssa-session` (fora da thread de áudio). **Toda** mudança é um comando serializável (`AddTrack`, `MoveClip`, `SetParam`, `InsertPlugin`…) com inverso para undo.
- UI, scripts de controlador (Lua), assistente de IA (Ollama com tool calling) e, no futuro, colaboração usam **a mesma API de comandos**. Não existe caminho paralelo.
- O formato de projeto é definido em `daw.md` §7. O motor só garante: versão de esquema, IDs estáveis (UUID v7), mídia por SHA-256 e migração para frente.

## 8. Licenças (compatíveis com AGPL-3.0-or-later e com lojas)

| Componente | Licença | AGPL | App Store/Play | Decisão |
|---|---|---|---|---|
| cpal | Apache-2.0 | ✅ | ✅ | usar (Windows/Linux) |
| coreaudio-rs / objc2 | MIT/Apache | ✅ | ✅ | usar |
| Oboe | Apache-2.0 | ✅ | ✅ | usar (Android) |
| clack (CLAP host) / clap-sys | MIT/Apache | ✅ | ✅ | usar |
| VST3 SDK 3.8+ | MIT | ✅ | n/a (desktop) | usar |
| lilv/LV2 | ISC | ✅ | n/a | P2 Linux |
| AAP | MIT | ✅ | ✅ | experimento P3 |
| fundsp | MIT/Apache | ✅ | ✅ | base do DSP nativo |
| Signalsmith Stretch | MIT | ✅ | ✅ | **padrão** |
| Bungee | MPL-2.0 | ✅ (copyleft por arquivo) | ✅ | alternativa |
| Rubber Band | GPL-2.0+ / comercial | ✅ | ❌ sem licença comercial | não usar |
| JUCE 8 | AGPLv3 / comercial | ✅ | ⚠️ | não usar |
| Tracktion Engine | GPLv3 / comercial (+ JUCE) | ✅ | ⚠️ | não usar |
| symphonia (decode) | MPL-2.0 | ✅ | ✅ | usar |
| libFLAC | BSD | ✅ | ✅ | encode FLAC |
| libopus | BSD | ✅ | ✅ | previews/export |
| LAME (MP3) | LGPL | ✅ | ⚠️ exige link dinâmico (framework dinâmico no iOS) | P2; alternativa: encode no homelab |
| Ableton Link | GPL-2.0+ / proprietária | ✅ | ⚠️ | pedir a licença proprietária à Ableton para os builds de loja (confirmar termos) |
| ASIO SDK | GPLv3 / proprietária | ✅ | n/a | opcional no Windows |
| mlua + Lua | MIT | ✅ | ✅ | scripts de controlador |
| Skia / react-native-skia | BSD / MIT | ✅ | ✅ | canvas da UI |
| Demucs (código) | MIT | ✅ | — | separação no homelab; licença dos **pesos** contestada (seção 12) |
| Basic Pitch (áudio→MIDI) | Apache-2.0 | ✅ | ✅ | P2 |

**Código próprio da suite na App Store:** o dono detém o copyright e pode acrescentar uma permissão adicional (AGPL §7) que autorize a distribuição pelas lojas. Recomendo registrar isso no `LICENSE` dos apps criativos e manter o motor livre de copyleft de terceiros. Ver Q2 em `daw.md`.

## 9. Bindings e integração com UI

```text
┌─────────────────────────── App (Expo/RN no iPad/iPhone/Android) ────────────────┐
│ React (telas, navegador, mixer)   react-native-skia (timeline, piano roll, ondas) │
│        │ comandos (JSON/flatbuffers)        ▲ snapshots + memória compartilhada  │
│ Módulo Expo `selfstream-audio` (Swift/Kotlin) — JSI para leitura de medidores    │
└────────┼──────────────────────────────────────┼──────────────────────────────────┘
         ▼                                      │
      ssa-ffi (C ABI) ──► ssa-session ──► ssa-core (thread de áudio)
                                   ▲
Desktop: Tauri v2 (Rust) linka os crates direto; a mesma UI React roda via react-native-web
         e Skia CanvasKit; janelas de plugin são nativas, abertas pelo processo hospedeiro.
```

- **Canal de comando:** UI → sessão, assíncrono, com resposta (ok/erro + novo número de revisão).
- **Canal de estado:** sessão → UI, por diffs do documento numerados (UI reativa) e **memória compartilhada** para dados quentes (playhead, medidores, CPU do DSP), lida a 60/120 Hz pelo thread de UI sem passar pela ponte JS.
- **Formas de onda:** arquivos de picos multi-resolução gerados pelo `ssa-analysis`; a UI desenha com Skia.
- **Sem lógica de áudio em JS.** O JS nunca fica no caminho do tempo real.
- A API pública do módulo (TypeScript) é versionada junto com o motor; DJ e Pad usam o mesmo módulo com subconjuntos.

## 10. Estratégia de testes

1. **Unidade (Rust):** DSP com sinais conhecidos (resposta de filtro, ganho, fase), mapa de tempo, conversões UMP ⇄ MIDI 1.0, MPE.
2. **Render dourado:** projetos de teste renderizados offline em 44,1 e 48 kHz; hash do PCM comparado por plataforma, com tolerância declarada quando houver SIMD diferente. Inclui null test (render − referência < −120 dBFS).
3. **Tempo real:** `assert_no_alloc` em toda a execução do grafo nos testes; `rtsan` na CI de Linux e macOS; teste de estresse com troca de grafo a cada bloco.
4. **Plugins:** `clap-validator` e `pluginval` contra os hosts; plugins de teste próprios (um que trava de propósito, um que muda latência, um que aloca) para testar o isolamento.
5. **Fuzzing:** `cargo-fuzz` no carregador de projeto, nos parsers SFZ/SF2/DecentSampler e no decodificador de UMP.
6. **Bancada de latência:** loopback físico (saída → entrada) e app de medição; resultado anexado ao relatório de release por aparelho de referência (iPad, Mac, iPhone, S24).
7. **Desempenho:** benchmark de N faixas × M efeitos no buffer padrão; meta de carga de DSP ≤ 70% sem xrun em 10 min (critérios por fase em `daw.md` §9).
8. **CI:** matriz macOS/Linux/Windows para crates; build de xcframework iOS e AAR Android; testes de dispositivo manuais até haver farm.

## 11. Requisitos dos consumidores

### DJ (`dj.md`)
- 2 a 4 decks com keylock, varispeed reverso, beatgrid, sync, loops, hot cues (seção 5).
- Saída de cue nos três modos da seção 5.
- Leitura direta de FLAC do Vitrola com cache local (o motor decodifica; a busca é do app).
- *Acrescentado pela thread do DJ (detalhes em `dj.md` §2 e §7):*
  - `ssa-analysis` devolve **lista de batidas e downbeats** (grade flexível para música tocada ao vivo), não só BPM, e picos em **3 bandas** (graves, médios, agudos) para a waveform RGB.
  - Deck com velocidade variável e **reversa por amostra** (scratch), independente do keylock; razão do stretch ajustável continuamente sem glitch; latência do stretch informada, para compensar a fase no SYNC.
  - Arquivos maiores que a RAM com **salto instantâneo** (cache de blocos em volta do playhead, hot cues e loops) e carga progressiva que informa as regiões já disponíveis.
  - Posição **audível** (descontada a latência de saída) e VU por canal/master na memória compartilhada.
  - *Cue mix* (cue↔master) no barramento de cue; *limiter* true-peak no master.
  - Física de prato (inércia, backspin, brake) como DSP do deck, coberta por render determinístico.
  - Gravação do master com marcadores de troca de faixa (tracklist).
  - Latência-alvo do DJ: jog MIDI → som igual à do Pad; toque no prato → som ≤ 20 ms (iPad) / ≤ 25 ms (iPhone) / ≤ 35 ms (S24).

### Pad/MPC (`pads.md`)
- Latência da seção 4.1; sampler com choke, round-robin, note repeat, 16 níveis de velocity, chop por transientes, resample do master/entrada.
- Mesmos kits e samples do acervo (`sound-library.md`).
- Pad como **instrumento dentro da DAW** (mesmo código do sampler) e, no iOS, como extensão AUv3 para outros hosts (P2).
- *Incorporado pela thread da DAW a partir de `pads.md` §2:*
  - Eventos com **carimbo de tempo do sistema**, agendados no quadro exato do buffer, não "no próximo buffer" (o jitter pesa mais que a média para quem toca ritmo).
  - Note repeat em 1/32 a 180 BPM sem acumular vozes; retrigger estilo MPC (nova voz + fade curto da anterior).
  - Latência real de ida e volta exposta para compensar gravação, inclusive com Bluetooth (o Pad avisa e compensa).
  - Clock MIDI mestre/escravo com filtro de jitter.
  - Formato de instrumento único (`.ssinst`, `sound-library.md` §4) entre Pad, DAW e Acervo.
- **Divergência resolvida:** `pads.md` sugere Rubber Band R3 para render offline. **Fica fora do app**: mesmo só no render, ele entraria no binário de loja, e o Rubber Band exige licença comercial para a App Store (seção 8). O render offline usa o Signalsmith Stretch em qualidade máxima (blocos maiores, sem limite de latência). Se não bastar, o Rubber Band roda no **homelab** (worker do Acervo), fora do app.
- **Base do motor:** Rust (seção 1). `pads.md` deixou a escolha para esta thread; o JUCE fica fora pelos motivos da seção 1.

### DAW (`daw.md`)
- Tudo acima, mais plugins, gravação multi-take, PDC, freeze, render offline e exportação.

## 12. Riscos

| Risco | Mitigação |
|---|---|
| Host VST3/AU em Rust menos maduro que o do JUCE | Spike na Fase 0; os bindings VST3 (`vst3` crate) e AU (objc2) ficam atrás do trait `PluginHost`; se falhar, isolar só o host num helper C++ sob MIT |
| RN no desktop (react-native-web dentro do Tauri) fica lento em timelines densas | Canvas em Skia/CanvasKit, virtualização; medir na Fase 1 |
| Android sem latência boa em aparelhos comuns | Detectar e avisar; o Android fica na última fase |
| Pesos do Demucs com termos de pesquisa (MusDB) | Separação roda no homelab do usuário, iniciada por ele; não distribuir pesos no app de loja; avaliar modelos com licença clara |
| App Store × copyleft | Seção 8: dependências permissivas e permissão adicional AGPL §7 do dono |
