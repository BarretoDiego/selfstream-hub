# Arquitetura da Suite Integrada ao Tailscale

## 1. Topologia da Rede

```text
[Galaxy S24 / iPhone / iPad / Mac / TV / Amigos via Tailscale Sharing]
                     │
                     │ HTTPS nativo Tailscale (*.ts.net:PORTA)
                     │ ou LAN HTTPS (certificado autoassinado + SHA-256 fp)
                     ▼
         ┌────────────────────────────────────────┐
         │      SelfStream HomeLab (Central / Hub)      │
         │  - Armazenamento principal (originais) │
         │  - Transcodificação / Thumbnails / AI  │
         │  - Auth & Pareamento v2 (device hash)  │
         │  - Jobs de redundância (Google Photos) │
         └───────────────────┬────────────────────┘
                             │
        ┌────────────────────┼────────────────────┐
        ▼                    ▼                    ▼
  [Biblioteca]          [Discoteca]           [Fototeca]
  Livros/Áudio         FLAC/Podcasts       Fotos + Backup GPhotos
        │                    │                    │
        └─────────┬──────────┴──────────┬─────────┘
                  ▼                     ▼
            [Cinemateca]             [Dita]
          Filmes/WatchParty      Voz/Clipboard/Busca
```

## 2. Contrato de Descoberta (`/.well-known/suite-service.json`)

Todo servidor da suite expõe `GET /.well-known/suite-service.json` (público na tailnet, **sem segredos**):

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
- O app **HomeLab** descubra automaticamente todos os serviços da suite rodando em cada nó da tailnet e exiba saúde, uso de disco, fila de backup e versões.
- Qualquer app da suite ofereça um **Seletor da Suite** ("Abrir na Discoteca / Biblioteca / Fototeca / Cinemateca").
- Um futuro **Pareamento Único (Suite Hub)** propague servidores confiáveis entre apps instalados no mesmo aparelho.

## 3. Integrações Cruzadas Planejadas

| Origem | Destino | Integração |
|---|---|---|
| **Fototeca** | **Dita** | Botão "Transformar em figurinha" enviando foto/vídeo curto direto para `/v1/sticker` do Dita. |
| **Cinemateca** | **Discoteca** | Links para trilhas sonoras (OST) disponíveis na Discoteca quando um filme tem álbum correspondente. |
| **Cinemateca** | **Biblioteca** | Referência cruzada "Baseado no livro…" abrindo diretamente a obra na Biblioteca. |
| **Dita** | **Todos os apps** | Busca rápida por voz e atalhos no teclado para buscar livros, faixas, filmes ou álbuns de fotos na sua tailnet. |
| **HomeLab** | **Todos os apps** | Telemetria de disco (quanto cada app ocupa no homelab), status de serviços systemd/Docker e alerta de espaço antes de novos syncs. |
| **Network Console** | **Todos os apps** | Diagnóstico de rota (Tailscale direto vs DERP vs LAN) e garantia de que o tráfego da suite nunca passe por VPN de saída externa. |

## 4. Compartilhamento com Amigos

Todos os apps devem suportar compartilhamento seguro sem abrir portas na internet pública:
1. **Camada de rede**: compartilhar apenas o nó do homelab via **Tailscale Sharing** com regras **Grants** restritas às portas do app (ex.: só porta `8480` da Fototeca ou `8490` da Cinemateca — nunca portas administrativas como Lidarr, FileBrowser ou SSH).
2. **Camada de aplicação**:
   - **Convite por link/QR de amigo**: o dono gera um convite com escopo explícito (ex.: usuário com conta própria, álbum específico da Fototeca ou sala de Watch Party da Cinemateca).
   - **Isolamento de biblioteca**: amigos veem apenas o que foi explicitamente compartilhado com eles (ou o catálogo liberado), nunca pastas administrativas nem bibliotecas privadas.
   - **Self-host para amigos**: qualquer amigo também pode baixar o app nas lojas e apontar para o próprio computador/homelab usando o mesmo QR do Pareamento v2.
