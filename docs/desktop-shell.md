# Desktop da Suite — shell compartilhado

Status (2026-11-27): plano aprovado com as recomendações da §11, exceto a assinatura local no macOS (o piloto usa ad hoc). Etapa 2 implementada. Piloto (etapa 3) feito: Nota Bene e Revela Photos pareados e reabertos no Mac (`/Applications/SelfStream Hub/`) e no homelab (AppImage na pasta GNOME "SelfStream Hub"). Os launchers dos web apps do Chrome no homelab foram movidos para `~/.local/share/applications/.selfstream-replaced/`.

Notas do piloto:
- Toda navegação iniciada pelo shell passa por `/__shell/boot?next=…`: um app aberto pelo próprio link de pareamento navega antes de a primeira página receber o cookie.
- O Revela roda em Docker (`fototeca-hub`); rotas admin "só loopback" precisam ser chamadas de dentro do contêiner (`docker exec fototeca-hub curl …`).
- O GNOME 50 bloqueia captura de tela via D-Bus fora da sessão; no homelab a verificação é por estado (`pairing.json`, conexões no gateway).

## 1. Objetivo

Trocar os web apps de Safari/Chrome por apps desktop de verdade (macOS → Linux → Windows) para Lobby, Lume Books, Revela Photos, Matinê, Baú Drive, Nota Bene, Folio, Almanaque e um cliente novo do Engine Room. Requisitos:

- UI web de cada app empacotada no binário, sem carregar URL remota.
- Pareamento v2 ([pairing-protocol.md](pairing-protocol.md)) com token por aparelho no cofre do sistema.
- Deep link `<slug>://`, ícone do Icon Composer, bandeja, autostart, notificações e atualização assinada.
- Código comum escrito uma vez; cada app traz só configuração e, quando compensa, um módulo nativo.

Por que sair dos web apps: no Safari o ícone fica preso à assinatura do Safari, os dados ficam presos ao UUID do web app (recriar perde o pareamento) e não há deep link. No Chrome (`--app=` no homelab) a URL pessoal da tailnet fica no `.desktop` e o pareamento vive no perfil do navegador.

## 2. Estado atual

Levantamento de 2026-11-27 (todos os repositórios em `main`, limpos):

| App | UI web | Servidor | Autenticação da web | CORS do servidor | Scheme hoje |
|---|---|---|---|---|---|
| Lobby (`apps/nucleo`) | `web/` Vite+React → `web/dist` | Go | Bearer em `localStorage`, pairing v2 | só `localhost`/`127.0.0.1` | `nucleo` |
| Lume Books (`apps/biblioteca`) | raiz Vite+React → `dist/` | Go (`server-go`) | cookie `HttpOnly; SameSite=Strict`; pairing troca Bearer por cookie em `POST /v1/pair/session` | nenhum; KOSync recusa `Origin` alheio | — |
| Revela Photos (`apps/fototeca`) | `web/` → `web/dist`, service worker | Rust (axum) | Bearer em `localStorage`, pairing v2 | espelha a origem | `fototeca` |
| Matinê (`apps/cinemateca`) | `web/` + hls.js → `web/dist` | Go | Bearer em `localStorage`; mídia e WebSocket com `?token=` | `*` | `cinemateca` |
| Baú Drive (`apps/arquivoteca`) | `web/` → `web/dist`, service worker | Rust (axum) | Bearer em `localStorage`, pairing v2; upload retomável `/v1/uploads` | espelha a origem | `arquivoteca` |
| Nota Bene (`apps/caderno`) | `web/` → `web/dist`, service worker | Go | Bearer em `localStorage`; web sem fluxo QR (só URL+token manual), servidor tem as rotas de claim | espelha a origem | `caderno` |
| Folio (`apps/hemeroteca`) | `web/` → `web/dist`, service worker | Go | Bearer em `localStorage`, pairing v2 com `fp` | espelha a origem (GET/HEAD/POST) | `hemeroteca` |
| Almanaque (`apps/agenda`) | `web/` → `web/dist`, service worker | Go | Bearer em `localStorage`, pairing v2 | `*` | `agenda` |
| Engine Room (`apps/homelab`) | **não existe UI web do cliente** (só `dashboard/site` estático e o app Expo) | Rust `homelab-agentd` (:7420) | token estático, **sem pairing v2**, **sem** `suite-service.json` | `*` | — |

Pontos que mudam o desenho:

- Todas as UIs, menos a do Lume Books, já aceitam URL base vazia (mesma origem) e mandam `Authorization: Bearer`. Nenhuma importa `@selfstream/kit`; cada uma tem seu cliente de pareamento.
- Os schemes em uso são os nomes antigos (`caderno://`, `fototeca://`…), não os slugs canônicos de [store-and-cicd.md](store-and-cicd.md). O shell registra o canônico e o antigo como alias.
- `packages/kit-rs` tem só o lado servidor do pairing (cripto, rotas, classificação TLS, `verify_lan_certificate_fingerprint`). Falta um cliente HTTP de pairing e o acesso ao cofre.
- Desktops Tauri existentes: Dita e Enxame empacotam a UI localmente, guardam o token em JSON com `0600` (sem Keychain), não têm deep-link nem updater, e o ícone é o conjunto legado do `tauri icon`.
- Repositórios: só `biblioteca` e `homelab` têm remoto no GitHub. Os demais existem apenas no espelho do homelab, então os workflows em `.github/` não rodam hoje.

## 3. Alternativas

| Critério | **Tauri 2, shell compartilhado** (proposto) | Electron | Nativo por sistema (SwiftUI/AppKit + GTK4 + WinUI) | Wails (Go + webview) | Manter PWA/`--app` |
|---|---|---|---|---|---|
| Reuso da UI web existente | total | total | nenhum, reescrever 9 UIs × 3 sistemas | total | total |
| Linguagem do processo nativo | Rust (direção da Suite) | Node | Swift / C / C# | Go (direção da Suite) | — |
| Tamanho típico | 8–15 MB | 90–150 MB | 3–10 MB | 8–15 MB | 0 |
| Motor web | WKWebView / WebKitGTK / WebView2 | Chromium embutido, igual nos 3 | — | igual ao Tauri | Safari / Chrome |
| Vídeo no Linux | fraco (GStreamer), ver §7 | bom | bom (libmpv/GStreamer direto) | igual ao Tauri | bom no Chrome |
| Cofre de token, deep link, updater, bandeja | plugins oficiais + crate `keyring` | maduro | por plataforma | parcial, sem updater oficial | não |
| Já usado na Suite | Dita Desktop, Enxame | não | Vitrola, Muro, Sarau | não | sim |

**Recomendação: Tauri 2.** Reaproveita as UIs, mantém o processo nativo em Rust, já tem dois apps em produção na Suite e o updater assinado é oficial. Wails seria a opção Go, mas sem updater, deep link e plugins de cofre oficiais, que teríamos de escrever. Electron resolve vídeo no Linux à custa de ~100 MB por app × 9 e de um runtime Node. Nativo por sistema só compensa onde já existe (Vitrola, Muro, Sarau) ou para módulos pontuais.

O ponto fraco do Tauri é o WebKitGTK no Linux (§7). A resposta é tirar mídia pesada da webview (Matinê com libmpv), não trocar de motor.

## 4. Arquitetura

```
packages/kit-rs/src/pairing/client.rs   cliente Pairing v2 (feature `client`): claim, polling, ack, verify, TLS por rota com pinagem `fp`
packages/desktop-shell/                 crate `selfstream-desktop`
  src/lib.rs                            run(AppSpec, generate_context!()): janela, deep link, bandeja, autostart, plugins
  src/core.rs                           sessão: servidor pareado, token, rota ativa, fluxo de pareamento (sem tipos do Tauri)
  src/gateway.rs                        HTTP em loopback: UI embutida + proxy autenticado + /__shell/*
  src/vault.rs                          token no Keychain / Secret Service / Credential Manager (crate keyring)
  src/updater.rs                        feed derivado das rotas pareadas, checagem em segundo plano
  assets/pair.html                      tela de pareamento + "Avançado"
  updater.key.pub                       chave pública do updater (fonte única: shell e bundler)
apps/<pasta>/desktop/src-tauri/         Cargo.toml, tauri.conf.json, Info.plist, src/main.rs (~15 linhas), icons/
```

A UI continua sendo a do app (`web/dist`, embutida pelo `frontendDist` do Tauri e servida pelo gateway). `main.rs` do Nota Bene:

```rust
fn main() {
    selfstream_desktop::run(
        selfstream_desktop::AppSpec {
            slug: "nota-bene",
            legacy_scheme: Some("caderno"),
            display_name: "Nota Bene",
            gateway_port: 48530, // 40000 + 8530
            api_prefixes: &["/v1/"],
            background: true,
        },
        tauri::generate_context!(),
    );
}
```

