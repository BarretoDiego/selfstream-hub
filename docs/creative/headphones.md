# Sarau: controle de fones Bluetooth e EQ (Sony, JBL, Edifier)

Pesquisa feita em 25/11/2026. Não há código de produto aqui. A política de licenças segue `audio-engine.md` §8: os builds de loja não levam copyleft de terceiros. O que não consegui confirmar está marcado **[não verificado]**.

## 0. Conclusão curta

- **Android e desktop (macOS, Linux, Windows):** viável. Os três fabricantes usam um canal serial proprietário sobre Bluetooth Classic (RFCOMM/SPP), e esse canal já foi documentado por engenharia reversa, com bom avanço para Sony e avanço parcial para JBL e Edifier.
- **iOS/iPadOS:** quase nada pelo canal do fabricante. Um app de terceiros não acessa RFCOMM, e o External Accessory exige que o fabricante libere o protocolo pelo MFi. O que sobra é BLE GATT, nos modelos que o expõem (alguns Edifier, bateria nos JBL Tune, talvez RACE/Airoha), mais o EQ do próprio app.
- **EQ:** o EQ no motor do Sarau funciona em todas as plataformas. EQ do sistema inteiro: impossível no iOS, frágil no Android, viável no macOS 14.2+ via process tap, delegado no Windows (Equalizer APO) e no Linux (PipeWire). O melhor é gravar o EQ no próprio fone quando o protocolo permite, porque ele vale em qualquer aparelho.
- **Encaixe no produto:** controlar fone e equalizar o que se escuta pertence mais ao Vitrola (onde se escuta) do que ao Sarau (onde se cria). Recomendo uma biblioteca compartilhada da suite com uma área "Fones" no Sarau, como o dono pediu, e reaproveitá-la no Vitrola.

## 1. Por fabricante

### 1.1 Sony (Sound Connect, antes "Headphones Connect")

**Famílias prováveis** (mais vendidas no Brasil e no mundo): WH-1000XM4, XM5 e XM6; WF-1000XM4, XM5 e XM6; WH-CH520 e WH-CH720N; WF-C500, C510, C700N e C710N; ULT Wear (WH-ULT900N); LinkBuds e LinkBuds S.

