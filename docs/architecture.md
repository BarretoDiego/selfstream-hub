# Arquitetura do SelfStream Hub Integrado ao Tailscale & Headscale

## 1. Topologia da Rede (11 Apps + Portal)

O **SelfStream Hub** suporta nativamente **dois modos de rede mesh privada** (veja o guia completo em [networking-tailscale-headscale.md](networking-tailscale-headscale.md)):
- **Modo Easy (Tailscale)**: `tailscale serve --bg --https=<porta> http://127.0.0.1:<local>` com TLS automático em `*.ts.net`.
- **Modo Full Self-Hosted (Headscale + Caddy)**: cliente oficial Tailscale com `--login-server`, `MagicDNSSuffix` lido dinamicamente de `tailscale status --json` (sem hardcode de `*.ts.net`) e TLS via **Caddy** (Let's Encrypt) em `https://<host>.<seu-dominio>:<porta>` ou subdomínios.

```text
[Galaxy S24 / iPhone / iPad / Mac / TV / Amigos via Tailscale Sharing ou Headscale Grants]
                     │
                     │ Mesh HTTPS: Tailscale (*.ts.net:PORTA) ou Headscale + Caddy (domínio próprio)
                     │ ou LAN HTTPS (certificado autoassinado + SHA-256 fp)
                     ▼
         ┌────────────────────────────────────────────┐
         │       SelfStream HomeLab (Central / Hub)         │
         │  - Lobby (:8510): SSO, Descoberta, Amigos  │
         │  - Armazenamento principal (originais)     │
         │  - Transcodificação / OCR / Ollama / AI    │
         │  - Auth & Pareamento (device hash 0600)    │
         │  - Workers de redundância (GPhotos/rclone) │
         └──────────────────────┬─────────────────────┘
                                │
      ┌─────────────────────────┼─────────────────────────┐
      ▼                         ▼                         ▼
 [Mídia & Cultura]       [Produtividade & Voz]     [Infra & Portal]
 • Revela Photos (:8480) • Baú Drive     (:8520)   • Engine Room
 • Matinê        (:8490) • Nota Bene     (:8530)   • Portal (site/docs)
 • Vitrola    (:8470-75) • Almanaque     (:8550)
 • Lume Books    (:8500) • Dita Keyboard (:8460)
 • Folio         (:8540)
```

## 2. Contrato de Descoberta (`/.well-known/suite-service.json`)

Todo servidor da suite expõe `GET /.well-known/suite-service.json` (público na tailnet, **sem segredos** — schema oficial em `packages/suite-kit/discovery/service-manifest.schema.json`):

```json
{
  "suite": "selfstream",
  "schemaVersion": 1,
  "app": "revela-photos",
  "displayName": "Revela Photos",
  "version": "0.1.0",
  "pairing": {
    "version": 2,
    "scheme": "revela-photos://pair",
    "claimPath": "/v1/pair/claim"
  },
  "capabilities": ["sync", "streaming-preview", "google-photos-redundancy", "friend-sharing"],
  "healthPath": "/healthz",
  "license": "AGPL-3.0-or-later"
}
```

Isso permite que:
- O **Lobby** (`apps/nucleo`, `:8510`) descubra automaticamente todos os serviços da suite rodando em cada nó da tailnet, ofereça **Pareamento Único (SSO)** e gerencie convites granulares para amigos.
- O app **Engine Room** exiba saúde, uso de disco por serviço, fila de backup/OCR e versões.
- Qualquer app da suite ofereça um **Seletor da Suite** ("Abrir no Lobby / Revela Photos / Matinê / Vitrola / Lume Books / Baú Drive / Nota Bene / Folio / Almanaque").

## 3. Integrações Cruzadas

| Origem | Destino | Integração |
|---|---|---|
| **Lobby** | **Todos os apps** | Pareamento Único (SSO da Suite), catálogo de serviços descobertos na Tailnet e emissão de convites + regras recomendadas de Tailscale Grants. |
| **Revela Photos** | **Dita Keyboard** | Botão "Transformar em figurinha" enviando foto/vídeo curto direto para `/v1/sticker` do Dita Keyboard. |
| **Dita Keyboard** | **Nota Bene** | Captura rápida por voz enviando ditado para `POST /v1/capture/voice` com extração automática de tarefas, prazos e `#tags`. |
| **Nota Bene** | **Almanaque** | Sincronização de tarefas com prazo/lembretes para eventos/TODOs CalDAV no Almanaque. |
| **Folio** | **Lume Books** | Exportação de artigos longos e newsletters em EPUB direto para leitura offline no Lume Books. |
| **Folio** | **Matinê** | Envio de vídeos/documentários salvos offline (`yt-dlp`) para exibição na sala do Matinê. |
| **Matinê** | **Vitrola** | Links para trilhas sonoras (OST) disponíveis no Vitrola quando um filme tem álbum correspondente. |
| **Matinê** | **Lume Books** | Referência cruzada "Baseado no livro…" abrindo diretamente a obra no Lume Books. |
| **Baú Drive** | **Nota Bene** | Anexos pesados, contratos e PDFs com OCR linkados diretamente em notas do Nota Bene sem duplicar arquivos. |
| **Dita Keyboard** | **Todos os apps** | Busca rápida por voz e atalhos no teclado para buscar livros, faixas, filmes, fotos, documentos ou notas na tailnet. |
| **Engine Room** | **Todos os apps** | Telemetria de disco (quanto cada app ocupa no homelab), status de serviços systemd/Docker e alerta de espaço antes de novos syncs. |

## 4. Compartilhamento com Amigos

Todos os apps suportam compartilhamento seguro sem abrir portas na internet pública:
1. **Camada de rede**:
   - **Modo Easy (Tailscale)**: compartilhar apenas o nó do homelab via **Tailscale Sharing** com regras **Grants** restritas às portas voltadas a clientes/amigos (`8480` Revela Photos, `8490` Matinê, `8510` Lobby, `8520` Baú Drive, `8530` Nota Bene, `8540` Folio, `8550` Almanaque — nunca portas administrativas como Lidarr, FileBrowser, workers internos ou SSH).
   - **Modo Full Self-Hosted (Headscale + Caddy)**: restringir `group:friends` via **Headscale HuJSON ACLs / Grants** apenas às portas dos apps (ou porta `443` nos subdomínios públicos de cliente do Caddy).
2. **Camada de aplicação**:
   - **Convite por link/QR de amigo** (gerado pelo app ou centralizado no **Lobby**): escopo explícito (álbum do Revela Photos, sala Watch Party do Matinê, pasta do Baú Drive, caderno compartilhado do Nota Bene, calendário do Almanaque).
   - **Isolamento de dados**: amigos veem apenas o que foi explicitamente compartilhado com eles, nunca pastas administrativas nem bibliotecas privadas.
   - **Self-host para amigos**: qualquer amigo pode baixar os apps nas lojas e apontar para o próprio computador/homelab usando o mesmo QR de Pareamento.
