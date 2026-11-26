# DAW da Suite: estudo de paridade e especificação (Fase 1)

> **Atualização (2026-11-25):** DJ, Pads e DAW foram unificados num app só, o **Sarau**, onde viraram os modos DJ, Pads e Estúdio. Ver [`sarau.md`](sarau.md). A recomendação de app separado deste estudo fica substituída; o resto continua valendo.

> **Estado:** Fase 1, estudo e especificação (2026-11-25). Nenhum código de produto. Aguardando respostas do dono (seção 11) antes de implementar.
> **Nome de trabalho:** **Sarau** (`sarau`, `org.selfstream.sarau`, esquema `sarau://`). Alternativas na Q1.
> **Documentos irmãos:** [`audio-engine.md`](audio-engine.md) (contrato do motor; esta thread é dona), [`sound-library.md`](sound-library.md) (Acervo de sons), `dj.md` e `pads.md` (outras threads).

## 0. Resumo executivo

1. **Ambição realista:** uma DAW completa leva anos (Bitwig, com equipe dedicada, levou ~4 anos até a 1.0). O plano entrega um **MVP útil em ~6–9 meses de trabalho focado** (gravar, arranjar, editar MIDI e áudio, mixar com plugins, exportar) e cresce por fases até a paridade nos pontos que importam.
2. **Plataformas:** **iPad + Mac juntos como primeira classe** (mesmo CoreAudio, mesmo AUv3, aparelhos do dono). O Mac traz o ecossistema de plugins VST3/CLAP/AU que o dono pediu. **Windows e Linux** entram na Fase 2 (motor multiplataforma desde o dia 1). **iPhone** é companheiro (esboço, gravação, mixer remoto). **Android** fica por último: latência variável e nenhum padrão de plugin.
3. **Motor compartilhado em Rust**, sem JUCE ou Tracktion, para manter o código livre de copyleft de terceiros nas lojas (detalhes em `audio-engine.md`).
4. **App separado do Pad** (nome de trabalho "Batuque"), mas o Pad roda **dentro** da DAW como instrumento (mesmo código de sampler). DAW, Pad e DJ ("Agulha") usam o mesmo **Acervo** no homelab (`sound-library.md`, portas 8560–8562 reservadas): sons, kits e presets, projetos dos apps criativos, stems e análise da biblioteca do Vitrola.
5. **Diferenciais possíveis** frente ao mercado: tudo local e privado (IA via Ollama, stems no homelab), biblioteca de sons central na malha para todos os aparelhos, acesso à coleção lossless do Vitrola e o mesmo projeto no iPad e no Mac sem nuvem de terceiros.

## 1. Matriz de paridade (estado em novembro de 2026)

Versões consideradas: **Logic Pro 12.3 (Mac) / 3.x (iPad)**, hoje dentro da assinatura Apple Creator Studio para novos clientes no iPad; **Ableton Live 12.4** (mai/2026, com Link Audio; stem separation desde a 12.3 só no Suite); **FL Studio 2026** (jul/2026: FLEX refeito, Gopher agêntico, FL Cloud); **GarageBand iOS 2.3.x / Mac 10.4.x** (Apple concentra novidades no Logic); **Bitwig Studio 6.1** (mar/2026: modo de automação, clip aliases, tom do projeto); **REAPER 7.8x**; **Cubasis 3.8.x** (iPad/iPhone/Android).

Legenda: ✅ completo · ◐ parcial ou limitado · ✗ ausente · ? não confirmado nas fontes (verificar antes de usar como argumento).
Prioridade **Sarau**: **P0** = MVP; **P1** = logo após o MVP (Fase 2); **P2** = Fase 3–4; **P3** = desejável/pesquisa.

### 1.1 Composição e edição

| Recurso | Logic | Live | FL | GarageBand | Bitwig | Reaper | Cubasis | **Sarau** |
|---|---|---|---|---|---|---|---|---|
| Arranjo linear (faixas, clips, loop, markers) | ✅ | ✅ | ✅ (Playlist) | ✅ | ✅ | ✅ | ✅ | **P0** |
| Session/clip launcher (cenas) | ✅ Live Loops | ✅ (referência) | ◐ Performance mode | ✅ Live Loops (iOS) | ✅ | ✗ (extensões pagas) | ✗ | **P1** (ótimo no toque) |
| Clip aliases / clips vinculados | ◐ (alias/loop) | ◐ | ✅ (patterns) | ✗ | ✅ (6.0) | ◐ (pooled) | ✗ | P2 |
| Piano roll: escala/tom do projeto, snap à escala | ✅ | ✅ | ✅ | ◐ | ✅ (6.0) | ◐ | ◐ | **P0** |
| Piano roll: acordes (stamps, inversões, strum) | ✅ (Chord track, Chord ID) | ✅ (MIDI tools 12) | ✅ (referência) | ◐ | ◐ | ◐ (scripts) | ◐ | **P1** |
| Ghost notes / edição de vários clips | ◐ | ✅ | ✅ | ✗ | ✅ | ✅ | ? | **P1** |
| Geradores/transformações MIDI (arp, humanize, euclidiano) | ✅ | ✅ (12) | ✅ | ◐ | ✅ | ◐ | ◐ | P1 |
| Edição MPE / expressão por nota | ✅ | ✅ | ◐ | ✗ | ✅ (referência) | ◐ | ? | **P1** (modelo interno já P0) |
| Step sequencer / channel rack | ✅ Step Sequencer | ◐ (Drum Rack/Push) | ✅ (referência) | ✅ | ◐ | ✗ | ? | **P0** (bateria, compartilhado com Pad) |
| Mapa de tempo (rampas), fórmulas de compasso, markers | ✅ | ✅ | ✅ | ◐ (tempo único) | ✅ | ✅ | ✅ (3.8 import/export) | P0 tempo/fórmula fixos + markers; **P1** mapa |
| Metrônomo (acentos, contagem, só na gravação) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | **P0** |
| Desfazer ilimitado / histórico | ✅ | ✅ | ✅ | ◐ | ✅ | ✅ (histórico salvo) | ✅ | **P0** |

