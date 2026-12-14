<div align="center">

**Português** · [English](README.en.md)

# SelfStream Hub

**Sua nuvem privada, gratuita e open source — 17 aplicativos integrados + Portal sobre Tailscale ou Headscale.**

[![License: AGPL-3.0-or-later](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue)](LICENSE)
[![Apps: 17 + Portal](https://img.shields.io/badge/apps-17%20%2B%20Portal-0f766e)](#aplicativos-e-submódulos)
[![Mesh: Tailscale & Headscale](https://img.shields.io/badge/mesh-Tailscale%20%7C%20Headscale-6366f1)](docs/networking-tailscale-headscale.md)
[![Platforms: macOS · Windows · Linux · Mobile](https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20Mobile-111827)](#downloads-e-instalação)

</div>

O **SelfStream Hub** é uma suíte completa de **17 aplicativos open source** (além do **[Portal](https://github.com/BarretoDiego/selfstream-portal)** institucional e de documentação) desenhados para rodar no seu próprio computador ou homelab, sem expor portas na internet pública, sem assinaturas e sem telemetria.

Este repositório (`BarretoDiego/selfstream-hub`) funciona como o **repositório guarda-chuva (superproject)** da suíte: ele contém a arquitetura compartilhada, os kits comuns (`packages/suite-kit`, `packages/kit-go`, `packages/kit-rs`, `packages/desktop-shell`), scripts de auditoria e vincula cada aplicativo como um **Git submodule** independente em `apps/<slug>`.

> [!TIP]
> Quer baixar executáveis prontos para **macOS, Windows e Linux** ou ver a documentação ilustrada de cada app?
> Acesse **[selfsuite.diegobarreto.dev](https://selfsuite.diegobarreto.dev)** (código em [BarretoDiego/selfstream-portal](https://github.com/BarretoDiego/selfstream-portal)) ou baixe diretamente pela página de **Releases** de cada repositório abaixo.

---

## Como a suíte funciona (em 3 camadas)

1. **Rede privada criptografada (sem abrir portas no roteador):**
   - **Modo Easy (Tailscale):** usa `tailscale serve` com HTTPS automático (`*.ts.net`) e compartilhamento granular via Tailscale Sharing + Grants.
   - **Modo Full Self-Hosted (Headscale + Caddy):** 100% auto-hospedado no seu domínio com TLS automático via Caddy (Let's Encrypt) e ACLs HuJSON.
2. **Lobby — Hub central & Pareamento Único:**
   - Todos os serviços expõem `GET /.well-known/suite-service.json` e `GET /healthz`.
   - O **[Lobby](https://github.com/BarretoDiego/lobby)** descobre automaticamente quais apps estão ativos na sua malha e pareia seus dispositivos com **QR Code + código de verificação de 6 dígitos (HMAC-SHA256)** — zero segredos no QR, tokens revogáveis por aparelho.
3. **Aplicativos independentes que se conversam:**
   - Instale apenas 1 app ou toda a suíte. Pontes nativas conectam os apps entre si (ex.: **Folio → Lume Books** em EPUB, **Dita → Nota Bene** por voz, **Vitrola → Sarau** para DJ/Estúdio, **Enxame → inbox** dos apps de mídia).

---

## Aplicativos e Submódulos

Cada app vive no seu próprio repositório no GitHub e é montado automaticamente em `apps/<slug>` via `.gitmodules`.

### Hub & Infraestrutura

| App | Pasta / Submódulo | Repositório | Porta Tailnet | O que faz |
|---|---|---|---|---|
| **Lobby** | `apps/lobby` | [BarretoDiego/lobby](https://github.com/BarretoDiego/lobby) | `8510` | Hub central, Pareamento Único (SSO), descoberta automática na malha e convites com escopo para amigos |
| **Engine Room** | `apps/engine-room` | [BarretoDiego/engine-room](https://github.com/BarretoDiego/engine-room) | Agente | Painel e agente Rust dos nós da malha, saúde de disco, Wake-on-LAN e serviços |
| **Home Lab** | `apps/homelab-controller` | [BarretoDiego/homelab-controller](https://github.com/BarretoDiego/homelab-controller) | SSH / RDP | Cockpit nativo macOS (SwiftUI) para controlar hosts Linux e Mac: RDP com tela virtual, GPU/CPU/RAM/SMART, Docker, systemd, Tailscale e Wake-on-LAN |
| **Enxame** | `apps/enxame` | [BarretoDiego/enxame](https://github.com/BarretoDiego/enxame) | `8640–8649` | Gerenciador distribuído de torrents e downloads com agentes nos nós da malha e entrega nos inboxes dos apps |
| **Esteira** | `apps/esteira` | [BarretoDiego/esteira](https://github.com/BarretoDiego/esteira) | `8580–8582` | CI/CD pessoal: recebe `git push` HTTPS, faz build em Docker rootless, espelha para GitHub e roda jobs locais no Mac sem duplicar builds |

### Mídia, Cultura & Leitura

| App | Pasta / Submódulo | Repositório | Porta Tailnet | O que faz |
|---|---|---|---|---|
| **Revela Photos** | `apps/revela-photos` | [BarretoDiego/revela-photos](https://github.com/BarretoDiego/revela-photos) | `8480–8482` | Alternativa privada ao Google Photos: originais HEIC/RAW/Live Photos, miniaturas leves, “Liberar espaço” e backup opcional |
| **Matinê** | `apps/matine` | [BarretoDiego/matine](https://github.com/BarretoDiego/matine) | `8490–8492` | Cinema privado curado: mostras editoriais, transcodificação adaptativa HLS, caderno de cinema e Watch Party pela malha |
| **Vitrola** | `apps/vitrola` | [BarretoDiego/vitrola](https://github.com/BarretoDiego/vitrola) | `8470–8475` | Música lossless (FLAC/Hi-Res via OpenSubsonic/Navidrome), podcasts, rádio, curadoria e modo offline |
| **Lume Books** | `apps/lume-books` | [BarretoDiego/lume-books](https://github.com/BarretoDiego/lume-books) | `8500–8502` | Biblioteca pessoal de livros EPUB/PDF, audiobooks (Kokoro TTS), OPDS e sincronização KOSync |
| **Folio** | `apps/folio` | [BarretoDiego/folio](https://github.com/BarretoDiego/folio) | `8540–8542` | Read-it-later, RSS/Atom, newsletters e vídeos offline (`yt-dlp`), com pontes para Lume Books e Matinê |

### Produtividade, Arquivos & Voz

| App | Pasta / Submódulo | Repositório | Porta Tailnet | O que faz |
|---|---|---|---|---|
| **Baú Drive** | `apps/bau-drive` | [BarretoDiego/bau-drive](https://github.com/BarretoDiego/bau-drive) | `8520–8522` | Nuvem privada de arquivos e documentos (Drive + Paperless): deduplicação SHA-256, OCR full-text e redundância externa |
| **Nota Bene** | `apps/nota-bene` | [BarretoDiego/nota-bene](https://github.com/BarretoDiego/nota-bene) | `8530–8532` | Notas, tarefas e segundo cérebro local-first em Markdown + SQLite FTS5, captura por voz e Q&A local com Ollama |
| **Almanaque** | `apps/almanaque` | [BarretoDiego/almanaque](https://github.com/BarretoDiego/almanaque) | `8550–8552` | Calendário e contatos privados compatíveis nativamente com CalDAV/CardDAV (iOS, macOS, Android/DAVx⁵) |
| **Dita Keyboard** | `apps/dita` | [BarretoDiego/dita](https://github.com/BarretoDiego/dita) | `8460` | Teclado Android com ditado por voz, reescrita com IA, figurinhas e área de transferência sincronizada pela rede |
| **AltSpace** | `apps/altspace` | [BarretoDiego/altspace](https://github.com/BarretoDiego/altspace) | `8590–8592` | Complemento nativo macOS (Swift): Spaces, seletor de janelas (⌥Tab/⌘Tab), Exposé, Snap, Launchpad e MCP local |

### Criação (Música & Arte)

| App | Pasta / Submódulo | Repositório | Porta Tailnet | O que faz |
|---|---|---|---|---|
| **Sarau** | `apps/sarau` | [BarretoDiego/sarau](https://github.com/BarretoDiego/sarau) | `8560–8562` | DJ (decks + mixer), Pads/Sampler estilo MPC e Estúdio multipista (DAW) em Rust sobre a biblioteca do Vitrola e o Acervo |
| **Muro** | `apps/muro` | [BarretoDiego/muro](https://github.com/BarretoDiego/muro) | `8570–8572` | Desenho, pintura e graffiti (WebGL2 + nativo): pincéis, spray com física de escorrido, letras vetoriais, muros 3D e sync `.muro` |

### Site & Documentação

| Projeto | Pasta / Submódulo | Repositório | Função |
|---|---|---|---|
| **Portal** | `apps/portal` | [BarretoDiego/selfstream-portal](https://github.com/BarretoDiego/selfstream-portal) | Site público bilíngue (PT-BR / EN), catálogo ilustrado com screenshots dos 15 apps, central de downloads e documentação completa |

---

## Downloads e Instalação

### 1. Clonar a suíte completa (com todos os submódulos)

```bash
git clone --recurse-submodules https://github.com/BarretoDiego/selfstream-hub.git
cd selfstream-hub
```

Para clonar apenas o repositório principal e baixar só os apps que desejar:

```bash
git clone https://github.com/BarretoDiego/selfstream-hub.git
cd selfstream-hub
git submodule update --init apps/lobby apps/revela-photos apps/portal
```

### 2. Executáveis prontos (macOS, Windows e Linux)

Cada aplicativo possui workflow de release multiplataforma em `.github/workflows/release-binaries.yml`, publicando binários prontos em **GitHub Releases** para:

- **macOS** (`darwin-arm64` Apple Silicon e `darwin-amd64` Intel)
- **Windows** (`windows-amd64`)
- **Linux** (`linux-amd64` e `linux-arm64`)
- **Docker** (imagens multi-arch para homelab) e **Web PWA / Mobile**

### 3. Conectando tudo via Tailscale + Lobby (5 minutos)

1. Instale o [Tailscale](https://tailscale.com/download) no servidor/homelab e nos seus dispositivos (ou configure [Headscale + Caddy](docs/networking-tailscale-headscale.md)).
2. Suba o **Lobby** (`apps/lobby`) e publique na malha:
   ```bash
   tailscale serve --bg --https=8510 http://127.0.0.1:4510
   ```
3. Suba os apps desejados nas portas documentadas em [docs/ports-and-routes.md](docs/ports-and-routes.md).
4. Abra o **Lobby** (`https://<seu-host>.<sua-tailnet>.ts.net:8510`), escaneie o QR Code e confirme o código de 6 dígitos — todos os apps descobertos aparecem conectados automaticamente.

---

## Desenvolvimento e Verificação

```bash
# Testar os contratos compartilhados (@selfstream/kit — Pareamento, TLS, Discovery)
cd packages/suite-kit && npm test && npm run verify:vector && npm run typecheck

# Auditar conformidade, licença AGPLv3, discovery e higiene de todos os 15 apps
node scripts/suite-audit.mjs

# Rodar o Portal localmente
cd apps/portal && npm install && npm run dev
```

---

## Documentação

- [Arquitetura e Integrações entre Apps](docs/architecture.md)
- [Rede Mesh: Modo Easy (Tailscale) e Modo Full Self-Hosted (Headscale + Caddy)](docs/networking-tailscale-headscale.md)
- [Protocolo de Pareamento (QR + HMAC-SHA256)](docs/pairing-protocol.md)
- [Registro Canônico de Portas e Rotas](docs/ports-and-routes.md)
- [Layout de Armazenamento (`SUITE_DATA_ROOT`)](docs/storage-layout.md)
- [Lojas de Apps, CI/CD e Licença Open Source](docs/store-and-cicd.md)
- [Desktop Shell Compartilhado (Tauri)](docs/desktop-shell.md)
- [Política de Segurança](SECURITY.md)

---

## Licença

Todo o código original desta suíte é distribuído sob a licença **GNU Affero General Public License v3.0 or later (`AGPL-3.0-or-later`)** — veja [LICENSE](LICENSE) e [NOTICE](NOTICE).

- Gratuito e open source para uso pessoal, estudo, modificação e redistribuição.
- Qualquer projeto derivado ou instância modificada oferecida em rede **também deve permanecer open source** sob a mesma licença.
- **Atribuição obrigatória**: preserve os avisos de copyright e referencie **Diego Barreto** ([github.com/BarretoDiego](https://github.com/BarretoDiego)).
