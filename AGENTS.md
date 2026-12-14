# Regras do Workspace — SelfStream Hub (Tailscale & Homelab)

Vale para qualquer agente (Antigravity, Codex, Claude, OpenCode, subagentes e threads delegadas) que trabalhe neste workspace ou em qualquer app da suite.

## 1. Visão geral e mapa de projetos (12 Apps + Portal)

Este workspace agrupa todos os apps proprietários e open source do **SelfStream Hub** integrado à **Tailscale** e ao **SelfStream HomeLab**, seguindo o mesmo padrão de organização multi-repositório do workspace `FieldPRO`.

| App | Slug (`app` / scheme / bundle) | Pasta em `suite/apps/` | Repositório / Origem | Função | Portas Tailscale Serve |
|---|---|---|---|---|---|
| **Lobby** *(ex-Núcleo)* | `lobby` (`org.selfstream.lobby`) | `apps/lobby` | `BarretoDiego/lobby` (submódulo em `apps/lobby`) | Hub central, Pareamento Único (SSO da Suite), descoberta na Tailnet e gestão de convites de amigos | `8510` |
| **Lume Books** *(ex-Biblioteca)* | `lume-books` (`org.selfstream.lume-books`) | `apps/lume-books` | `BarretoDiego/lume-books` (submódulo em `apps/lume-books`; symlink legado em `personal/biblioteca`) | Catálogo de livros, EPUB, audiobooks (Kokoro), leitura offline e KOSync | `8500–8502` |
| **Vitrola** *(ex-Discoteca)* | `vitrola` (`org.selfstream.vitrola`) | `apps/vitrola` | `BarretoDiego/vitrola` (submódulo em `apps/vitrola`) | Música lossless (Navidrome/OpenSubsonic), podcasts, rádio, web + mobile + macOS | `8470–8475` |
| **Dita Keyboard** *(ex-Dita)* | `dita` (`org.selfstream.dita`) | `apps/dita` | `BarretoDiego/dita` *(submódulo em `apps/dita`; symlink legado em `open-source/voice-keyboard`)* | Teclado Android com ditado por voz, reescrita, figurinhas, busca e clipboard da rede | `8460` |
| **Revela Photos** *(ex-Fototeca)* | `revela-photos` (`org.selfstream.revela-photos`) | `apps/revela-photos` | `BarretoDiego/revela-photos` (submódulo em `apps/revela-photos`) | Google Photos privado: sync automático de devices → homelab, streaming leve e redundância → Google Photos | `8480–8482` |
| **Matinê** *(ex-Cinemateca)* | `matine` (`org.selfstream.matine`) | `apps/matine` | `BarretoDiego/matine` (submódulo em `apps/matine`) | Cinema privado (anti-Netflix): mostras curadas, sala de projeção adaptativa, caderno de cinema e watch party | `8490–8492` |
| **Baú Drive** *(ex-Arquivoteca)* | `bau-drive` (`org.selfstream.bau-drive`) | `apps/bau-drive` | `BarretoDiego/bau-drive` (submódulo em `apps/bau-drive`) | Nuvem privada de arquivos e documentos (Drive + Paperless): deduplicação SHA-256, OCR full-text e redundância externa | `8520–8522` |
| **Nota Bene** *(ex-Caderno)* | `nota-bene` (`org.selfstream.nota-bene`) | `apps/nota-bene` | `BarretoDiego/nota-bene` (submódulo em `apps/nota-bene`) | Notas, tarefas e segundo cérebro local-first em Markdown + SQLite FTS5, captura por voz (Dita Keyboard) e Q&A via Ollama | `8530–8532` |
| **Folio** *(ex-Hemeroteca)* | `folio` (`org.selfstream.folio`) | `apps/folio` | `BarretoDiego/folio` (submódulo em `apps/folio`) | Read-it-later, RSS, newsletters e vídeos offline (`yt-dlp`), com pontes para Lume Books (EPUB) e Matinê | `8540–8542` |
| **Almanaque** *(ex-Agenda)* | `almanaque` (`org.selfstream.almanaque`) | `apps/almanaque` | `BarretoDiego/almanaque` (submódulo em `apps/almanaque`) | Calendário e contatos privados com compatibilidade nativa CalDAV/CardDAV (iOS/macOS/DAVx⁵) e agendas compartilhadas | `8550–8552` |
| **Engine Room** *(ex-HomeLab)* | `engine-room` (`org.selfstream.engine-room`) | `apps/engine-room` | `BarretoDiego/engine-room` *(submódulo em `apps/engine-room`; symlink legado em `personal/homelab`)* | Painel e agente Rust dos nós Tailscale/Headscale (Mac, HomeLab, RPi, S24), limpeza de disco, WoL e serviços | Infra / agente |
| **Home Lab** | `homelab-controller` (`com.codex.homelab.app`) | `apps/homelab-controller` | `BarretoDiego/homelab-controller` *(submódulo em `apps/homelab-controller`)* | Cockpit nativo macOS (SwiftUI) para hosts Linux (GNOME) e macOS via SSH/RDP: tela virtual sem monitor físico, CPU/RAM/GPU/SMART, Docker, systemd, Tailscale/Cloudflare, manutenção, Wake-on-LAN e agentes de host | SSH / RDP |
| **Enxame** | `enxame` (`org.selfstream.enxame`) | `apps/enxame` | `BarretoDiego/enxame` (submódulo em `apps/enxame`) | Cliente de torrent e gerenciador de downloads distribuído (controlador + agentes nos nós da malha), entrega em pasta local, outro nó, rede ou inbox dos apps; sem busca em indexadores | Downloads / infra |
| **Sarau** | `sarau` (`org.selfstream.sarau`) | `apps/sarau` | `BarretoDiego/sarau` (submódulo em `apps/sarau`: `engine/` motor Rust, `server/` Acervo, `app/` Expo) | App criativo: DJ (2–4 decks + mixer), Pads/sampler estilo MPC e Estúdio (DAW), sobre a biblioteca do Vitrola e o acervo de sons do homelab; etapa 2 com instrumentos inteligentes e área de fones/EQ (`docs/creative/sarau.md`) | `8560–8562` |
| **Muro** | `muro` (`org.selfstream.muro`) | `apps/muro` | `BarretoDiego/muro` (submódulo em `apps/muro`: `web/` editor React/WebGL2, `cmd/`+`internal/` servidor Go, `android/`, `macos/`) | App criativo de desenho, pintura e graffiti: pincéis e spray com escorrido, vetores e letras, muros em cenários 3D com iluminação global, Tela livre, estêncil e projetor; sync de projetos `.muro` e biblioteca pela malha (`docs/creative/drawing.md`) | `8570–8572` |
| **Esteira** | `esteira` (`org.selfstream.esteira`) | `apps/esteira` | `BarretoDiego/esteira` (submódulo em `apps/esteira`) | CI/CD pessoal: controlador Go no homelab recebe `git push` por HTTPS, faz build em contêineres Docker rootless, deploy, espelha para GitHub/Bitbucket e publica status de commit; a CLI roda os mesmos jobs no Mac e reporta o resultado para nada ser buildado duas vezes | `8580–8582` |
| **AltSpace** | `altspace` (`org.selfstream.altspace`) | `apps/altspace` | `BarretoDiego/altspace` (submódulo em `apps/altspace`; checkout dedicado em `../altspace`) | Controle de Spaces, janelas, layouts por desktop, ambientes e Launchpad no macOS, com servidor local (`127.0.0.1:4590`), Companion Web PWA + Mobile, Pareamento v2 e SSO via Lobby | `8590–8592` |
| **Portal** | `portal` | `apps/portal` | `BarretoDiego/selfstream-portal` (submódulo em `apps/portal`) | Site institucional SEO, catálogo dos 15 apps, central de downloads (macOS/Windows/Linux/Docker/Mobile), créditos open source e documentação (Modo Easy & Full Self-Hosted) | Site / docs |

