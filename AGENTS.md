# Regras do Workspace — Suite Pessoal (Tailscale & Homelab)

Vale para qualquer agente (Antigravity, Codex, Claude, OpenCode, subagentes e threads delegadas) que trabalhe neste workspace ou em qualquer app da suite.

## 1. Visão geral e mapa de projetos (12 Apps + Portal)

Este workspace agrupa todos os apps proprietários e open source da suite pessoal integrada à **Tailscale** e ao **SelfStream HomeLab**, seguindo o mesmo padrão de organização multi-repositório do workspace `FieldPRO`.

| App | Pasta em `suite/apps/` | Repositório / Origem | Função | Portas Tailscale Serve |
|---|---|---|---|---|
| **Núcleo** | `apps/nucleo` | Repo dedicado em `suite/apps/nucleo` | Hub central, Pareamento Único (SSO da Suite), descoberta na Tailnet e gestão de convites de amigos | `8510` |
| **Biblioteca** | `apps/biblioteca` | `BarretoDiego/biblioteca` (`https://books.example.com`; symlink legado em `personal/biblioteca`) | Catálogo de livros, EPUB, audiobooks (Kokoro), leitura offline e KOSync | `8500–8502` |
| **Discoteca** | `apps/discoteca` | Symlink temporário → `~/.t3/scratch/2026-11-22-preciso-criar-um-spotify-pessoal-318c8e61` *(migrar após encerrar thread ativa)* | Música lossless (Navidrome/OpenSubsonic), podcasts, rádio, web + mobile + macOS | `8470–8475` |
| **Dita** | `apps/dita` | Repo dedicado em `suite/apps/dita` *(symlink legado em `open-source/voice-keyboard`)* | Teclado Android com ditado por voz, reescrita, figurinhas, busca e clipboard da rede | `8460` |
| **Fototeca** | `apps/fototeca` | Repo dedicado em `suite/apps/fototeca` | Google Photos privado: sync automático de devices → homelab, streaming leve e redundância → Google Photos | `8480–8482` |
| **Cinemateca** | `apps/cinemateca` | Repo dedicado em `suite/apps/cinemateca` | Cinema privado (anti-Netflix): mostras curadas, sala de projeção adaptativa, caderno de cinema e watch party | `8490–8492` |
| **Arquivoteca** | `apps/arquivoteca` | Repo dedicado em `suite/apps/arquivoteca` | Nuvem privada de arquivos e documentos (Drive + Paperless): deduplicação SHA-256, OCR full-text e redundância externa | `8520–8522` |
| **Caderno** | `apps/caderno` | Repo dedicado em `suite/apps/caderno` | Notas, tarefas e segundo cérebro local-first em Markdown + SQLite FTS5, captura por voz (Dita) e Q&A via Ollama | `8530–8532` |
| **Hemeroteca** | `apps/hemeroteca` | Repo dedicado em `suite/apps/hemeroteca` | Read-it-later, RSS, newsletters e vídeos offline (`yt-dlp`), com pontes para Biblioteca (EPUB) e Cinemateca | `8540–8542` |
| **Agenda** | `apps/agenda` | Repo dedicado em `suite/apps/agenda` | Calendário e contatos privados com compatibilidade nativa CalDAV/CardDAV (iOS/macOS/DAVx⁵) e agendas compartilhadas | `8550–8552` |
| **HomeLab** | `apps/homelab` | `BarretoDiego/homelab` *(movido para `suite/apps/homelab`, symlink legado em `personal/homelab`)* | Painel e agente Rust dos nós Tailscale/Headscale (Mac, HomeLab, RPi, S24), limpeza de disco, WoL e serviços | Infra / agente |
| **Network Console** | `apps/network-console` | `BarretoDiego/network-console` *(movido para `suite/apps/network-console`, symlink legado em `personal/network-console`)* | Controle unificado de sing-box, Proton WireGuard, Tailscale/Headscale e NextDNS | Rede |
| **Portal** | `apps/portal` | Repo dedicado em `suite/apps/portal` *(site público — não editar de outras threads)* | Site institucional SEO, catálogo dos 12 apps, créditos open source e documentação (Modo Easy & Full Self-Hosted) | Site / docs |

> **Regra de ouro sobre caminhos:** **Nunca** remova os symlinks de retrocompatibilidade (`open-source/voice-keyboard`, `personal/homelab`, `personal/network-console`, `personal/biblioteca`) nem mova ou altere o scratch da **Discoteca** enquanto a thread `33cbdd41-019e-4169-8b6d-1ff8318c8e61` estiver rodando. Faça commits em cada repositório separadamente.

## 2. Princípios obrigatórios para TODOS os apps da suite