### 1.2 Gravação e áudio

| Recurso | Logic | Live | FL | GarageBand | Bitwig | Reaper | Cubasis | **Sarau** |
|---|---|---|---|---|---|---|---|---|
| Gravação multi-entrada de áudio e MIDI | ✅ | ✅ | ✅ | ◐ | ✅ | ✅ | ✅ | **P0** |
| Loop/punch, takes | ✅ | ✅ | ◐ | ◐ | ✅ | ✅ | ◐ | **P0** (takes guardados) |
| Take comping (swipe) | ✅ (Quick Swipe Comping também no iPad) | ✅ (take lanes) | ◐ | ✗ | ✅ | ✅ (fixed lanes 7) | ? | **P1** |
| Warp / time-stretch com marcadores | ✅ Flex Time | ✅ (referência) | ◐ | ◐ (follow tempo) | ✅ | ✅ | ✅ | **P0** loop no andamento (BPM detectado); **P1** marcadores |
| Flex pitch / edição de afinação | ✅ | ◐ | ◐ (Newtone separado) | ✗ | ◐ | ◐ (ReaTune) | ◐ | P2 |
| Fades, crossfades, ganho de clip, reverso | ✅ | ✅ | ✅ | ◐ | ✅ | ✅ | ✅ | **P0** |
| Slice to MIDI / sampler a partir de áudio | ✅ | ✅ | ✅ (Slicex) | ◐ | ✅ | ◐ | ◐ | **P1** (chop do Pad) |
| Separação de stems | ✅ (Stem Splitter, até 6) | ✅ só Suite (12.3+) | ✅ | ✗ | ✗ ? | ◐ (extensões) | ? | **P2** (homelab; iPad on-device P3) |
| Áudio → MIDI | ✅ | ✅ | ◐ | ✗ | ◐ | ✗ | ✗ | P2 (Basic Pitch, Apache-2.0) |

### 1.3 Mixagem, instrumentos e efeitos

| Recurso | Logic | Live | FL | GarageBand | Bitwig | Reaper | Cubasis | **Sarau** |
|---|---|---|---|---|---|---|---|---|
| Automação (desenho, gravação, curvas) | ✅ | ✅ | ✅ | ◐ | ✅ (6.0: clips de automação) | ✅ | ✅ | **P0** desenho/gravação; **P1** curvas e clips de automação |
| Modulação (LFO/envelopes em qualquer parâmetro) | ◐ | ◐ | ✅ | ✗ | ✅ (referência) | ✅ | ◐ | P2 |
| Mixer: volume, pan, mute/solo, medidores | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | **P0** |
| Sends/returns, buses, grupos | ✅ | ✅ | ✅ | ◐ | ✅ | ✅ | ✅ | **P0** 2 returns; **P1** buses/grupos livres |
| Sidechain | ✅ | ✅ | ✅ | ✗ | ✅ | ✅ | ◐ | **P1** |
| PDC (compensação de latência) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | **P0** |
| Freeze / bounce in place | ✅ | ✅ | ✅ | ◐ | ✅ | ✅ | ✅ | **P0** (o iPad precisa) |
| Sampler / multisample | ✅ (Sampler, Quick Sampler) | ✅ (Simpler/Sampler) | ✅ (FLEX, DirectWave) | ✅ | ✅ | ◐ | ✅ | **P0** (SFZ via Acervo) |
| Drum machine / kits | ✅ (Drum Machine Designer) | ✅ (Drum Rack) | ✅ (FPC) | ✅ | ✅ | ◐ | ✅ | **P0** (Pad Rack) |
| Synths nativos | ✅ (Alchemy etc.) | ✅ (Wavetable, Drift, Meld) | ✅ (referência em quantidade) | ✅ | ✅ (Polymer, Grid) | ◐ | ✅ | **P0** um synth subtrativo/wavetable; **P2** modular |
| Músicos virtuais (Drummer, Session Players) | ✅ (Drummer, Bass, Keyboard, Synth Player) | ◐ (geradores MIDI) | ◐ (Loop Starter, Gopher) | ✅ (Drummer) | ✗ | ✗ | ✗ | **P2** (baterista algorítmico local) |
| Efeitos essenciais (EQ, comp, reverb, delay, limiter, saturação, filtro) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | **P0** |
| Amp sim, chorus/flanger/phaser, gate, de-esser, multibanda | ✅ | ✅ | ✅ | ◐ | ✅ | ✅ | ✅ (Amp Rack 3.8) | **P1** |
| Assistente de master | ✅ (Mastering Assistant) | ✗ | ◐ | ✗ | ✗ | ✗ | ✗ | P3 |

### 1.4 Plugins, controladores, interoperabilidade e IA

