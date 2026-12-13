# Registro Canônico de Portas e Rotas (Tailscale Serve & Localhost)

Todos os serviços do **SelfStream Hub** escutam **exclusivamente em `127.0.0.1`** no homelab e são expostos apenas na tailnet via `tailscale serve --bg --https=<porta> http://127.0.0.1:<porta_local>`.

> **Nunca** abra portas na LAN sem necessidade (exceção: modo LAN HTTPS opcional com certificado próprio e fingerprint `fp` no QR).

## Mapa de Portas Tailscale Serve (`https://homelab.sua-tailnet.ts.net:<porta>`)

| Faixa | App | Porta HTTPS (Tailnet) | Porta Local (`127.0.0.1`) | Serviço | Acesso Amigos? |
|---|---|---:|---:|---|---|
| `8460` | **Dita Keyboard** (`dita`) | `8460` | `3140` | `voice-relay` (ditado, reescrita, figurinhas, clipboard) | Opcional (token próprio) |
| `8462` | *FieldPRO* | `8462` | — | Visualizador nowcast (reservado) | Não |
| `8470–8475` | **Vitrola** (`vitrola`) | `8470` | `4533` | Navidrome (OpenSubsonic / Streaming Lossless) | Sim (conta própria) |
| | | `8471` | `8686` | Lidarr (Admin) | Não |
| | | `8472` | `8337` | Beets Web (Admin) | Não |
| | | `8473` | `8088` | FileBrowser Music (Admin) | Não |
| | | `8474` | `8474` | Music Importer (Admin) | Não |
| | | `8475` | `8475` | Vitrola Web (Curadoria & Pareamento) | Opcional (somente leitura) |
| `8480–8482` | **Revela Photos** (`revela-photos`) | `8480` | `4880` | Revela Photos Hub (API + Web PWA + Pareamento + Streaming leve) | Sim (contas/álbuns compartilhados) |
| | | `8481` | `4881` | Revela Photos Media Worker (thumbnails, transcode HLS, EXIF/CLIP — interno ou status) | Não |
| | | `8482` | `4882` | Revela Photos Redundancy Status (sync homelab → Google Photos) | Não |
| `8490–8492` | **Matinê** (`matine`) | `8490` | `4990` | Matinê Hub (API + Web PWA + Pareamento + Watch Party WS) | Sim (contas/salas compartilhadas) |
| | | `8491` | `4991` | Matinê Streamer / Transcoder HLS (NVENC/VAAPI) | Via `8490` proxy |
| | | `8492` | `4992` | Matinê Cataloger / Importer (Admin) | Não |
| `8500–8502` | **Lume Books** (`lume-books`) | `8500` | `4318` / `4500` | Lume Books Tailnet API / Catálogo Web + KOSync (além de `books.example.com`) | Sim |
| `8510` | **Lobby** (`lobby`) | `8510` | `4510` | Portal Central, Pareamento Único (SSO), Descoberta na Tailnet e Convites de Amigos | Sim (escopo convite) |
| `8520–8522` | **Baú Drive** (`bau-drive`) | `8520` | `4520` | Baú Drive Hub (API + Web PWA + Pareamento + Arquivos & Busca Full-Text) | Sim (pastas/links compartilhados) |
| | | `8521` | `4521` | Baú Drive OCR / Indexer Worker (Tesseract, PDF text, deduplicação SHA-256) | Não |
| | | `8522` | `4522` | Baú Drive Redundancy Worker (rclone → Google Drive / S3 — status/admin) | Não |
| `8530–8532` | **Nota Bene** (`nota-bene`) | `8530` | `4530` | Nota Bene Hub (API + Vault Markdown + SQLite FTS5 + SSE + Web PWA + Pareamento) | Sim (notas/cadernos compartilhados) |
| | | `8531` | `4531` | Nota Bene Semantic Worker (embeddings & Q&A local via Ollama) | Não |
| | | `8532` | `4532` | Nota Bene Sync / Backup Admin | Não |
| `8540–8542` | **Folio** (`folio`) | `8540` | `4540` | Folio Hub (API + Web PWA + Readability + RSS/Newsletters + Pareamento) | Opcional (coleções compartilhadas) |
| | | `8541` | `4541` | Folio Media Worker (`yt-dlp`, arquivamento offline de vídeos/podcasts) | Não |
| | | `8542` | `4542` | Folio Bridges & Importer (exportação EPUB → Lume Books / vídeo → Matinê) | Não |
| `8550–8552` | **Almanaque** (`almanaque`) | `8550` | `4550` | Almanaque Hub (CalDAV / CardDAV + API + Web PWA + Pareamento) | Sim (agendas compartilhadas) |
| | | `8551` | `4551` | Almanaque Recurrence / Notification Worker (lembretes, convites `.ics`, sync Nota Bene) | Não |
| | | `8552` | `4552` | Almanaque Backup & Admin | Não |
| `8560–8562` | **Sarau** (`sarau`) — servidor **Acervo** (ver `docs/creative/sarau.md` e `sound-library.md`) | `8560` | `4560` | Sarau Acervo Hub (catálogo de samples/kits/instrumentos, área do usuário com projetos, blobs, previews, favoritos, cache de análise do Vitrola, Pareamento) — consumido pelos modos DJ, Pads e Estúdio do Sarau | Opcional (packs com licença compartilhável) |
| | | `8561` | `4561` | Sarau Acervo Worker (análise BPM/tom, conversão SFZ/SF2/DecentSampler, previews, jobs de stems) | Não |
| | | `8562` | `4562` | Sarau Acervo Admin / Import | Não |
| `8570–8572` | **Muro** (`muro`) | `8570` | `4570` | Muro Hub (sincronização de projetos `.muro`, biblioteca de pincéis/paletas/texturas, Web PWA, Pareamento) | Não |
| | | `8571` | `4571` | Muro Worker (reservado: vetorização, estêncil, timelapse no servidor) | Não |
| | | `8572` | `4572` | Muro Admin (reservado) | Não |
| `8580–8582` | **Esteira** (`esteira`) | `8580` | `4580` | Esteira Hub (git push HTTPS, API de runs/atestados, logs, Pareamento) | Não |
| | | `8581` | `4581` | Esteira Runner (reservado) | Não |
| | | `8582` | `4582` | Esteira Admin (reservado; admin real é socket unix local) | Não |
| `8590–8592` | **AltSpace** (`altspace`) | `8590` | `4590` | AltSpace Companion Hub (API + SSE + Web PWA + Pareamento v2 + SSO Lobby: foco de janelas, layouts por desktop, gestos sincronizados e apps remotos no Mac) | Não |
| | | `8591` | `4591` | Reservada | Não |
| | | `8592` | `4592` | Reservada | Não |
| `8640–8649` | **Enxame** (`enxame`) | `8640` | `4640` | Enxame Server (controlador: fila, regras, API + SSE, Web PWA, Pareamento) | Não |
| | | `8641` | `4641` | Enxame Node (agente de download por nó; só aceita o controlador pareado) | Não |
| | | `8642–8649` | `4642–4649` | Reservadas | Não |

> **Engine Room** (`engine-room`, pasta `apps/engine-room`) opera como painel/agente de infraestrutura sem porta pública de cliente para amigos. O antigo **Network Console** foi descontinuado.

## Loopback dos apps desktop (só na máquina do cliente)

O shell desktop ([desktop-shell.md](desktop-shell.md)) serve a UI e o proxy autenticado em `127.0.0.1:<40000 + porta Tailnet do app>`. A porta fixa mantém a origem da webview estável. Faixa reservada: **`48460–48649`**. Nada nessa faixa é exposto pelo `tailscale serve`.

| App | Porta loopback |
|---|---:|
| Nota Bene | `48530` |
| Revela Photos | `48480` |
| Esteira | `48580` |

## Regras para Novos Serviços

1. Reserve uma faixa contígua de 3–5 portas no próximo bloco livre (**`8590+`**) antes de implementar.
2. Separe sempre a **porta voltada a clientes/amigos** (`*0`) das **portas administrativas/workers** (`*1`, `*2`).
3. Todo serviço deve expor `GET /healthz` (`{"ok":true}`) e `GET /.well-known/suite-service.json`.