1. **Zero-config + Pareamento v2 unificado (`docs/pairing-protocol.md`)**
   - Todos os apps clientes (mobile, macOS, Linux, web) devem usar o fluxo de pareamento por QR + código de confirmação de 6 dígitos (HMAC-SHA256, vetor `625877`) inspirado no **Dita** e compatível com o SSO do **Núcleo**.
   - **UX simples em primeiro plano**: pareamento por QR / descoberta na rede mesh na tela principal; configuração manual (URL, porta, token, proxy, debug) escondida sob um item expansível **Avançado**.
   - **Sem segredos no QR** e **tokens individuais por aparelho** (armazenados somente como hash SHA-256 no servidor, revogáveis individualmente).
2. **Dois modos nativos de rede mesh (`docs/networking-tailscale-headscale.md`): Tailscale (Easy) e Headscale + Caddy (Full Self-Hosted)**
   - **Modo Easy (Tailscale)**: `tailscale serve --bg --https=<porta> http://127.0.0.1:<local>` com HTTPS automático em `*.ts.net` e compartilhamento via Tailscale Sharing + Grants.
   - **Modo Full Self-Hosted (Headscale + Caddy)**: compatível com Headscale via cliente oficial Tailscale (`--login-server`), **sem nunca fazer hardcode de `*.ts.net`**. Ler `MagicDNSSuffix` dinamicamente de `tailscale status --json`; TLS via **Caddy** (Let's Encrypt) em `https://<host>.<seu-dominio>:<porta>` ou subdomínios, e compartilhamento via **Headscale HuJSON ACLs / Grants**.
   - **Validação TLS por rota**: qualquer domínio HTTPS válido (`*.ts.net` ou domínio próprio/Headscale) usa validação padrão do SO (`system-tls`); apenas IPs privados/LAN/`*.local`/CGNAT (`100.64.0.0/10`) sem DNS exigem pinagem por `fp`.
   - Prioridade de conexão: (1) Mesh HTTPS (Tailscale ou Headscale `MagicDNSSuffix`), (2) LAN HTTPS com certificado autoassinado + fingerprint SHA-256 (`fp`), (3) URL HTTPS própria (proxy reverso).
3. **Descoberta e interoperabilidade da suite (`docs/architecture.md`)**
   - Todo servidor da suite deve expor `GET /.well-known/suite-service.json` (sem vazar segredos) declarando `app`, `displayName`, `version`, `pairing` (`version: 2`), `capabilities`, `healthPath`, `license` e, opcionalmente, `minClientVersion` e `links`.
   - Contratos compartilhados, templates de CI/CD e templates de loja ficam em `packages/suite-kit/`.
4. **Open source limpo e pronto para lojas (`docs/store-and-cicd.md`)**
   - Licença padrão da suite: **GNU AGPL-3.0-or-later** (código aberto, gratuito, copyleft forte exigindo que derivados também sejam open source e mantenham atribuição a Diego Barreto).
   - **Zero hardcoding pessoal em builds públicos/de loja**: URLs da tailnet pessoal (`homelab.sua-tailnet.ts.net`), tokens ou nomes pessoais só podem entrar via env/flavor privado (`APP_FLAVOR=personal`), nunca no código-fonte público nem nos artefatos de loja.
   - Todo app deve manter CI/CD (GitHub Actions), testes automatizados, política de privacidade, Modo Demonstração (`DEMO_MODE=1`) e metadados prontos para Google Play, App Store, F-Droid/Obtainium e Homebrew/GitHub Releases.
5. **Registro de portas sem colisão (`docs/ports-and-routes.md`)**
   - Antes de escolher uma porta local ou porta `tailscale serve`, consulte e atualize `docs/ports-and-routes.md`.

## 3. Documentos de referência e ferramentas

- [Arquitetura e integrações entre apps](docs/architecture.md)
- [Rede Mesh: Modo Easy (Tailscale) e Modo Full Self-Hosted (Headscale + Caddy)](docs/networking-tailscale-headscale.md)
- [Protocolo de Pareamento v2](docs/pairing-protocol.md)
- [Registro de Portas e Rotas Tailscale](docs/ports-and-routes.md)
- [Lojas de Apps, CI/CD e Licença Open Source](docs/store-and-cicd.md)
- [Migração Segura da Discoteca](docs/discoteca-migration.md)
- [Integração com `dev-sync` (Mac ⇄ Homelab)](docs/dev-sync-integration.md)
- [Kit compartilhado (`@barreto-suite/kit`)](packages/suite-kit/)
- [Script de Auditoria Contínua (`node scripts/suite-audit.mjs`)](scripts/suite-audit.mjs)