| Recurso | Logic | Live | FL | GarageBand | Bitwig | Reaper | Cubasis | **Sarau** |
|---|---|---|---|---|---|---|---|---|
| AU / AUv3 | ✅ Mac / ✅ AUv3 iPad | ✅ Mac (AU) | ◐ ? | ✅ | ✗ | ✅ | ✅ AUv3 (iOS) | **P0** (iPad e Mac) |
| VST3 | ✗ | ✅ | ✅ | ✗ | ✅ | ✅ | ✗ | **P1** (desktop) |
| CLAP | ✗ | ✗ ? | ✅ | ✗ | ✅ | ✅ | ✗ | **P1** (desktop) |
| LV2 | ✗ | ✗ | ✗ | ✗ | ✗ | ✅ | ✗ | P3 (Linux) |
| Plugins fora do processo / sandbox | ◐ (extensões AUv3) | ✗ ? | ◐ (bridge) | ◐ | ✅ (referência) | ✅ | ◐ (SO) | **P1** desktop (desde o primeiro VST3/CLAP) |
| Plugins no Android | — | — | ◐ (FL Mobile só nativos) | — | — | — | ✗ (só compras internas) | P3 (AAP experimental) |
| MIDI learn | ✅ | ✅ | ✅ | ✗ | ✅ | ✅ | ✅ | **P0** |
| Scripts de controlador | ◐ (só fabricantes) | ✅ (Python) | ✅ (Python) | ✗ | ✅ (JS) | ✅ (Lua/EEL/CSI) | ✗ | **P2** (Lua) |
| Mackie Control / HUI | ✅ | ✅ | ✅ | ✗ | ✅ | ✅ | ◐ | **P1** |
| Integração profunda (Push, Launchkey, Komplete Kontrol) | ◐ | ✅ Push | ✅ (FL Key etc.) | ✗ | ✅ | ◐ | ◐ | P2 Launchkey (protocolo publicado); P3 Push (documentado pela Ableton); KK depende de documentação da NI |
| MIDI 2.0 (UMP, alta resolução, MIDI-CI) | ? | ? | ? | ✗ | ? | ? | ? | **P1** (motor UMP nativo desde P0) |
| Ableton Link | ✅ | ✅ | ✅ | ✅ (iOS) | ✅ | ◐ | ✅ | **P1** |
| Áudio pela rede local entre aparelhos | ✗ | ✅ (Link Audio 12.4) | ✗ | ✗ | ✗ | ✅ (ReaStream/NINJAM) | ✗ | P3 (iPhone → iPad pela malha) |
| Exportar WAV/AIFF/FLAC | ✅ | ✅ | ✅ | ◐ | ✅ | ✅ | ✅ | **P0** |
| Exportar MP3/AAC | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | **P1** AAC (SO); **P2** MP3 |
| Exportar stems / faixas separadas | ✅ | ✅ | ✅ | ✗ | ✅ | ✅ | ✅ | **P0** |
| Exportar/importar MIDI | ✅ | ✅ | ✅ | ◐ | ✅ | ✅ | ✅ | **P0** |
| DAWproject | ✗ | ✗ | ✗ ? | ✗ | ✅ | ◐ (scripts) | ✅ (3.7.1+) | **P1** (abre no Bitwig, Cubase, Studio One, Cubasis) |
| Projeto Ableton `.als` | — | ✅ | ✗ | ✗ | ✗ | ◐ | ✗ | P3 (importação parcial: é XML gzip) |
| Projeto Logic | ✅ | ✗ | ✗ | ✅ (GB → Logic) | ✗ | ✗ | ✗ | ✗ (proprietário); via stems + MIDI + DAWproject |
| Versionamento / backups | ◐ (alternativas) | ◐ | ◐ (FL Cloud backup 2026) | ◐ (iCloud) | ◐ (backup ao abrir em versão nova) | ✅ (versões de projeto) | ◐ | **P0** snapshots locais; **P1** histórico sincronizado no Baú Drive |
| Colaboração | ✗ | ◐ (Cloud só Note/Move/Push) | ◐ | ◐ | ✗ | ◐ (NINJAM) | ✗ | P3 (assíncrona, por convite de amigo) |
| Assistente de IA | ◐ (Session Players, Chord ID, busca por linguagem natural) | ◐ (stems, geradores) | ✅ (Gopher agêntico, na nuvem) | ◐ | ✗ | ✗ | ✗ | **P2** (Ollama local, mesma API de comandos) |

### 1.5 O que copiar de cada uma

- **Logic (Mac/iPad):** Session Players e Chord ID como norte da IA musical; Quick Swipe Comping; Drum Machine Designer; o mesmo projeto no iPad e no Mac.
- **Ableton Live:** clip launcher, warp, MIDI tools 12, Link e Link Audio, integração com Push.
- **FL Studio:** channel rack/step sequencer, piano roll com acordes e ghost notes, Gopher como agente que **executa ações** (é o modelo a seguir, mas local).
- **GarageBand:** onboarding e instrumentos de toque (smart instruments) para o iPhone.
- **Bitwig:** modulação, note expressions (MPE), isolamento de plugins por processo, DAWproject, automação 6.0.
- **Reaper:** leveza, roteamento livre, versões de projeto, scripts, suporte a todos os formatos.
- **Cubasis:** referência de DAW móvel completa (iPad e Android, AUv3, Amp Rack, DAWproject).

## 2. Plugins de terceiros (requisito adicional do dono)

Contrato técnico em `audio-engine.md` §6. Resumo para a decisão de produto:

| Plataforma | O que é possível | Como chega ao usuário | Sarau |
|---|---|---|---|
| **macOS** | AU v2/v3, VST3, CLAP (e LV2, pouco usado) | Instalador do fabricante (`/Library/Audio/Plug-Ins/{Components,VST3,CLAP}`) ou AUv3 pela App Store | **Todos, fora do processo, com scan e validação.** Distribuição Developer ID/Homebrew (fora da Mac App Store, cujo sandbox atrapalha carregar plugins) |
| **Windows** | VST3, CLAP | Instalador (`C:\Program Files\Common Files\{VST3,CLAP}`) | Fase 2, mesmo host |
| **Linux** | VST3, CLAP, LV2 | Pacotes/pastas `~/.vst3`, `~/.clap`, `~/.lv2` | Fase 2 (LV2 P3) |
| **iPad/iPhone** | **Só AUv3**, instalado pela App Store como extensão de app | App Store | **P0**; não existe forma legítima de baixar VST3/CLAP no iOS |
| **Android** | Nenhum padrão de mercado; AAP (MIT) é o mais próximo | Apps AAP no Play | Instrumentos nativos; AAP experimental P3 |

- **Correção sobre a licença do VST3:** desde o SDK **3.8 (29/out/2025)** o SDK é **MIT**; a licença dupla GPLv3/proprietária deixou de existir. O CLAP é MIT. Hospedar os dois não traz problema de licença para a AGPL.
- **Scan, validação, GUI e presets:** `audio-engine.md` §6.3–6.5. Inclui lista de bloqueados, UI genérica de parâmetros (essencial no toque), navegador único de presets e estado do plugin salvo no projeto.
- **Projeto que viaja entre plataformas:** um projeto feito no Mac com um VST3 que não existe no iPad abre com a faixa **desativada e preservada** (estado guardado). Recomendação ao usuário: *freeze* antes de levar ao iPad (o áudio congelado toca em qualquer lugar). Plugins presentes em várias plataformas (mesmo fabricante e ID) são remapeados por tabela (AUv3 ⇄ VST3 ⇄ CLAP) quando o estado for compatível.