> **Nota de descontinuação:** O antigo **Network Console** (`apps/network-console`) foi **descontinuado** e removido do catálogo, dos contratos do `@selfstream/kit`, da auditoria e do Portal. Agora o SelfStream Hub conta com **15 apps** + Portal (inclui o Enxame, adicionado em 2026-11-24).
>
> **Regra de ouro sobre caminhos:** **Nunca** remova os symlinks de retrocompatibilidade (`open-source/voice-keyboard`, `personal/homelab`, `personal/network-console`, `personal/biblioteca` e o scratch legado da Discoteca) nem renomeie as pastas `apps/<nome>` sem plano de migração. Faça commits em cada repositório separadamente.

## 2. Princípios obrigatórios para TODOS os apps da suite

1. **Zero-config + Pareamento unificado (`docs/pairing-protocol.md`)**
   - Todos os apps clientes (mobile, macOS, Linux, web) devem usar o fluxo de pareamento por QR + código de confirmação de 6 dígitos (HMAC-SHA256, vetor `625877`) inspirado no **Dita Keyboard** e compatível com o SSO do **Lobby**.
   - **UX simples em primeiro plano**: pareamento por QR / descoberta na rede mesh na tela principal; configuração manual (URL, porta, token, proxy, debug) escondida sob um item expansível **Avançado**.
   - **Sem segredos no QR** e **tokens individuais por aparelho** (armazenados somente como hash SHA-256 no servidor, revogáveis individualmente).