Rotas do shell no gateway (todas exigem o cookie da sessão): `GET /__shell/session` (detecção pela UI), `GET /__shell/pair`, `GET /__shell/api/state`, `POST /__shell/api/{pair,manual,unpair,notify}`. Não há IPC do Tauri exposto à página. WebSocket ainda não passa pelo proxy (responde 501): necessário só para a watch party do Matinê.

### 4.1 Gateway em loopback

A webview carrega `http://127.0.0.1:<porta>/`, servido por um servidor HTTP pequeno dentro do shell:

- caminhos da UI → arquivos da `web/dist` embutidos no binário;
- prefixos da API (`/v1/`, mídia, SSE, WebSocket) → proxy com streaming até o servidor pareado, com `Authorization: Bearer <token>` injetado pelo Rust.

Por que gateway e não `tauri://` + `fetch` direto ao servidor:

| Problema | `tauri://` + fetch direto | Gateway em loopback |
|---|---|---|
| UI usa caminhos relativos (`/v1/...`) | precisa mudar a UI para URL base absoluta | funciona sem mudança |
| CORS | cada servidor precisa liberar `tauri://localhost` / `http://tauri.localhost` | mesma origem, nada muda no servidor |
| Rota LAN com `fp` (certificado autoassinado) | a webview não aceita pinagem | o Rust valida `fp` (rustls com verificador próprio) |
| Token | exposto ao JS | só no Rust; o JS nunca vê |
| SSE, WebSocket, `Range` de vídeo | ok | ok (proxy com streaming) |
| `<video>` no WebKitGTK | GStreamer não lê `tauri://`/`asset://` de forma confiável | HTTP comum, GStreamer lê |

Custos e defesas:

- Porta fixa por app (`40000 + porta Tailnet`, ex.: Nota Bene 8530 → 48530) para a origem ser estável e o `localStorage`/IndexedDB sobreviver entre aberturas. Registrar a faixa `48460–48649` em [ports-and-routes.md](ports-and-routes.md) como "loopback do desktop, só no cliente". Se a porta estiver ocupada, o shell mostra erro claro em vez de trocar de porta.
- Bind só em `127.0.0.1`; recusa `Host` diferente de `127.0.0.1:<porta>` (contra DNS rebinding).
- Segredo por execução: a primeira navegação recebe um cookie `HttpOnly; SameSite=Strict` aleatório; o proxy recusa requisições sem ele. Outro processo local ou aba do navegador não consegue usar o token.
- IPC do Tauri liberado só para essa origem (`capabilities` com `remote.urls: ["http://127.0.0.1:<porta>/*"]`) e só para os comandos do shell.

### 4.2 Pareamento e sessão

1. Primeira abertura sem token: o shell mostra a própria tela de pareamento (HTML do shell, não do app). Botão principal **Colar link / abrir QR**, lista de servidores achados na malha (via `kit-rs::discovery` + `suite-service.json`) e **Avançado** recolhido (URL manual, `fp`, token manual, diagnóstico).
2. Link `nota-bene://pair?v=2&...` (QR lido no celular e aberto no Mac, ou clique no Lobby) chega pelo plugin deep-link. O shell faz claim, confere o código `625877`-compatível localmente, mostra o código de 6 dígitos e faz polling até aprovar.
3. Token gravado no cofre do sistema (serviço `org.selfstream.<slug>`, conta = `deviceId`), depois `ack`. Rotas (`url[]`, `fp`) gravadas em `config.json` no diretório de dados do app; não são segredo.
4. Escolha de rota a cada abertura, na ordem do protocolo: Mesh HTTPS → LAN com `fp` → URL própria. Falha de rede mostra estado offline do shell; `401` volta à tela de pareamento com o motivo.

Evolução prevista: quando o Lobby emitir concessões por app ([app-server-unificado.md](app-server-unificado.md), `POST /v1/client/app-grants/redeem`), o shell ganha um segundo provedor de credencial ("Entrar com o Lobby") sem mudar os apps. O `vault.rs` já guarda o vínculo por app e instalação.

**Como a UI existente convive com o gateway.** O gateway é quem fala com o servidor:

- Substitui qualquer `Authorization` vinda da webview pelo token real e reescreve `?token=` (mídia e WebSocket do Matinê).
- Mantém o próprio cookie jar para servidores de sessão por cookie (Lume Books): abre a sessão com `POST /v1/pair/session` e remove `Set-Cookie` das respostas à webview.
- Reescreve `Origin`/`Referer` para a origem do servidor (o KOSync do Lume Books recusa origem alheia).