**Isso muda a prioridade de plataformas?** Sim. O dono pede plugins baixados da internet, e só o desktop entrega isso. Por isso o **Mac sobe para primeira classe junto do iPad** (seção 8) e Windows/Linux vêm na Fase 2, não "no futuro".

## 3. Controladores MIDI externos

| Nível | Recurso | Prioridade |
|---|---|---|
| Básico | Teclados class-compliant USB/BLE/rede, notas, velocity, pitch bend, mod, sustain, aftertouch; seleção de entrada por faixa; "todas as entradas" | **P0** |
| Mapeamento | **MIDI learn** em qualquer parâmetro (nativo, plugin, mixer, transporte); mapas salvos por controlador e por projeto; modo de takeover (pickup/relativo) | **P0** |
| Expressivo | **MPE** (Roli/Lumi, Linnstrument, Osmose, Push 3, Sensel), zonas MPE, pitch bend range negociado por MIDI-CI quando houver; edição de expressão por nota no piano roll | P0 entrada / **P1** edição |
| MIDI 2.0 | UMP de ponta a ponta, velocity 16 bits, controladores por nota, MIDI-CI (descoberta, property exchange) em CoreMIDI, Android (13+ USB, 15+ virtual), Windows MIDI Services e ALSA | **P1** |
| Superfícies | Mackie Control/HUI (faders, transporte, bancos), relógio MIDI | **P1** |
| Scripts | **Lua sandboxed** (mlua), fora da thread de áudio, chamando a mesma API de comandos da sessão; pacotes de script por controlador; importação de mapeamentos genéricos | **P2** |
| Integração profunda | Launchkey/Launchpad (modo DAW documentado pela Novation), Push 2/3 (interface de display documentada pela Ableton), Komplete Kontrol (depende de documentação aberta da NI; sem engenharia reversa) | P2–P3 |
| Controle pela malha | iPhone como controlador/mixer remoto do iPad ou Mac pela tailnet (MIDI de rede + comandos) | P2 |

## 4. Assistentes de IA (escolha local, como no resto da suite)

Princípio: **nada sai do aparelho/homelab sem ação explícita**. O usuário escolhe o provedor nas configurações (Ollama no homelab por padrão, igual ao Nota Bene; provedor remoto só se configurado).

| Recurso | Como | Prioridade |
|---|---|---|
| Assistente de ações ("crie um beat de 4 compassos em Lá menor", "rotear vocais para um bus com reverb") | LLM local com **tool calling** sobre a API de comandos da sessão (`audio-engine.md` §7); toda ação passa pelo undo e é mostrada antes | P2 |
| Busca no acervo por linguagem natural | Embeddings locais de texto e tags (e de áudio na P3) | P2 |
| Detecção de acordes, tom e BPM | DSP determinístico (`ssa-analysis`), sem LLM | **P1** |
| Baterista/baixista virtual | Geradores algorítmicos com parâmetros de estilo, complexidade e intensidade que seguem a trilha de acordes (sem modelo pesado) | P2 |
| Separação de stems | Worker do Acervo no homelab (GPU quando houver); on-device no iPad como P3 | P2 |
| Áudio → MIDI | Basic Pitch (Apache-2.0), on-device | P2 |
| Assistente de master | Cadeia nativa com metas de loudness (−14 LUFS streaming etc.) e sugestão de EQ por referência | P3 |

## 5. Integração com a suite (avaliação crítica)

### 5.1 Vitrola (biblioteca lossless)

- **Como:** cliente OpenSubsonic igual ao do Vitrola mobile (`apps/discoteca/expo-client/src/data/library.ts` usa `apiKey` da extensão OpenSubsonic ou token+salt). Pareamento v2 com o Vitrola (ou via Lobby quando o SSO estiver pronto) entrega a credencial por aparelho.
- **Arquivo original, não stream:** usar `download` (FLAC original) em vez de `stream` (pode transcodificar) e guardar em cache local com cota, separado do cache do Acervo.
- **Metadados úteis:** BPM e ReplayGain quando o Navidrome tiver; senão o `ssa-analysis` calcula no cliente e guarda localmente.
- **Crítica:**
  1. Material comercial do Vitrola serve para estudo, remix pessoal, referência de mix e sampling **privado**. O projeto registra a **proveniência** de cada mídia (`vitrola:<songId>`) e a exportação avisa quando a mix contém material de terceiros. Nada é publicado automaticamente.
  2. A faixa de referência (A/B com a mix) é o uso de maior valor e menor risco jurídico: **P1**.
  3. O Navidrome não aceita upload. A volta (exportar para o Vitrola) precisa de API nova no Vitrola (5.4).

### 5.2 Projetos e áudio gravado: Acervo (área do usuário), com exportações no Baú Drive

- **Trabalho local primeiro:** o projeto aberto é sempre uma cópia local; a sincronização acontece ao salvar e em segundo plano. Gravar nunca depende de rede.
- **Onde sincroniza (proposta, Q10):** na **área do usuário do Acervo** (`sound-library.md` §5.6), o mesmo lugar dos projetos do Pad e dos sets do DJ. O `project.json` ganha revisões com `If-Match`, as mídias são blobs **imutáveis por SHA-256** (sem conflito, com dedupe de takes) e há **lease** por aparelho: o segundo aparelho abre só leitura e oferece "duplicar". Mesclagem real (CRDT sobre o log de comandos) só na P3.
- **Por que não o Baú Drive (revisão desta thread):** a primeira versão deste documento propunha o Baú Drive. `pads.md` §3.2 mostrou o problema: um projeto não é um arquivo de usuário comum. Ele tem dependências (Acervo, Vitrola), revisões atômicas e travas, e o Baú Drive precisaria de manifesto de pasta, `Range` em tudo e travas só para isso. Concentrar os três apps criativos num serviço só (o Acervo) evita um servidor por app e mantém o Baú Drive genérico.
- **Baú Drive:** recebe **exportações** (mix, stems, "Coletar e salvar" em `.zip`) por ação explícita "Salvar no Baú", com o OCR/FTS indexando nome e metadados.
- **Alternativa descartada:** servidor próprio da DAW (porta, unit systemd, backup e auditoria a mais, sem ganho).

