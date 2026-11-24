# Registro Canônico de Portas e Rotas (Tailscale Serve & Localhost)

Todos os serviços escutam **exclusivamente em `127.0.0.1`** no homelab e são expostos apenas na tailnet via `tailscale serve --bg --https=<porta> http://127.0.0.1:<porta_local>`.

> **Nunca** abra portas na LAN sem necessidade (exceção: modo LAN HTTPS opcional com certificado próprio e fingerprint `fp` no QR).

## Mapa de Portas Tailscale Serve (`https://homelab.sua-tailnet.ts.net:<porta>`)

| Faixa | App | Porta HTTPS (Tailnet) | Porta Local (`127.0.0.1`) | Serviço | Acesso Amigos? |
|---|---|---:|---:|---|---|
| `8460` | **Dita** | `8460` | `3140` | `voice-relay` (ditado, reescrita, figurinhas, clipboard) | Opcional (token próprio) |
| `8462` | *FieldPRO* | `8462` | — | Visualizador nowcast (reservado) | Não |
| `8470–8475` | **Discoteca** | `8470` | `4533` | Navidrome (OpenSubsonic / Streaming Lossless) | Sim (conta própria) |
| | | `8471` | `8686` | Lidarr (Admin) | Não |
| | | `8472` | `8337` | Beets Web (Admin) | Não |
| | | `8473` | `8088` | FileBrowser Music (Admin) | Não |
| | | `8474` | `8474` | Music Importer (Admin) | Não |
| | | `8475` | `8475` | Discoteca Web (Curadoria & Pairing) | Opcional (somente leitura) |
| `8480–8482` | **Fototeca** | `8480` | `4880` | Fototeca Hub (API + Web PWA + Pairing v2 + Streaming leve) | Sim (contas/álbuns compartilhados) |
| | | `8481` | `4881` | Fototeca Media Worker (thumbnails, transcode HLS, EXIF/CLIP — interno ou status) | Não |
| | | `8482` | `4882` | Fototeca Redundancy Status (sync homelab → Google Photos) | Não |
| `8490–8492` | **Cinemateca** | `8490` | `4990` | Cinemateca Hub (API + Web PWA + Pairing v2 + Watch Party WS) | Sim (contas/salas compartilhadas) |
| | | `8491` | `4991` | Cinemateca Streamer / Transcoder HLS (NVENC/VAAPI) | Via `8490` proxy |
| | | `8492` | `4992` | Cinemateca Cataloger / Importer (Admin) | Não |
| `8500–8502` | **Biblioteca** | `8500` | `4500` | Biblioteca Tailnet API / Catálogo Web (além de `books.example.com`) | Sim |
| `8510` | **Suite Hub** | `8510` | `4510` | Portal de descoberta e SSO/pareamento unificado (futuro) | Opcional |

## Regras para Novos Serviços

1. Reserve uma faixa contígua de 3–5 portas no bloco `8520+` antes de implementar.
2. Separe sempre a **porta voltada a clientes/amigos** das **portas administrativas/importadores**.
3. Todo serviço deve expor `GET /healthz` (`{"ok":true}`) e `GET /.well-known/suite-service.json`.
