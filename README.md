# SelfStream Hub — 11 Apps Open Source sobre Tailscale / Headscale & Homelab

Coleção integrada de **11 aplicativos gratuitos e open source** (além do **Portal** institucional em `apps/portal`) projetados para rodar no seu próprio homelab ou computador pessoal, com suporte nativo a **dois modos de rede mesh** ([docs/networking-tailscale-headscale.md](docs/networking-tailscale-headscale.md)):

- **Modo Easy (Tailscale)**: `tailscale serve` com HTTPS automático (`*.ts.net`) e Tailscale Sharing + Grants.
- **Modo Full Self-Hosted (Headscale + Caddy)**: 100% auto-hospedado usando o cliente oficial Tailscale com `--login-server`, `MagicDNSSuffix` dinâmico, TLS via Caddy (Let's Encrypt) e Headscale HuJSON ACLs / Grants.

## Apps da Suite

### Hub Central
- **Lobby** (`apps/nucleo`, slug `lobby`) — Portal central, Pareamento Único (SSO da Suite), descoberta automática na Tailnet e gestão de convites de amigos (`:8510`).

### Mídia, Cultura & Leitura
- **Lume Books** (`apps/biblioteca`, slug `lume-books`) — Catálogo curado de livros, EPUB, audiobooks (Kokoro), OPDS e sincronização de leitura (`:8500`).
- **Vitrola** (`apps/discoteca`, slug `vitrola`) — Streaming pessoal de música lossless (FLAC/Hi-Res via OpenSubsonic/Navidrome), podcasts, rádio e modo offline (`:8470–8475`).
- **Revela Photos** (`apps/fototeca`, slug `revela-photos`) — Alternativa privada ao Google Photos: backup automático dos aparelhos para o homelab, streaming leve adaptativo e redundância para o Google Photos (`:8480–8482`).
- **Matinê** (`apps/cinemateca`, slug `matine`) — Cinema privado curado (anti-Netflix): mostras editoriais, sala de projeção adaptativa, caderno de cinema e watch party pela Tailscale (`:8490–8492`).
- **Folio** (`apps/hemeroteca`, slug `folio`) — Read-it-later, feeds RSS/Atom, newsletters e vídeos offline (`yt-dlp`), com exportação para Lume Books (EPUB) e Matinê (`:8540–8542`).

### Produtividade, Arquivos & Voz
- **Baú Drive** (`apps/arquivoteca`, slug `bau-drive`) — Nuvem privada de arquivos e documentos (Google Drive + Paperless-ngx): deduplicação SHA-256, OCR full-text e redundância externa via rclone (`:8520–8522`).
- **Nota Bene** (`apps/caderno`, slug `nota-bene`) — Notas, tarefas e segundo cérebro local-first em Markdown + SQLite FTS5, captura por voz via Dita Keyboard e busca semântica/Q&A local com Ollama (`:8530–8532`).
- **Almanaque** (`apps/agenda`, slug `almanaque`) — Calendário e contatos privados compatíveis nativamente com CalDAV/CardDAV (iOS, macOS, Android/DAVx⁵) e agendas compartilhadas (`:8550–8552`).
- **Dita Keyboard** (`apps/dita`, slug `dita`) — Teclado Android com ditado por voz, reescrita com IA, figurinhas e área de transferência sincronizada pela rede (`:8460`).

### Infraestrutura & Portal
- **Engine Room** (`apps/homelab`, slug `engine-room`) — Monitoramento, limpeza profunda, Wake-on-LAN e gestão de todos os nós da tailnet.
- **Portal** (`apps/portal`) — Site institucional, catálogo SEO dos 11 apps e documentação pública (Modo Easy Tailscale e Modo Full Self-Hosted).

## Ferramentas da Plataforma

O [pack de skills de polimento](docs/skills-polimento.md) reúne os ciclos de implementação, conselho e validação usados na Suite.

O [Graphify](docs/graphify.md) gera um grafo local do código dos apps e dos pacotes compartilhados para explorar arquitetura e dependências.

```bash
# Testar o @selfstream/kit (Pareamento, TLS, Discovery e vetor 625877)
cd packages/suite-kit && npm test && npm run verify:vector && npm run typecheck

# Executar auditoria contínua de conformidade em todos os apps
node scripts/suite-audit.mjs
```

## Armazenamento

Acervos e dados persistentes seguem uma convenção única num disco de dados dedicado: `SUITE_DATA_ROOT` com uma subpasta por app, configurada pelas variáveis de cada um — veja [docs/storage-layout.md](docs/storage-layout.md).

## Licença

Todo o código original desta suite é distribuído sob a licença **GNU Affero General Public License v3.0 or later (`AGPL-3.0-or-later`)** — veja [LICENSE](LICENSE) e [ATTRIBUTION.md](packages/suite-kit/legal/ATTRIBUTION.md).

- Gratuito e open source para uso pessoal, estudo, modificação e redistribuição.
- Qualquer projeto derivado ou instância modificada oferecida em rede **também deve ser open source** sob a mesma licença.
- **Atribuição obrigatória**: preserve os avisos de copyright e referencie o projeto original de **Diego Barreto** (`https://github.com/BarretoDiego`).

## Capturas da Suite

O [índice visual dos 11 apps](docs/visual-index.md) reúne as evidências e o contrato usado pelo Portal.