### 5.3 Acervo de sons (requisito adicional do dono)

Especificado em [`sound-library.md`](sound-library.md): serviço próprio (portas **8560–8562**, registradas), catálogo e busca por tags/BPM/tom com preview, cache sob demanda com cota, favoritos sincronizados, importação de packs gratuitos e comprados, SFZ/SF2/DecentSampler normalizados para um único formato do motor, Kontakt só como plugin. **O Pad consome o mesmo acervo** e o mesmo formato de kit.

### 5.4 Exportar a mix pronta para o Vitrola

- Proposta para a thread do Vitrola: endpoint de cliente `POST /v1/imports/productions` no **Vitrola Web (8475)**, com escopo de token `vitrola:import-productions`, que recebe FLAC + tags (artista = usuário, álbum = projeto/EP, capa do projeto, ISRC vazio, comentário com versão) e grava em `library/Produções/` passando pelo importador (Beets), **nunca** misturando com o acervo comercial.
- Hoje o importador (8474) é só administrativo; sem esse endpoint, a exportação cai para "salvar FLAC no Baú Drive". Isso fica como dependência explícita da Fase 2.
- Bônus: playlist "Minhas produções" no Vitrola para ouvir as versões no carro ou no fone, com o nome da versão no título.

### 5.5 Pad/MPC

- Mesmo motor, mesmo sampler, mesmo formato de kit (`.ssinst`), mesmo Acervo e mesmo lugar de projetos (5.2).
- O DJ (`dj.md`) também consome stems e a análise da biblioteca do Vitrola feitas pelo worker do Acervo (`sound-library.md` §5.5 e §5.7).
- **Pad dentro da DAW:** instrumento "Pad Rack" na DAW abre o kit e os padrões do Pad (P1).
- **Pad → DAW:** "Enviar para Sarau" exporta padrões como clips MIDI + kit, ou como áudio (stems) (P1).
- **iOS:** o app do Pad pode embarcar uma extensão AUv3 que a DAW (e Logic, Cubasis, AUM) carrega (P2).
- Projeto compartilhado entre os dois: P3, só se a thread do Pad adotar o mesmo esquema de sessão.

### 5.6 Lobby, Nota Bene e outros

- **Lobby:** pareamento único entrega credenciais do Vitrola, Baú Drive e Acervo num passo (quando o SSO cobrir esses apps).
- **Nota Bene:** letras e anotações de sessão ligadas ao projeto (link `sarau://project/<id>`), P3.
- **Dita Keyboard:** ditado de letra direto na faixa de letra, P3.
- **Engine Room:** espaço em disco do Acervo e dos projetos, P2.

## 6. Recomendação: app, nome e plataforma

### 6.1 App separado ou junto do Pad?

**Separado**, com motor e acervo compartilhados.

- Público e fluxo diferentes: o Pad é instrumento de performance (abre e toca em 2 s); a DAW é ambiente de produção (projeto, arranjo, mix). Juntar faria um app pesado demais no iPhone e confuso no primeiro uso.
- O custo de separar é baixo porque o motor, o sampler, o formato de kit e o Acervo são comuns.
- O ponto de união é o instrumento "Pad Rack" dentro da DAW e o AUv3 do Pad.
- Contra: dois apps nas lojas, duas listagens. Aceitável.

**Nome de trabalho:** **Sarau** (`sarau`, bundle `org.selfstream.sarau`, esquema `sarau://`). Combina com a família (Vitrola, Matinê, Almanaque) e sugere reunião musical. Alternativas na Q1.

### 6.2 Plataforma prioritária

| Plataforma | Papel | Por quê |
|---|---|---|
| **iPad** | Primeira classe (Fase 1) | Alvo natural de DAW móvel: tela grande para toque, Apple Pencil para desenho de automação e notas, CoreAudio de baixa latência, interfaces USB-C class-compliant, AUv3 pela App Store, Stage Manager e monitor externo. O mercado confirma: Logic, Cubasis e GarageBand investem no iPad. |
| **Mac** | Primeira classe (Fase 1) | Mesmo CoreAudio e AUv3 do iPad (o código de I/O e AU é quase todo comum); é onde estão VST3/CLAP/AU de terceiros que o dono pediu; é a máquina de desenvolvimento e de testes de CI. |
| **Windows / Linux** | Fase 2 | O motor compila e testa nelas desde a Fase 0; a UI desktop é a mesma do Mac (Tauri). Entra quando o host VST3/CLAP fora do processo estiver estável no Mac. |
| **iPhone** | Companheiro (Fase 2) | Esboço de ideias, gravação de voz/violão, step sequencer, mixer e transporte remotos do iPad/Mac pela malha. Não é para mixagem de 40 faixas. |
| **Android (S24, tablets)** | Fase 4 | Latência variável por aparelho, nenhum padrão de plugin e Cubasis como único concorrente sério. Entrega instrumentos nativos e o layout de tablet. |

### 6.3 Pilha de UI

- **iPad/iPhone/Android:** Expo + React Native (mesma família do Vitrola), com `react-native-skia` para timeline, piano roll, formas de onda e medidores, e o módulo nativo do motor (`audio-engine.md` §9).
- **Desktop:** **Tauri v2** com o motor linkado em Rust e a **mesma UI** via react-native-web + Skia CanvasKit. As janelas de plugin são nativas.
- Risco: desempenho de react-native-web em timelines densas. Mitigação: tudo que é denso desenha em canvas; medir na Fase 1 com 64 faixas. Plano B: canvas da timeline em Rust (wgpu) dentro da janela Tauri.