Cada UI ganha só um adaptador pequeno: ao iniciar, `GET /__shell/session`. Se responder, a UI considera-se pareada com URL base vazia e token fictício, e esconde a própria tela de pareamento (o shell cuida disso). Fora do desktop a chamada dá 404 e nada muda. É uma mudança de ~20 linhas por app, sem efeito no PWA.

O cliente HTTP de pairing (claim, polling, ack, `GET /v1/pair`) vai para `packages/kit-rs` como feature `client`, ao lado do servidor que já está lá, para o Dita e o Enxame poderem usá-lo também. O shell só usa.

### 4.3 Recursos comuns

| Recurso | Implementação |
|---|---|
| Deep link `<slug>://` | `tauri-plugin-deep-link` + `tauri-plugin-single-instance` (feature `deep-link`). macOS pelo `Info.plist`; Linux pelo `.desktop` (`MimeType=x-scheme-handler/<slug>`); Windows pelo registro do instalador. |
| Ícone | `scripts/suite-icons.sh appicon <slug>` gera `Assets.car` + `AppIcon.icns`; o bundle copia ambos para `Contents/Resources` e o `Info.plist` define `CFBundleIconName=AppIcon`. `rounded` gera o PNG do Linux; `.ico` do Windows a partir do mestre. Isso corrige a moldura de ícone legado do macOS 27 também no Dita e no Enxame quando migrarem para o shell. |
| Bandeja, autostart | `tray-icon` do Tauri e `tauri-plugin-autostart`, desligados por padrão; cada app liga o que usa (Almanaque e Nota Bene sim). |
| Notificações | `tauri-plugin-notification`, exposto à UI por um comando do shell; no Linux via portal/libnotify. |
| Janela | tamanho e posição lembrados, menu nativo mínimo (Sobre, Atualizar, Sair do pareamento). |
| Sobre & Licenças | página do shell com AGPL-3.0-or-later e `THIRD-PARTY-NOTICES`. |

## 5. Assinatura e Keychain no macOS

Verificado nesta máquina: **0 identidades de assinatura** (`security find-identity -v -p codesigning`). Hoje tudo é ad hoc.

Consequências do ad hoc:

- O requisito designado de um app ad hoc é o próprio cdhash. Cada build ou atualização vira "outro app" para o Keychain, que pede a senha do login de novo (o mesmo problema do Vitrola para Mac).
- Gatekeeper bloqueia o primeiro uso de um app baixado com quarentena. O updater do Tauri baixa sem marcar quarentena, então o problema aparece na instalação inicial por download, não na atualização (confirmar no piloto).

Opções:

| Opção | Custo | Keychain entre atualizações | Distribuição pública |
|---|---|---|---|
| A. Ad hoc (hoje) | 0 | pede senha a cada versão | não |
| B. Certificado de assinatura autoassinado local ("SelfStream Local Signing" no Keychain) | 0 | estável: o requisito vira `certificate leaf = H"…"` | não (só máquinas do dono) |
| C. Apple Developer ID + notarização | US$ 99/ano | estável (Team ID) | sim, sem aviso do Gatekeeper |

**Recomendação:** B para o piloto (resolve o prompt do Keychain sem custo) e C antes de qualquer distribuição pública ou instalação em máquinas de terceiros. O shell não depende da escolha: a identidade entra por variável de ambiente no build.

Linux: Secret Service (GNOME Keyring) já destravado na sessão; sem assinatura de código. Windows: Credential Manager; MSI sem Authenticode mostra SmartScreen, aceitável até a fase pública.

## 6. Atualizações (OTA)

- Assinatura: chave minisign do updater do Tauri, **uma por Suite** (pubkey embutida no crate do shell). Perder a chave privada impede atualizar todos os apps instalados; guardar em dois lugares offline e no segredo do CI.
- Artefatos por app e versão: `.app.tar.gz` (macOS universal), `.AppImage` (Linux), `-setup.exe`/`.msi` (Windows), cada um com `.sig`, e um `latest.json` no formato estático do Tauri.
- Linux: o updater do Tauri só atualiza AppImage. O `.deb` existe para instalação via apt/manual e é atualizado pelo gerenciador de pacotes, não pelo app.
- Feed com dois endpoints, avaliados em ordem:
  1. **Espelho no homelab, servido pelo Lobby:** `GET /v1/desktop/updates/<slug>/<target>/<arch>/<versão-atual>` responde `204` (sem atualização) ou o JSON do Tauri, lendo `SUITE_DATA_ROOT/lobby/desktop-updates/<slug>/<canal>/`. Funciona sem internet e na Tailnet.
  2. **GitHub Releases** (`…/releases/latest/download/latest.json`) quando os repositórios forem públicos.
