# Arquitetura da Suite Integrada ao Tailscale & Headscale

## 1. Topologia da Rede (12 Apps + Portal)

A suite suporta nativamente **dois modos de rede mesh privada** (veja o guia completo em [networking-tailscale-headscale.md](networking-tailscale-headscale.md)):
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
         │  - Núcleo (:8510): SSO, Descoberta, Amigos │
         │  - Armazenamento principal (originais)     │
         │  - Transcodificação / OCR / Ollama / AI    │
         │  - Auth & Pareamento v2 (device hash 0600) │
         │  - Workers de redundância (GPhotos/rclone) │
         └──────────────────────┬─────────────────────┘
                                │
      ┌─────────────────────────┼─────────────────────────┐
      ▼                         ▼                         ▼
 [Mídia & Cultura]       [Produtividade & Voz]     [Infra & Rede]
 • Fototeca   (:8480)    • Arquivoteca (:8520)     • HomeLab
 • Cinemateca (:8490)    • Caderno     (:8530)     • Network Console
 • Discoteca  (:8470-75) • Agenda      (:8550)     • Portal (site/docs)
 • Biblioteca (:8500)    • Dita        (:8460)
 • Hemeroteca (:8540)
```

## 2. Contrato de Descoberta (`/.well-known/suite-service.json`)

Todo servidor da suite expõe `GET /.well-known/suite-service.json` (público na tailnet, **sem segredos** — schema oficial em `packages/suite-kit/discovery/service-manifest.schema.json`):

```json
{
  "suite": "barreto-suite",
  "schemaVersion": 1,
  "app": "fototeca",
  "displayName": "Fototeca",
  "version": "0.1.0",
  "pairing": {
    "version": 2,
    "scheme": "fototeca://pair",
    "claimPath": "/v1/pair/claim"
  },
  "capabilities": ["sync", "streaming-preview", "google-photos-redundancy", "friend-sharing"],
  "healthPath": "/healthz",
  "license": "AGPL-3.0-or-later"
}
```

Isso permite que:
- O **Núcleo** (`apps/nucleo`, `:8510`) descubra automaticamente todos os serviços da suite rodando em cada nó da tailnet, ofereça **Pareamento Único (SSO)** e gerencie convites granulares para amigos.
- O app **HomeLab** exiba saúde, uso de disco por serviço, fila de backup/OCR e versões.
- Qualquer app da suite ofereça um **Seletor da Suite** ("Abrir no Núcleo / Fototeca / Cinemateca / Discoteca / Biblioteca / Arquivoteca / Caderno / Hemeroteca / Agenda").

## 3. Integrações Cruzadas

| Origem | Destino | Integração |
|---|---|---|
| **Núcleo** | **Todos os apps** | Pareamento Único (SSO da Suite), catálogo de serviços descobertos na Tailnet e emissão de convites + regras recomendadas de Tailscale Grants. |
| **Fototeca** | **Dita** | Botão "Transformar em figurinha" enviando foto/vídeo curto direto para `/v1/sticker` do Dita. |
| **Dita** | **Caderno** | Captura rápida por voz enviando ditado para `POST /v1/capture/voice` com extração automática de tarefas, prazos e `#tags`. |
| **Caderno** | **Agenda** | Sincronização de tarefas com prazo/lembretes para eventos/TODOs CalDAV na Agenda. |
| **Hemeroteca** | **Biblioteca** | Exportação de artigos longos e newsletters em EPUB direto para leitura offline na Biblioteca. |
| **Hemeroteca** | **Cinemateca** | Envio de vídeos/documentários salvos offline (`yt-dlp`) para exibição na sala da Cinemateca. |
| **Cinemateca** | **Discoteca** | Links para trilhas sonoras (OST) disponíveis na Discoteca quando um filme tem álbum correspondente. |
| **Cinemateca** | **Biblioteca** | Referência cruzada "Baseado no livro…" abrindo diretamente a obra na Biblioteca. |
| **Arquivoteca** | **Caderno** | Anexos pesados, contratos e PDFs com OCR linkados diretamente em notas do Caderno sem duplicar arquivos. |
| **Dita** | **Todos os apps** | Busca rápida por voz e atalhos no teclado para buscar livros, faixas, filmes, fotos, documentos ou notas na tailnet. |
| **HomeLab** | **Todos os apps** | Telemetria de disco (quanto cada app ocupa no homelab), status de serviços systemd/Docker e alerta de espaço antes de novos syncs. |
| **Network Console** | **Todos os apps** | Diagnóstico de rota (Tailscale direto vs DERP vs LAN) e garantia de que o tráfego da suite nunca passe por VPN de saída externa. |

## 4. Compartilhamento com Amigos

Todos os apps suportam compartilhamento seguro sem abrir portas na internet pública:
1. **Camada de rede**:
   - **Modo Easy (Tailscale)**: compartilhar apenas o nó do homelab via **Tailscale Sharing** com regras **Grants** restritas às portas voltadas a clientes/amigos (`8480` Fototeca, `8490` Cinemateca, `8510` Núcleo, `8520` Arquivoteca, `8530` Caderno, `8540` Hemeroteca, `8550` Agenda — nunca portas administrativas como Lidarr, FileBrowser, workers internos ou SSH).
   - **Modo Full Self-Hosted (Headscale + Caddy)**: restringir `group:friends` via **Headscale HuJSON ACLs / Grants** apenas às portas dos apps (ou porta `443` nos subdomínios públicos de cliente do Caddy).
2. **Camada de aplicação**:
   - **Convite por link/QR de amigo** (gerado pelo app ou centralizado no **Núcleo**): escopo explícito (álbum da Fototeca, sala Watch Party da Cinemateca, pasta da Arquivoteca, caderno compartilhado, calendário da Agenda).
   - **Isolamento de dados**: amigos veem apenas o que foi explicitamente compartilhado com eles, nunca pastas administrativas nem bibliotecas privadas.
   - **Self-host para amigos**: qualquer amigo pode baixar os apps nas lojas e apontar para o próprio computador/homelab usando o mesmo QR do Pareamento v2.