## 7. Formato de projeto

```text
<Nome>.sarau/                      # pasta (pacote no macOS/iOS)
├── project.json                   # esquema versionado: faixas, clips, notas, automação, rotas, plugins, tempo, markers, proveniência
├── media/<sha256>.flac            # áudio gravado/importado, imutável (FLAC 24 bits; WAV aceito na importação)
├── plugins/<uuid>.bin             # estado opaco de cada instância de plugin
├── history/<rev>.json.zst         # snapshots anteriores do project.json (versões)
├── cover.jpg                      # capa do projeto → paleta da UI (família Vitrola)
└── .cache/                        # picos, freeze, previews (não sincroniza)
```

- IDs estáveis (UUID v7), referências a mídia por SHA-256, referências a sons do Acervo como `acervo:<itemId>@<sha256>` e ao Vitrola como `vitrola:<songId>`.
- **Coletar e salvar:** copia tudo que é externo (Acervo/Vitrola) para `media/` para levar o projeto a quem não tem o seu homelab.
- **Interoperabilidade:** exportar DAWproject (P1), MIDI (P0), stems (P0); importar DAWproject e MIDI (P1), `.als` parcial (P3).

## 8. Layout por formato

Família visual do Vitrola: brilho ambiente vindo da **capa do projeto** (`AmbientGlow`/`deriveArtworkPalette`), vidro (`expo-glass-effect` com Liquid Glass no iOS, `expo-blur` como fallback) **só no chrome** (barra de transporte, abas, sheets, popovers). Timeline, piano roll e mixer ficam em superfícies **opacas** e escuras, porque densidade de informação exige contraste. Respeitar "Reduzir transparência" (`useReduceTransparency`) e alvos de toque ≥ 44 pt.

### 8.1 iPad (paisagem, principal)

```text
┌ transporte (vidro): ◀▶ ● ⟲  120 BPM 4/4  Am  ♩metrônomo  CPU 23%  [Arranjo|Sessão] ┐
├─────────┬──────────────────────────────────────────────────────────────┬──────────┤
│Navegador│  Timeline (Skia)                                              │ Inspetor │
│ Acervo  │  ▸ Bateria  ▮▮▮▮▮▮▮▮  ▮▮▮▮▮▮▮▮                                 │ faixa/   │
│ Vitrola │  ▸ Baixo    ▬▬▬▬▬▬▬                                           │ clip/    │
│ Plugins │  ▸ Voz      ∿∿∿∿∿∿∿∿∿∿  (takes ▾)                             │ plugin   │
│ Projeto │                                                              │          │
├─────────┴──────────────────────────────────────────────────────────────┴──────────┤
│ Gaveta inferior (arrasta para cima): Piano roll | Editor de áudio | Mixer | Cadeia │
└───────────────────────────────────────────────────────────────────────────────────┘
```

- Painéis laterais recolhíveis; gestos: pinça para zoom, dois dedos para rolar, Pencil desenha notas e automação, toque longo abre menu de contexto.
- Teclado físico: atalhos padrão de DAW (espaço, R, Cmd-Z, Cmd-D, ⌘B bounce).
- **Monitor externo/Stage Manager:** mixer ou arranjo em tela cheia na segunda tela.
- Retrato: timeline em cima, editor embaixo, navegador como sheet.

### 8.2 iPhone

- **Retrato:** lista de faixas com mini-clips; tocar numa faixa abre o editor dela em tela cheia (piano roll com teclado lateral, step sequencer 16 passos, editor de áudio).
- **Paisagem:** timeline compacta e mixer de 4 canais por página.
- Modos rápidos: **Ideia** (gravar voz/instrumento com metrônomo, um toque) e **Remoto** (transporte + mixer do projeto aberto no iPad/Mac pela malha).

### 8.3 Desktop (Mac → Windows/Linux)

- Mesmo layout do iPad, com mais densidade, janelas destacáveis (mixer, piano roll, navegador) e janelas de plugin flutuantes.
- Mouse com roda e modificadores, arrastar arquivos do Finder/Explorer, atalhos customizáveis.

### 8.4 Android (tablet e S24)

- Mesmo layout do iPad e do iPhone (código comum), com blur do `expo-blur` no lugar do Liquid Glass e indicador de latência medida no transporte.

## 9. Plano em fases com critérios de aceite

Aparelhos de referência: iPad com chip M (iPadOS 26), MacBook Apple Silicon, iPhone recente, Galaxy S24. Todas as medições ficam no relatório de release.

### Fase 0: Motor (compartilhada com DJ e Pad), ~6–8 semanas

Entregas: crates `ssa-core`, `ssa-io` (CoreAudio iOS/macOS + `cpal` desktop), `ssa-midi` (UMP), `ssa-dsp` (sampler + 3 efeitos), `ssa-stretch`, `ssa-analysis`, `ssa-ffi`, módulo Expo mínimo; spike de host AUv3 (iPad e Mac) e de CLAP/VST3 fora do processo no Mac.

Aceite:
1. Teclado MIDI USB → sampler → saída em ≤ 6 ms no iPad e no Mac (bancada de loopback).
2. 32 vozes de sampler + 8 players com stretch rodam 10 min sem xrun a 128 quadros no iPad.
3. `assert_no_alloc`/`rtsan` sem violações na suíte; render dourado idêntico em macOS e Linux.
4. Um AUv3 de terceiro carrega, toca e mostra a UI no iPad; um plugin CLAP que trava de propósito não derruba o host no Mac.
5. BPM/tom do `ssa-analysis` com ≥ 90% de acerto (BPM ±1, metade/dobro aceitos) num conjunto de teste de 200 loops.

### Fase 1: MVP "Sarau Estúdio" (iPad + Mac), ~4–6 meses