- Os endpoints **não** são fixos no binário (regra de zero hardcoding pessoal): o shell monta a lista em tempo de execução com `UpdaterBuilder::endpoints()`, a partir do link do Lobby que o servidor pareado declara em `suite-service.json` (`links.lobby`) ou que a descoberta encontra. O transporte é indiferente; a assinatura minisign é o que protege.
- Canais `stable` e `beta` por diretório; o app verifica ao abrir e a cada 6 h, baixa em segundo plano e aplica com confirmação.
- Publicação no espelho: o job de release copia os artefatos para o homelab (`rsync` para `desktop-updates/`) e o Lobby passa a responder a versão nova.

## 7. Limites do WebKitGTK (Linux)

Homelab verificado: Ubuntu 26.04.1, GNOME 50, `libwebkit2gtk-4.1-0` 2.52.6, GStreamer 1.28 com `plugins-good` e `ugly`; **sem `gstreamer1.0-libav` nem `plugins-bad`**.

| Limite | Efeito | Resposta |
|---|---|---|
| Codecs via GStreamer do sistema | H.264/AAC não tocam sem `gstreamer1.0-libav`; HEVC/AV1 dependem de VA-API | `.deb` declara `Recommends: gstreamer1.0-libav, gstreamer1.0-plugins-bad`; Matinê usa libmpv |
| MSE/hls.js | funciona, mas com menos formatos e mais CPU que o Chrome | Revela usa HLS leve; Matinê sai da webview |
| Renderização DMA-BUF com NVIDIA | tela branca ou travamentos em alguns drivers | shell aplica `WEBKIT_DISABLE_DMABUF_RENDERER=1` só quando detecta NVIDIA proprietário |
| Notificações da Web API, WebRTC | não confiáveis | notificações pelo plugin nativo; watch party do Matinê sem WebRTC na webview |
| Diferenças de CSS/JS frente ao Chrome | bugs só no Linux | teste visual do piloto também no homelab |

## 8. Módulos nativos (só onde compensa)

| App | Módulo | Por quê | Fase |
|---|---|---|---|
| Nota Bene | captura rápida global (atalho → janela pequena → `POST` nota) | é o motivo de ter app desktop | piloto |
| Revela Photos | importar pasta (watcher + upload retomável); depois Fotos do macOS (PhotoKit) | upload de pasta grande pela webview é lento e não retoma | piloto (pasta); Fotos depois |
| Baú Drive | pasta sincronizada | sync de verdade exige acesso ao sistema de arquivos | 3 |
| Matinê | player libmpv (janela nativa) + downloads offline | WebKitGTK fraco para vídeo; legendas, HDR, áudio multicanal | 3 |
| Almanaque | lembretes do sistema mesmo com a janela fechada | notificação agendada exige processo vivo | 3 |
| Engine Room | bandeja com estado dos nós, WoL | app de infraestrutura | 3 |
| Lobby, Lume Books, Folio | nenhum no início | UI web basta | 3 |

Cada módulo entra no shell quando o primeiro app precisar dele, como feature do crate, para o app que não o usa não carregar o código.

## 9. Build e CI

Restrições reais: o crate do shell vive no repositório da Suite (`packages/`), cada app é outro repositório, e a maioria dos repositórios não está no GitHub. Logo, o build sempre roda a partir de um checkout do workspace `suite/` com os apps dentro, e o `Cargo.toml` de cada app aponta para o shell por caminho (`path = "../../../../packages/desktop-shell"`).

Um ponto de entrada só, usado localmente e pelo CI:

```
scripts/desktop-build.sh <pasta> [--bundles a,b] [--install] [--publish <host:dir>]
```