2. **Dois modos nativos de rede mesh (`docs/networking-tailscale-headscale.md`): Tailscale (Easy) e Headscale + Caddy (Full Self-Hosted)**
   - **Modo Easy (Tailscale)**: `tailscale serve --bg --https=<porta> http://127.0.0.1:<local>` com HTTPS automático em `*.ts.net` e compartilhamento via Tailscale Sharing + Grants.
   - **Modo Full Self-Hosted (Headscale + Caddy)**: compatível com Headscale via cliente oficial Tailscale (`--login-server`), **sem nunca fazer hardcode de `*.ts.net`**. Ler `MagicDNSSuffix` dinamicamente de `tailscale status --json`; TLS via **Caddy** (Let's Encrypt) em `https://<host>.<seu-dominio>:<porta>` ou subdomínios, e compartilhamento via **Headscale HuJSON ACLs / Grants**.
   - **Validação TLS por rota**: qualquer domínio HTTPS válido (`*.ts.net` ou domínio próprio/Headscale) usa validação padrão do SO (`system-tls`); apenas IPs privados/LAN/`*.local`/CGNAT (`100.64.0.0/10`) sem DNS exigem pinagem por `fp`.
   - Prioridade de conexão: (1) Mesh HTTPS (Tailscale ou Headscale `MagicDNSSuffix`), (2) LAN HTTPS com certificado autoassinado + fingerprint SHA-256 (`fp`), (3) URL HTTPS própria (proxy reverso).
3. **Descoberta e interoperabilidade da suite (`docs/architecture.md`)**
   - Todo servidor da suite deve expor `GET /.well-known/suite-service.json` (sem vazar segredos) declarando `suite: "selfstream"`, `app`, `displayName`, `version`, `pairing` (`version: 2`), `capabilities`, `healthPath`, `license` e, opcionalmente, `minClientVersion` e `links`.
   - Contratos compartilhados, templates de CI/CD e templates de loja ficam em `packages/suite-kit/` (`@selfstream/kit`).
4. **Open source limpo e pronto para lojas (`docs/store-and-cicd.md`)**
   - Licença padrão da suite: **GNU AGPL-3.0-or-later** (código aberto, gratuito, copyleft forte exigindo que derivados também sejam open source e mantenham atribuição a Diego Barreto).
   - **Identificadores sem vínculo pessoal**: todos os apps usam Bundle ID / Application ID `org.selfstream.<slug>` (substituindo `dev.barreto.*` / `com.diego.*` / `br.com.*`) e esquema `<slug>://`.
   - **Zero hardcoding pessoal em builds públicos/de loja**: URLs da tailnet pessoal (`homelab.sua-tailnet.ts.net`), tokens ou nomes pessoais só podem entrar via env/flavor privado (`APP_FLAVOR=personal`), nunca no código-fonte público nem nos artefatos de loja.
   - Todo app deve manter CI/CD (GitHub Actions), testes automatizados, política de privacidade, Modo Demonstração (`DEMO_MODE=1`) e metadados prontos para Google Play, App Store, F-Droid/Obtainium e Homebrew/GitHub Releases.
5. **Registro de portas sem colisão (`docs/ports-and-routes.md`)**
   - Antes de escolher uma porta local ou porta `tailscale serve`, consulte e atualize `docs/ports-and-routes.md`.

## 3. Documentos de referência e ferramentas

- [Arquitetura e integrações entre apps](docs/architecture.md)
- [Rede Mesh: Modo Easy (Tailscale) e Modo Full Self-Hosted (Headscale + Caddy)](docs/networking-tailscale-headscale.md)
- [Protocolo de Pareamento](docs/pairing-protocol.md)
- [Registro de Portas e Rotas Tailscale](docs/ports-and-routes.md)
- [Layout de Armazenamento (`SUITE_DATA_ROOT`, uma pasta por app)](docs/storage-layout.md)
- [Lojas de Apps, CI/CD e Licença Open Source](docs/store-and-cicd.md)
- [Migração Segura do Vitrola](docs/discoteca-migration.md)
- [Integração com `dev-sync` (Mac ⇄ Homelab)](docs/dev-sync-integration.md)
- [Kit compartilhado (`@selfstream/kit`)](packages/suite-kit/)
- [Grafo de código da Suite com Graphify](docs/graphify.md)
- [Script de Auditoria Contínua (`node scripts/suite-audit.mjs`)](scripts/suite-audit.mjs)

Para investigar arquitetura e dependências, consulte o grafo local quando disponível com `node scripts/suite-graphify.mjs query "<símbolo ou tema>"`. Confira os caminhos e as linhas retornadas no código. Use `node scripts/suite-graphify.mjs build` na raiz para gerar o índice ou atualizar os resultados após mudanças relevantes.
