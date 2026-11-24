# Regras do Workspace — Suite Pessoal (Tailscale & Homelab)

Vale para qualquer agente (Antigravity, Codex, Claude, OpenCode, subagentes e threads delegadas) que trabalhe neste workspace ou em qualquer app da suite.

## 1. Visão geral e mapa de projetos

Este workspace agrupa todos os apps proprietários e open source da suite pessoal integrada à **Tailscale** e ao **SelfStream HomeLab**, seguindo o mesmo padrão de organização multi-repositório do workspace `FieldPRO`.

| App | Pasta em `suite/apps/` | Repositório / Origem | Função | Portas Tailscale Serve |
|---|---|---|---|---|
| **Biblioteca** | `apps/biblioteca` | `BarretoDiego/biblioteca` (`https://books.example.com`) | Catálogo de livros, EPUB, audiobooks (Kokoro), leitura offline e sync | `8500–8505` (tailnet) |
| **Discoteca** | `apps/discoteca` | Symlink temporário → `~/.t3/scratch/2026-11-22-preciso-criar-um-spotify-pessoal-318c8e61` (migrar para git próprio após thread ativa encerrar) | Música lossless (Navidrome/OpenSubsonic), podcasts, rádio, web + mobile + macOS | `8470–8475` |
| **Dita** | `apps/dita` | Symlink → `~/Developer/open-source/voice-keyboard` | Teclado Android com ditado por voz, reescrita, figurinhas, busca e clipboard da rede | `8460` |
| **Fototeca** | `apps/fototeca` | Repo próprio em `suite/apps/fototeca` | Google Photos privado: sync automático de devices → homelab, streaming leve nos devices, redundância homelab → Google Photos | `8480–8482` |
| **Cinemateca** | `apps/cinemateca` | Repo próprio em `suite/apps/cinemateca` | Cinema privado (anti-Netflix): mostras curadas, sala de projeção adaptativa, caderno de cinema e sessão compartilhada (watch party) | `8490–8492` |
| **HomeLab** | `apps/homelab` | Symlink → `~/Developer/personal/homelab` | Painel e agente Rust dos nós Tailscale (Mac, HomeLab, RPi, S24), limpeza de disco, WoL e serviços | Infra / agente |
| **Network Console** | `apps/network-console` | Symlink → `~/Developer/personal/network-console` | Controle unificado de sing-box, Proton WireGuard, Tailscale e NextDNS | Rede |

> **Regra de ouro sobre caminhos:** **Nunca** mova ou remova pastas originais que já possuem projetos ou threads ativas no T3 Code (`voice-keyboard`, `homelab`, `network-console`, ou o scratch da `Discoteca` enquanto a thread `33cbdd41-019e-4169-8b6d-1ff8318c8e61` estiver rodando). Trabalhe através dos links ou repositórios dedicados e faça commits em cada repositório separadamente.

## 2. Princípios obrigatórios para TODOS os apps da suite

1. **Zero-config + Pareamento v2 unificado (`docs/pairing-protocol.md`)**
   - Todos os apps clientes (mobile, macOS, Linux, web) devem usar o fluxo de pareamento por QR + código de confirmação de 6 dígitos (HMAC-SHA256) inspirado no **Dita**.
   - **UX simples em primeiro plano**: pareamento por QR / descoberta na Tailnet na tela principal; configuração manual (URL, porta, token, proxy, debug) escondida sob um item expansível **Avançado**.
   - **Sem segredos no QR** e **tokens individuais por aparelho** (armazenados somente como hash SHA-256 no servidor, revogáveis individualmente).
2. **Tailscale-first, LAN HTTPS e compartilhamento com amigos**
   - Prioridade de conexão: (1) Tailscale HTTPS (`https://<host>.<tailnet>.ts.net:<porta>`), (2) LAN HTTPS com certificado autoassinado + fingerprint SHA-256 (`fp`), (3) URL HTTPS própria (proxy reverso).
   - Multi-usuário e compartilhamento seguro com amigos via Tailscale Sharing + Grants por porta (nunca expondo rotas administrativas para amigos).
3. **Descoberta e interoperabilidade da suite (`docs/architecture.md`)**
   - Todo servidor da suite deve expor `GET /.well-known/suite-service.json` (sem vazar segredos) declarando `app`, `name`, `version`, `pairingVersion: 2`, `capabilities`, `minClientVersion` e `links`.
   - Contratos compartilhados ficam em `packages/suite-kit/`.
4. **Open source limpo e pronto para lojas (`docs/store-and-cicd.md`)**
   - Licença padrão da suite: **GNU AGPL-3.0-or-later** (código aberto, gratuito, copyleft forte exigindo que derivados também sejam open source e mantenham atribuição a Diego Barreto).
   - **Zero hardcoding pessoal em builds públicos/de loja**: URLs da tailnet pessoal (`homelab.sua-tailnet.ts.net`), tokens ou nomes pessoais só podem entrar via env/flavor privado (`-pessoal`), nunca no código-fonte público nem nos artefatos de loja.
   - Todo app deve manter CI/CD (GitHub Actions), testes automatizados, política de privacidade e metadados prontos para Google Play, App Store, F-Droid/Obtainium e Homebrew/GitHub Releases.
5. **Registro de portas sem colisão (`docs/ports-and-routes.md`)**
   - Antes de escolher uma porta local ou porta `tailscale serve`, consulte e atualize `docs/ports-and-routes.md`.

## 3. Documentos de referência

- [Arquitetura e integrações entre apps](docs/architecture.md)
- [Protocolo de Pareamento v2](docs/pairing-protocol.md)
- [Registro de Portas e Rotas Tailscale](docs/ports-and-routes.md)
- [Lojas de Apps, CI/CD e Licença Open Source](docs/store-and-cicd.md)
- [Kit compartilhado](packages/suite-kit/)