1. `npm ci` se faltar; o build da UI roda pelo `beforeBuildCommand` do `tauri.conf.json`.
2. Ícones: `scripts/suite-icons.sh desktop <slug> apps/<pasta>/desktop/src-tauri/icons` roda uma vez no Mac (`actool`) e os arquivos ficam versionados no repositório do app.
3. `cargo tauri build` (ou `npx @tauri-apps/cli@2` onde o CLI não está instalado). Identidade de assinatura por `APPLE_SIGNING_IDENTITY` (padrão ad hoc `-`). Chave do updater em `~/.config/selfstream/desktop/updater.key` (+ `.password`, ambos `0600`, no Mac e no homelab); a pública vem de `packages/desktop-shell/updater.key.pub`.
4. `--install`: macOS em `/Applications/SelfStream Hub/`; Linux em `~/Applications/SelfStream Hub/<App>.AppImage` + `~/.local/share/applications/selfstream-<slug>.desktop` na pasta GNOME `SelfStream`.
5. `--publish`: copia o artefato, o `.sig` e um `latest-<os>.json` para `<dir>/<slug>/stable/`. O Lobby escolhe a versão mais nova por plataforma e devolve URLs absolutas para `/v1/desktop/updates/<slug>/files/<arquivo>`.

Matriz:

| Alvo | Onde roda agora | Onde roda quando os repositórios forem públicos | Saída |
|---|---|---|---|
| macOS arm64 (universal quando houver Mac Intel a atender) | este Mac | GitHub `macos-15` | `.app` → `/Applications/SelfStream Hub/`, `.app.tar.gz` + `.sig`, `.dmg` |
| Linux x86_64 | homelab por SSH (Ubuntu 26.04) | GitHub `ubuntu-24.04` | `.AppImage` + `.sig`, `.deb` |
| Linux arm64 (RPi) | opcional, depois | `ubuntu-24.04-arm` | `.AppImage`, `.deb` |
| Windows x86_64 | fase 5 | `windows-latest` | NSIS `-setup.exe` + `.sig`, `.msi` |

Os builds de Linux rodam numa cópia em `~/.cache/selfstream-desktop-build/suite` no homelab (rsync do Mac, sem mexer nos checkouts do `dev-sync`). `packages/suite-kit/ci-templates/release-desktop.yml` só passa a chamar o script quando os repositórios estiverem no GitHub com o shell acessível; antes disso o workflow não teria o `packages/desktop-shell`. Testes: `cargo test --all-features` em `packages/kit-rs`, `cargo test` em `packages/desktop-shell`, `go test ./...` no Lobby.

## 10. Etapas

1. **Este plano** — aprovação do dono.
2. **Shell + build macOS e Linux:** crate `packages/desktop-shell`, gateway, pareamento, cofre, deep link, ícone, updater com feed do Lobby, workflow reutilizável, testes (vetor `625877`, gateway recusando `Host`/cookie errados, proxy com `Range` e SSE).
3. **Piloto:** Nota Bene (leve) e Revela Photos (médio).
   - Mac: instalar em `/Applications/SelfStream Hub/`, parear, usar por alguns dias.
   - Homelab: `.deb` ou AppImage + `.desktop` `selfstream-<slug>.desktop` na pasta GNOME **SelfStream Hub** (`app-folders/folders/SelfStream`).
   - Só depois de pareamento e reabertura funcionarem: remover o web app do Safari/Chrome correspondente.
4. **Demais apps**, do mais leve ao mais pesado: Folio, Lume Books, Almanaque, Lobby, Engine Room, Baú Drive, Matinê.
5. **Windows**, depois que macOS e Linux estiverem estáveis.

Engine Room é o único caso sem base: não há UI web de cliente nem pairing v2 no `homelab-agentd`. Antes do desktop dele, o agente precisa de pairing v2 e `suite-service.json`, e de uma UI web nova. Isso fica como trabalho próprio na etapa 4.

## 11. Decisões para o dono

1. **Tauri 2 com shell compartilhado e gateway em loopback** (§3–4), em vez de Electron, nativo por sistema ou Wails.
2. **Assinatura no macOS:** certificado local autoassinado já no piloto (recomendado, grátis), e Developer ID + notarização (US$ 99/ano) só antes de distribuir publicamente. Ou comprar o Developer ID agora.
3. **Onde rodam os builds:** Mac + homelab por script até os repositórios irem para o GitHub (recomendado), ou publicar os repositórios dos apps no GitHub já agora para usar Actions.
4. **Feed de atualização:** espelho servido pelo Lobby (`/v1/desktop/updates/...`) como primário. Isso adiciona uma rota ao Lobby Go.
5. **Chave do updater:** uma chave minisign para toda a Suite (recomendado) ou uma por app.
6. **Linux:** AppImage (atualiza sozinho) como formato principal no homelab, com `.deb` como alternativa sem auto-update.

Achado paralelo, fora do escopo: `apps/homelab/compose/docker-compose.yml` tem um `SECRET_ENCRYPTION_KEY` em texto claro versionado.