Escopo P0 da matriz: arranjo linear, faixas de áudio/MIDI/instrumento, gravação multi-entrada com takes, piano roll com escala, step sequencer, edição de áudio com fades e warp por BPM, mixer com 2 returns, automação desenhada/gravada, PDC, freeze, sampler e Pad Rack com Acervo, 1 synth, 8 efeitos nativos, AUv3 (iPad e Mac) e AU v2 (Mac), MIDI learn, exportação WAV/FLAC/stems/MIDI (e "Salvar no Baú"), projeto local com snapshots sincronizado na área do usuário do Acervo, navegador do Vitrola (só leitura, cache) e Acervo MVP (`sound-library.md` §8).

Aceite (o MVP é "utilizável de verdade" se passar em todos):
1. **Música real de ponta a ponta no iPad:** gravar voz e violão numa interface USB, programar bateria no step sequencer, baixo no piano roll, mixar com 2 AUv3 e exportar FLAC, sem travar, em sessão de 1 h.
2. 24 faixas (12 áudio, 12 instrumento) com 4 efeitos cada a 48 kHz/256 quadros: CPU do DSP ≤ 70% no iPad M, zero xrun em 10 min; com freeze, chegar a 48 faixas.
3. Monitoração de gravação ≤ 10 ms ida e volta com interface USB no iPad.
4. O mesmo projeto abre no Mac com o mesmo resultado (render dourado do mesmo projeto bate entre iPad e Mac dentro da tolerância declarada), e volta ao iPad.
5. Perder a rede durante a gravação não perde nenhum take; fechar o app à força recupera o projeto até o último comando salvo (autosave de 30 s + log).
6. Projeto com plugin ausente abre com a faixa desativada e o estado preservado.
7. Exportação de stems alinhados com sample 0 em comum; o null test entre "mix exportada" e "soma dos stems" < −90 dBFS.
8. VoiceOver navega transporte, faixas e mixer; textos e controles passam no contraste AA sobre vidro e com "Reduzir transparência".

### Fase 2: Produção e desktop completo, ~4–6 meses

P1: take comping, warp com marcadores, mapa de tempo, buses/grupos, sidechain, curvas e clips de automação, acordes e ghost notes no piano roll, edição MPE, MIDI 2.0, Mackie Control, Link, VST3 + CLAP fora do processo no Mac, **Windows e Linux**, DAWproject (exportar/importar), AAC, iPhone companheiro, Pad Rack/"Enviar para Sarau", exportação para o Vitrola (se o endpoint existir), slice to MIDI, efeitos P1.

Aceite: abrir no Bitwig e no Cubase um projeto exportado em DAWproject com faixas, clips, notas e automação corretos; 20 plugins VST3/CLAP populares escaneados e validados sem derrubar o host (os que travam ficam bloqueados); build Windows e Linux passa na mesma suíte de render dourado; comping de 5 takes com swipe no iPad.

### Fase 3: Performance e expressão, ~3–4 meses

P1/P2: clip launcher com cenas, controle por controladores com scripts Lua, Launchkey/Launchpad, modulação, stems no homelab, áudio → MIDI, assistente de ações via Ollama, baterista algorítmico, busca semântica no Acervo, iPhone como controle remoto pela malha.

Aceite: apresentação ao vivo de 20 min só com clip launcher + Launchpad sem xrun; o assistente executa 10 comandos do roteiro de teste com ≥ 9 acertos, todos reversíveis por undo e sem rede externa.

### Fase 4: Android, colaboração e extras

Android tablet/S24 com instrumentos nativos; AAP experimental; colaboração assíncrona por convite de amigo; `.als` parcial; LV2; WebCLAP (pesquisa); Push; assistente de master.

## 10. Riscos principais

| Risco | Impacto | Mitigação |
|---|---|---|
| Escopo infinito ("paridade com todas") | Nunca lançar | Matriz com P0–P3 e critérios de aceite por fase; o que não é P0 não entra no MVP |
| Host de plugins em Rust imaturo | Atraso na Fase 2 | Spike na Fase 0; fallback para helper C++ MIT atrás do mesmo trait |
| Duas UIs (Expo móvel, Tauri desktop) | Custo de manutenção | Mesmo código React; diferenças isoladas em adaptadores de plataforma |
| App Store × AGPL | Bloqueio na loja | Dependências permissivas + permissão adicional AGPL §7 do dono (Q2) |
| Acervo vira ponto único dos apps criativos | Se cair, ninguém sincroniza | Tudo é local primeiro; o servidor só sincroniza; backup de `<SUITE_DATA_ROOT>/acervo` (5.2) |
| Uso de música comercial do Vitrola | Risco legal se publicado | Proveniência no projeto, aviso na exportação, nada publicado automaticamente |
| Pesos do Demucs | Licença incerta | Rodar no homelab do usuário com modelo instalado por ele |
| Latência no Android | Experiência ruim | Último na fila; medir e avisar |

## 11. Perguntas e decisões para o dono