**Transporte:**
- Protocolo binário "MDR" sobre RFCOMM, em duas gerações:
  - **V1** (UUID de serviço `96CC203E-50F8-4944-9C22-EDCB48F6216F`): XM2, XM3, XM4 e afins.
  - **V2** (`956C7B26-B496-4447-AD7B-3A47900D8C86`): XM5, XM6, CH720N, LinkBuds S e outros. Usa ARQ stop-and-wait com bit alternado.
  - Fonte: README do sony-device-center (https://github.com/marconvcm/sony-device-center).
- Uma mesma opcode muda de sentido entre gerações: `0x22` é POWER OFF no V1 e BATTERY nos modelos novos (mesma fonte). É o maior risco de enviar a geração errada.
- No iOS, o app da Sony usa External Accessory (MFi/iAP2), segundo o autor do tweak Sonyfy (https://www.idownloadblog.com/2021/05/05/sonyfy/). A string de protocolo não foi confirmada **[não verificado]**.
- O XM6 tem modo LE Audio (LC3) que precisa ser ligado pelo app (https://helpguide.sony.net/mdr/2984/v1/en/index.html, https://www.digitaltrends.com/home-theater/how-to-enable-auracast-on-sonys-wh-1000xm6-headphones/). Não achei documentação de um serviço GATT de controle da Sony em modo LE **[não verificado]**.
- Muitos modelos Sony usam chip Airoha e foram afetados pelas falhas do protocolo RACE (CVE-2025-20700/20701/20702). A lista inclui XM4, XM5, XM6, WF-1000XM3/4/5, CH520, CH720N, ULT Wear e outros (https://insinuator.net/2025/06/airoha-bluetooth-security-vulnerabilities/). Isso não autoriza usar RACE: é uma interface de fábrica que lê e grava flash.
- Documentação oficial: nenhuma. Tudo vem de engenharia reversa (ex.: https://github.com/AndreasOlofsson/mdr-protocol).

**Referências abertas:**

| Projeto | Licença | Plataforma | Modelos e recursos | Maturidade |
|---|---|---|---|---|
| Gadgetbridge (https://gadgetbridge.org/gadgets/headphones/sony) | AGPL-3.0 | Android | Bom suporte para XM2, XM3, XM4, WF-1000XM3/XM4, WF-C500/C510/C700N/C710N, ULT900N e LinkBuds. Suporte parcial para XM5, CH720N e LinkBuds S. XM6 e WF-1000XM5 são experimentais: no XM6 funcionam bateria, ambiente e speak-to-chat; faltam EQ, DSEE e toque. | A referência mais completa. Pareia sem o app da Sony. |
| sony-device-center (https://github.com/marconvcm/sony-device-center) | MIT | Win/Linux/macOS (C++20, Qt) | ANC, ambiente 1–20, EQ de 5 bandas mais Clear Bass (10 bandas no XM6), DSEE, bateria, speak-to-chat, auto-off. Verificado no XM5, XM3, WF-1000XM6 e XM4; parcial no XM6. | Inicial. O autor admite que "breadth outran verification", mas há 111 testes de protocolo sem hardware. |
| SonyBridge (https://github.com/AmitRajput-Dev/SonyBridge) | MIT | macOS (outros SOs em andamento) | Comandos V2 completos e V1 só com ANC; EQ gravado no fone; DSEE; bateria precisa no V2 (https://www.soundguys.com/sony-bluetooth-headphone-control-mac-os-160060/) | 2026, ativo |
| mos9527/SonyHeadphonesClient | MIT | Win/Linux/macOS/Web | XM5 e posteriores; os XM3 deixaram de funcionar nesse fork | Ativo, mas sem release estável do V2 (https://github.com/nixos/nixpkgs/issues/507395) |
| Plutoberth/SonyHeadphonesClient (https://github.com/Plutoberth/SonyHeadphonesClient) | MIT | desktop | XM3 completo, XM4 parcial | Arquivado em julho de 2025 |
| BudsLink (https://maniacx.github.io/BudsLink/sony) | GPL-3.0 | Linux (Flatpak) | Sony amplo: bateria, ANC, ambiente, botões, speak-to-chat, auto-off, EQ de 6 ou 10 bandas, DSEE; também cobre Edifier | Ativo |

Para os builds de loja, a base reaproveitável é o código MIT (sony-device-center, SonyBridge, SonyHeadphonesClient). O Gadgetbridge serve só como especificação lida, ou como código nos builds fora de loja.

### 1.2 JBL (app "JBL Headphones"; "JBL Portable" é para caixas de som)

**Famílias prováveis no Brasil:**
- Tune 510BT, 520BT, 720BT, 760NC, 770NC e 670NC; Tune Flex, Tune Buds e Tune Beam.
- Wave Buds, Wave Beam e Wave 200TWS.
- Live 660NC e 770NC; Live Buds 3; Tour One M2; Tour Pro 2 e 3; Endurance Race 2.

**Transporte e protocolo:**
- Pelo menos parte da linha usa chip Airoha e fala **RACE** sobre RFCOMM. No Tune 770NC é o canal 21, com quadro `05 5A <len LE> <opcode LE> <payload>`. O modo de ruído é lido com `0x0901` e definido com `0x0E06` (gist com script Python, sem licença declarada: https://gist.github.com/wielkiborsuk/f46f6792ce9bba167a0736a2cc5ad6ae).
- Os pesquisadores da ERNW confirmaram RACE exposto também via BLE GATT e sem autenticação em chips Airoha, citando o JBL Endurance Race 2 e o Live Buds 3 (https://insinuator.net/2025/06/airoha-bluetooth-security-vulnerabilities/). Esse caminho funcionaria no iOS, mas é exatamente o vetor das CVEs: firmwares corrigidos podem fechá-lo, e usá-lo como recurso de produto é frágil e eticamente discutível.
- O Tune 770NC e o 670NC expõem o Battery Service BLE padrão (`0x180F`), segundo o projeto Hush.
- Documentação oficial: nenhuma. Não achei suporte JBL no Gadgetbridge (https://gadgetbridge.org/gadgets/headphones/) nem no BudsLink.

**Referências abertas:**

| Projeto | Licença | Plataforma | Modelos e recursos | Maturidade |
|---|---|---|---|---|
| Hush (https://github.com/davedumto/Hush) | Apache-2.0 | macOS | Tune 770NC e 670NC: ANC, Ambient e TalkThru via RFCOMM/RACE; bateria via BLE. Allowlist de escrita por modelo; sem comando "Off" capturado. | Novo (nov/2026), mas com um bom modelo de segurança para copiar (§4.5) |
| Gist wielkiborsuk | sem licença (não reutilizável como código) | Linux (Python) | Tune 770NC, modos de ruído | Prova de conceito |
| JBL_Tune_70_NC-Quickshell-Widget (https://github.com/Xeo23/JBL_Tune_70_NC-Quickshell-Widget) | verificar | Linux | 770NC: ANC e power-off | Hobby |

O EQ da JBL (presets e EQ personalizado) não aparece documentado em nenhuma fonte aberta. Seria preciso capturar o tráfego do app oficial **[lacuna]**. Cada linha (Tune, Live, Tour, Wave) pode usar chip e comandos diferentes; o próprio Hush avisa que cada modelo precisa ser verificado no hardware (https://github.com/davedumto/Hush/issues/2).

### 1.3 Edifier (apps "Edifier ConneX" e o antigo "Edifier Connect")

**Famílias prováveis:** W820NB, W820NB Plus e W820NB Double Gold; WH950NB; W830NB; W800BT Plus e W800BT Pro; W600BT; WH700NB; NeoBuds Pro e Pro 2; X3/X5; Stax Spirit S3.

**Transporte:**
- A Edifier usa dois canais, conforme o modelo.
- **SPP/RFCOMM:** serviço `EDF00000-EDFE-DFED-FEDF-EDFEDFEDFEDF`. Quadros começam com `AA` (requisição) e `BB` (resposta). Exemplos: modo normal `AA02C1012187`, ANC `AA02C1022188`, ambiente `AA02C1032189`. Fonte: `doc/KnownCommands/W820NB_Double_Gold.txt` do mEDIFIER.
- **BLE GATT:** serviço proprietário com características `…2-1a48-11e9-ab14-d663bd873d93` (rx/tx com notify) e um UUID especial para o W800K (`Qt/comms/commble.cpp` no mEDIFIER). Por isso o iOS é viável em parte para a Edifier, por CoreBluetooth.
- **EQ paramétrico do W830NB e W820NB:** 6 bandas, ganho `0xA9 + dB×4` (±6 dB), Q `0x95 + Q×14` (0,5–5,0). Fonte: página de teste da Pragmatic Audio (https://www.pragmaticaudio.com/bluetooth/devicePEQTest.html). É um relato de terceiro **[não verificado]**.
- Documentação oficial: nenhuma.

**Referências abertas:**

| Projeto | Licença | Plataforma | Modelos e recursos | Maturidade |
|---|---|---|---|---|
| mEDIFIER (https://github.com/wh201906/mEDIFIER) | MIT | Android e desktop Qt | Testado no W820NB Double Gold e no W200BT Plus; usa RFCOMM e BLE; inclui backup e restauração de configurações e troca de host | Último push em set/2024. O autor avisa: "Sending raw commands to your device might break it." |
| BudsLink | GPL-3.0 | Linux | Lista Edifier, sem detalhar modelos | Ativo |

### 1.4 Padrão de arquitetura a imitar: OpenSCQ30 (Soundcore)

O OpenSCQ30 (https://github.com/Oppzippy/OpenSCQ30) tem núcleo em Rust e frontends para Android, desktop e web, um modelo por dispositivo e um "demo mode". Mas é **GPL-3.0**, então serve como referência de arquitetura, nunca como código copiado para os builds de loja.

## 2. Matriz de viabilidade por plataforma

| Capacidade | iOS/iPadOS | Android | macOS | Windows | Linux |
|---|---|---|---|---|---|
| Canal do fabricante via RFCOMM (Sony MDR, JBL RACE, Edifier SPP) | ❌ Sem API pública de RFCOMM | ✅ `BluetoothSocket` | ✅ `IOBluetooth` (Hush e sony-device-center usam) | ✅ Winsock `AF_BTH` / WinRT `RfcommDeviceService` | ✅ BlueZ (socket RFCOMM ou `Profile1` via D-Bus) |
| External Accessory (iAP2) | ⚠️ Só com o protocolo MFi do fabricante declarado e aprovado; na prática bloqueado | n/a | n/a | n/a | n/a |
| BLE GATT do fabricante (Edifier BLE; RACE via GATT) | ✅ CoreBluetooth, quando o fone anuncia o serviço | ✅ | ✅ | ✅ | ✅ |
| Bateria | ⚠️ Só se o fone expõe BAS `0x180F` em LE (ex.: JBL Tune 770NC). Não há API para a bateria HFP que o iOS mostra. | ⚠️ `getBatteryLevel` não é API pública **[não verificado]**; usar o protocolo do fabricante ou BAS | ✅ Protocolo ou BAS | ✅ Protocolo ou BAS | ✅ BlueZ `org.bluez.Battery1` (HFP/BAS) |
| Saber qual fone está tocando | ✅ `AVAudioSession.currentRoute` (`portName`, tipos A2DP/HFP/LE) | ✅ `AudioDeviceInfo` (`productName`, `TYPE_BLE_HEADSET`) | ✅ CoreAudio e IOBluetooth | ✅ | ✅ PipeWire e BlueZ |
| Codec do lado do telefone (LDAC/AAC/LC3) | ❌ O sistema decide | ❌ Leitura/troca exigem `BLUETOOTH_PRIVILEGED` (só nas opções de desenvolvedor) **[não verificado no detalhe]** | ❌ (o macOS não usa LDAC) | ⚠️ | ⚠️ PipeWire troca codec por configuração |
| Preferência do fone "qualidade vs. conexão" (LDAC) | ❌ | ✅ via MDR (Sony) | ✅ | ✅ | ✅ |
| LE Audio e compartilhamento Auracast | Sistema | Sistema (Android 16, "Audio sharing"); o app só observa | Sistema | Sistema (o Win11 suporta LE Audio, com ressalvas) | BlueZ e PipeWire (experimental) |

**Notas por plataforma:**
- **iOS:**
  - O CoreBluetooth só enxerga dispositivos BLE.
  - O External Accessory exige a string `UISupportedExternalAccessoryProtocols` do fabricante. A Apple não publica lista dessas strings: elas vêm do SDK do fabricante (https://developer.apple.com/forums/thread/61320). A App Review costuma pedir a autorização MFi do fabricante.
  - Conclusão: sem Sony, JBL ou Edifier como parceiros, o iOS fica com BLE, EQ no app e identificação da rota de áudio.
  - O AccessorySetupKit (iOS 18+) facilita parear acessórios BLE, mas não abre o Classic.
- **Android:**
  - Permissão `BLUETOOTH_CONNECT` (API 31+).
  - `createRfcommSocketToServiceRecord(uuid)` com os UUIDs da Sony e da Edifier. Para a JBL é melhor resolver o canal pelo SDP do que fixar o canal 21.
  - O `CompanionDeviceManager` dá associação persistente e presença em segundo plano, sem pedir localização.
  - A Sony aceita só um cliente por vez no socket: o app oficial precisa estar fechado (https://maniacx.github.io/BudsLink/sony).
- **macOS:**
  - IOBluetooth via `objc2` funciona no Tauri.
  - Na Mac App Store é preciso o entitlement `com.apple.security.device.bluetooth`.
- **Windows:** a WinRT `Windows.Devices.Bluetooth.Rfcomm` é a opção mais limpa.
- **Linux:** a crate `bluer` (BlueZ) cobre RFCOMM e GATT; a licença é BSD **[verificar]**. A `btleplug` cobre só BLE nas três plataformas desktop e é BSD-3 **[verificar]**.

## 3. EQ: no app, no sistema e no fone

### 3.1 Três camadas

1. **EQ no motor do Sarau** (Rust, biquads/`fundsp`): sempre possível, em todas as plataformas, mas só para o áudio que o app toca. É o P0.
2. **EQ gravado no fone** via protocolo: a melhor experiência, porque vale em qualquer telefone ou computador e não gasta CPU. Situação por marca:
   - Sony: presets e EQ de 5 ou 10 bandas (V2) gravados no fone pelo SonyBridge e pelo sony-device-center.
   - Edifier: PEQ de 6 bandas no W830NB e W820NB **[não verificado]**.
   - JBL: desconhecido.
   - O EQ do fone é limitado (bandas fixas, ±6–10 dB). Uma curva AutoEq precisa ser *ajustada* às bandas do aparelho, não copiada.
3. **EQ do sistema inteiro:**

| SO | Viabilidade | Caminho | Licença |
|---|---|---|---|
| iOS/iPadOS | ❌ Impossível para terceiros | — | — |
| Android | ⚠️ Frágil | O efeito global na sessão 0 está obsoleto, mas ainda funciona em alguns aparelhos. O caminho real é `DynamicsProcessing` (API 28+) por sessão, que só pega players que transmitem `ACTION_OPEN_AUDIO_EFFECT_CONTROL_SESSION` (https://www.esper.io/blog/android-equalizer-apps-inconsistent, https://developer.android.com/reference/android/media/audiofx/DynamicsProcessing). O Wavelet sofre do mesmo problema. | API da plataforma |
| macOS | ✅ macOS 14.2+ | **Process tap** do Core Audio (`AudioHardwareCreateProcessTap`, mudo enquanto capturado) mais um aggregate device, sem driver. Referência em Rust: eqtune (https://docs.rs/eqtune), MIT OR Apache-2.0. Pede o consentimento de captura de áudio do sistema e gasta bateria. A alternativa com driver é o eqMac (Apache-2.0 segundo a API do GitHub), mas o driver dele deriva do BackgroundMusic (GPL-2.0) **[verificar antes de reutilizar]**. | ok |
| Windows | ⚠️ Delegar | Uma APO própria exige driver assinado. Melhor exportar a curva para o **Equalizer APO** (GPL-2.0, instalado à parte pelo usuário, sem embutir). | GPL fica fora do app |
| Linux | ✅ | Gerar a configuração do **PipeWire filter-chain** (sink virtual com EQ paramétrico) ou do EasyEffects | MIT (PipeWire) |

### 3.2 AutoEq: correção por modelo

- O código do **AutoEq** (https://github.com/jaakkopasanen/AutoEq) é **MIT** (conferido no arquivo LICENSE; push recente em 05/11/2026). As medições vêm de terceiros (oratory1990, crinacle, Rtings, Filk, etc.), e o wiki do projeto deixa claro que os dados são deles. A licença dos *dados* de cada fonte não é uniforme **[não verificado]**.
- O **OPRA** (https://github.com/opra-project/OPRA) importou e limpou os dados do AutoEq. O código é MIT e os dados são **CC BY-SA 4.0**. A CC BY-SA 4.0 proíbe impor medidas técnicas (DRM) que limitem os direitos, o que conflita com o FairPlay se os dados forem *embutidos* no app iOS. Recomendo **não embutir**: baixar os perfis do homelab ou da web em tempo de execução, com atribuição.
- **Cobertura** (contagem no `results/INDEX.md` do AutoEq):
  - Sony: WH-1000XM2–XM6 (16 entradas, incluindo XM6), WF-1000XM3–XM5 (41), WH-CH720N, ULT.
  - JBL: Tune 510BT, 520BT, 660NC, 720BT, 760NC, 770NC, Flex, Buds e Beam 2; Live 460NC, 670NC e 770NC; Tour One M2; Tour Pro 2 e 3.
  - Edifier: W820NB e W820NB Plus (ANC on/off), WH950NB, WH700NB, W260NC, NeoBuds Pro e Pro 2, Stax Spirit S3. Não há W830NB.
- **Fluxo proposto:**
  1. Detectar o modelo pelo nome da rota de áudio ou pelo protocolo.
  2. Mapear para o perfil, respeitando variantes como "(ANC on)".
  3. Aplicar no motor e, se o fone aceitar, ajustar às bandas do aparelho e gravar nele.
  4. Mostrar sempre "preset de correção: fonte X", com opção de desligar.
- O nome Bluetooth pode ter sido renomeado pelo usuário. Por isso o protocolo, quando disponível, é a fonte confiável do modelo.

## 4. Recomendação e arquitetura

### 4.1 Onde fica

Sendo honesto: controlar ANC e equalizar a escuta é coisa de *ouvir*, então o lugar natural é o **Vitrola**. No Sarau, o que interessa de verdade é outra coisa:

- **Latência:** com A2DP fica em 150–300 ms, inviável para tocar ou gravar. LE Audio e GMAP reduzem.
- **Curva de correção para mixar no fone:** uso legítimo do AutoEq em contexto criativo.
- **Aviso de rota e codec.**

**Recomendação:** criar uma biblioteca da suite (`selfstream-headphones`), mostrada no Sarau como área **"Fones"**, como o dono pediu, e reaproveitada no Vitrola sem duplicar código. Se depois pesar, a mesma lib vira um app pequeno separado.

### 4.2 Módulos

```
selfstream-headphones/ (Rust, MIT/AGPL próprio, sem copyleft de terceiros)
  core/      trait HeadphoneDevice, modelo de capacidades, estado, allowlist
  vendors/
    sony_mdr/   framing V1/V2, ARQ, comandos (clean-room a partir das notas)
    jbl_race/   só opcodes de configuração na allowlist (nunca memória/flash)
    edifier/    SPP e BLE (AA/BB)
  transport/ trait Transport { open, send, recv } — implementado fora do Rust
  eq/        biquads, ajuste de curva AutoEq para N bandas do aparelho
  catalog/   modelos → UUID, geração, capacidades verificadas, firmware testado
```

- **`HeadphoneDevice`:**
  - `identify() -> Model+Fw`
  - `capabilities()` (lista declarativa: AncModes, AmbientLevel, Eq{bands, range}, Battery, Codec, Multipoint, Touch, AutoOff, Dsee, SpeakToChat, Spatial)
  - `get(Setting)`, `set(Setting)` (confirmado só pelo evento de status, como faz o Hush), `subscribe()`
- **Transporte nativo** (o protocolo fica em Rust; só os bytes cruzam a ponte):
  - Android: módulo Expo em Kotlin com `BluetoothSocket` e GATT, mais `CompanionDeviceManager`.
  - iOS: módulo Expo em Swift só com CoreBluetooth (GATT) e `AVAudioSession` para a rota. Não usar EA.
  - Desktop/Tauri: Rust direto (`objc2` + IOBluetooth no macOS, WinRT no Windows, `bluer` no Linux).
- **EQ:** um único `EqCurve` alimenta o motor (§3.1), o exportador de sistema (Equalizer APO/PipeWire) e o gravador no fone.

### 4.3 Fases

| Fase | Entrega | Plataformas |
|---|---|---|
| **P0** | EQ no motor com presets e AutoEq baixado; detecção do fone pela rota; aviso de latência Bluetooth no Sarau | todas |
| **P1** | Sony V2 e V1 **somente leitura** primeiro (bateria, modo, EQ atual), depois escrita de ANC, ambiente e preset de EQ nos modelos do dono | Android, macOS, Linux, Windows |
| **P1** | Edifier (modelo do dono) via SPP; via BLE também no iOS, se o modelo expuser o serviço | Android, desktop, iOS (BLE) |
| **P2** | JBL: modos de ruído do Tune 770NC/670NC (RACE com allowlist); bateria BAS no iOS; EQ só depois de capturar o tráfego do app oficial | Android, desktop |
| **P2** | EQ de sistema: process tap no macOS, export para PipeWire e Equalizer APO | desktop |
| Fora | Firmware OTA, factory reset, comandos RACE de memória, iOS via EA | — |

### 4.4 Licenças

- **Gadgetbridge (AGPL-3.0, vários titulares):** como o copyright não é do dono, a permissão adicional da AGPL §7 que ele pode dar para o próprio código não cobre esse trecho. Usar o Gadgetbridge apenas como **especificação lida**, registrando notas de protocolo (opcodes, layouts) em `docs/creative/headphones-protocol-notes.md` com a fonte e reescrevendo o código. Código copiado só em build fora de loja (F-Droid ou desktop AGPL puro), e mesmo assim não recomendo, para manter uma base única.
- **MIT/Apache** (sony-device-center, SonyBridge, SonyHeadphonesClient, mEDIFIER, Hush): podem ser portados com aviso de copyright em `THIRD_PARTY_NOTICES`.
- **GPL** (OpenSCQ30, BudsLink, Equalizer APO, BackgroundMusic): sem código no app.
- Fatos de protocolo (UUIDs, bytes) não são protegidos por copyright; a expressão do código é. Mesmo assim, registrar a origem de cada fato.
- **ToS:** a engenharia reversa para interoperabilidade é amparada na UE (Dir. 2009/24/CE, art. 6) e geralmente tolerada. Os termos dos apps dos fabricantes costumam proibi-la, mas não usamos os apps deles nos builds. Não usar marcas nem logos de Sony, JBL ou Edifier além do uso nominativo ("compatível com Sony WH-1000XM5"). Para publicar nas lojas, convém uma revisão jurídica **[não verificado]**.

### 4.5 Riscos e testes seguros

- **Bricking:** nunca enviar firmware, factory reset, nem opcodes RACE de memória ou flash. Escrever só com **allowlist por modelo e faixa de firmware** e só quadros capturados do app oficial. Copiar o modelo do Hush: sem perfil verificado, nada é escrito.
- **Firmware novo quebra o protocolo:** guardar a versão de firmware testada no catálogo. Com firmware desconhecido, ler normalmente e pedir confirmação explícita antes de escrever.
- **Erro de geração Sony:** o opcode `0x22` significa POWER OFF no V1 e BATTERY no V2, então a geração tem que ser detectada pelo UUID de serviço, nunca adivinhada.
- **Conflito de socket:** com o app oficial aberto, a conexão falha. Mostrar um estado claro na UI.
- **Como testar:**
  1. Ligar o "HCI snoop log" do Android, usar o app oficial e abrir o log no Wireshark. No macOS, o PacketLogger.
  2. Mudar um único ajuste por vez e anotar os quadros.
  3. Testes de protocolo sem hardware com fixtures gravadas (o sony-device-center tem 111).
  4. Um "modo demo" com dispositivo simulado para a UI.
  5. Testar só no fone do dono, com a bateria cheia, e sempre com o app oficial instalado para recuperação.

## 5. Perguntas para o dono

1. **Modelos exatos.** Onde achar o nome:
   - etiqueta dentro da haste ou do estojo;
   - nome em Ajustes > Bluetooth;
   - tela "Sobre" no app oficial (mostra modelo e firmware);
   - no Mac: `system_profiler SPBluetoothDataType` (nome, Vendor/Product ID, firmware).
   Mande também a versão de firmware de cada um.
2. Com que aparelhos usa cada fone: iPhone, iPad, qual Android, Mac, Linux ou Windows? Isso decide se o P1 vale a pena (sem Android ou desktop, o ganho real fica no EQ do app e no que houver de BLE).
3. Prioridades: ANC e ambiente; EQ no fone; AutoEq; bateria; LDAC/qualidade; multipoint; toques; auto-off.
4. Aceita a área "Fones" morando numa lib compartilhada com o Vitrola, ou quer só no Sarau?
5. Quer usar o fone para *produzir* (monitorar ou gravar)? Se sim, a latência e o modo LE Audio entram no P0.
6. Aceita builds de loja com menos recursos que os builds de desktop e Android sideload?
7. Usa hoje o Sound Connect, o JBL Headphones ou o ConneX? Os testes precisam deles para capturar tráfego e recuperar o fone.