1. **Nome:** "Sarau" (`org.selfstream.sarau`) serve? Alternativas: "Fita" (fita de gravação), "Ateliê", "Takes". E o Acervo de sons fica como **Acervo** (`org.selfstream.acervo`)?
2. **Licença e lojas:** autoriza acrescentar aos apps criativos (Sarau, Pad, DJ, Acervo) uma **permissão adicional AGPL §7** para distribuição na App Store/Play, e manter o motor sem dependências copyleft de terceiros (o que exclui JUCE, Tracktion e Rubber Band)? Ou prefere comprar licenças comerciais do JUCE?
3. **Repositório do motor:** repositório git próprio (sugestão: `suite/packages/audio-engine`, consumido como dependência Cargo e como xcframework/AAR pelos três apps) ou dentro do repositório de um dos apps?
4. **Plataformas:** concorda com **iPad + Mac** na Fase 1, Windows/Linux na Fase 2, iPhone companheiro e Android por último? O Windows é necessário (você usa) ou só Linux e Mac?
5. **Distribuição no Mac:** aceita o Sarau desktop **fora da Mac App Store** (Developer ID, notarizado, Homebrew/GitHub Releases), que é o que permite carregar VST3/CLAP de terceiros com isolamento?
6. **Plugins:** que plugins você usa hoje (fabricantes, formatos)? Eles definem a lista de validação da Fase 2. Tem Kontakt/Komplete?
7. **Controladores:** que teclados e controladores você tem (modelos)? Algum MPE ou MIDI 2.0? Push, Launchkey, Komplete Kontrol?
8. **Interface de áudio:** qual interface usa no iPad/Mac (e quantas entradas)? Define os testes de latência e de gravação multi-entrada.
9. **Gênero e fluxo:** você produz mais com loops/beats (FL/Live), gravando banda (Logic/Reaper) ou os dois? Isso muda a ordem entre clip launcher (Fase 3) e comping (Fase 2).
10. **Onde ficam os projetos:** confirma a proposta conjunta com o Pad, em que os projetos da DAW, do Pad e do DJ sincronizam na **área do usuário do Acervo** e o Baú Drive recebe só exportações? A alternativa é o Baú Drive, que exigiria manifesto de pasta, `Range` e travas nele.
11. **Exportar para o Vitrola:** quer a pasta `library/Produções/` e o endpoint de importação de cliente no Vitrola (5.4)? Suas produções devem aparecer para amigos que têm acesso ao Vitrola?
12. **Acervo:** quais packs você já tem (tamanho aproximado, formatos: WAV, SFZ, SF2, Kontakt, DecentSampler)? Algum comprado com licença que proíba guardar em servidor?
13. **IA:** o assistente deve rodar no Ollama do homelab como o Nota Bene? Há GPU no homelab para separação de stems?
14. **Colaboração com amigos:** é desejo real (P3) ou pode sair do escopo?
15. **Visual:** a capa do projeto como fonte das cores (igual ao Vitrola) está bom? Quer timeline clara/escura configurável ou só escura?

**Próximo passo:** aguardar as respostas e as referências que o dono vai mandar. Nada será implementado antes disso.

## Fontes consultadas (nov/2026)

- Logic Pro iPad, notas de versão e guias: [support.apple.com/HT213554](https://support.apple.com/HT213554), [Chord ID e Session Players](https://support.apple.com/guide/logicpro-ipad/lpipaf69c334/ipados), [MacRumors, jan/2026](https://www.macrumors.com/2026/01/28/final-cut-pro-and-logic-pro-updated/), [MacRumors, nov/2025](https://www.macrumors.com/2025/11/04/apple-releases-logic-pro-ai-update/), [Apple Creator Studio](https://support.apple.com/en-ca/125029), [SOS: Logic Pro 12](https://www.soundonsound.com/reviews/apple-logic-pro-12?amp)
- Ableton: [Live 12.3](https://www.ableton.com/en/blog/live-12-3-is-here/), [Stem Separation FAQ](https://help.ableton.com/hc/en-us/articles/23730994755996), [Live 12.4 e Link Audio](https://www.ableton.com/en/blog/live-12-4-is-out-now/), [Push manual](https://www.ableton.com/en/push/manual/), [Note](https://www.ableton.com/en/note/manual)
- FL Studio 2026: [MusicTech](https://musictech.com/news/gear/fl-studio-2026-everything-you-need-to-know/), [Gopher agêntico](https://www.musicradar.com/music-tech/you-can-now-control-fl-studio-with-an-ai-chatbot-from-inside-the-daw)
- Bitwig Studio 6: [Sound On Sound](https://www.soundonsound.com/news/bitwig-studio-6-launches), [MusicRadar](https://www.musicradar.com/music-tech/bitwig-studio-6-is-here-with-improved-automation-clip-aliases-and-tons-of-workflow-enhancements), [6.1 release notes](https://downloads.bitwig.com/6.1/Release-Notes-6.1.html)
- REAPER: [whatsnew.txt](https://www.reaper.fm/whatsnew.txt)
- Cubasis 3.8: [Steinberg forum](https://forums.steinberg.net/t/cubasis-3-8-for-ios-and-android-available/1018271), [SOS review](https://www.soundonsound.com/reviews/steinberg-cubasis-38?amp)
- GarageBand: [notas de versão iOS](https://support.apple.com/en-us/HT212740), [9to5Mac abr/2026](https://9to5mac.com/2026/04/22/apple-releases-garageband-update-with-macos-tahoe-app-icon/)
- DAWproject: [github.com/bitwig/dawproject](https://github.com/bitwig/dawproject), [PreSonus](https://support.presonus.com/hc/en-us/articles/19743606863629-Introducing-DAW-Project)
- Licenças: [VST3 MIT (Steinberg)](https://steinbergmedia.github.io/vst3_dev_portal/pages/VST+3+Licensing/VST3+License), [SOS: VST3 MIT](https://www.soundonsound.com/news/steinberg-adopt-mit-license-vst3), [JUCE README](https://raw.githubusercontent.com/juce-framework/JUCE/d60b7a78030661574a615b586d9325ba7a7fa7dd/README.md), [Tracktion Engine](https://github.com/Tracktion/tracktion_engine/), [Rubber Band](https://breakfastquay.com/rubberband/license.html), [Signalsmith Stretch](https://doc.qt.io/QT-6/qtmultimedia-attribution-signalsmith-stretch.html), [Bungee](https://github.com/kupix/bungee)
- Android: [MIDI no Android (AOSP)](https://source.android.com/docs/core/audio/midi), [AAP](https://github.com/atsushieno/aap-core/), [DroidKaigi 2025](https://atsushieno.github.io/2025/10/07/droidkaigi.html)
- Rust: [clack](https://www.github.com/prokopyl/clack), [rack](https://docs.rs/crate/rack/latest)
- AUv3 fora do processo: [Apple Developer Forums](https://developer.apple.com/forums/thread/65675)
- Stems: [HTDemucs Core ML](https://huggingface.co/schism-audio/htdemucs-coreml), [discussão da licença dos pesos](https://huggingface.co/adefossez/HTDemucs/discussions/1)
