# Acervo de Sons (biblioteca central de samples, kits e instrumentos)

> **Estado:** MVP do servidor implementado em `apps/sarau/server` (2026-11-25); itens marcados P1/P2 ainda não.
> **Produto:** o Acervo é o **componente de servidor do Sarau** (DJ, Pads e DAW unificados num app: `sarau`, `org.selfstream.sarau`, esquema `sarau://`). Não é um app separado: o manifesto declara `app: "sarau"`.
> **Consumidores:** DAW (`daw.md`), Pad/MPC (`pads.md`) e DJ (`dj.md`: samples dos pads, stems e análise da biblioteca do Vitrola).
> **Motor:** a análise (BPM, tom, onsets, loudness, picos) usa o crate `ssa-analysis` do motor (`audio-engine.md` §2), o mesmo dos clientes.

## 1. Decisão: serviço próprio, não extensão do Baú Drive

| Critério | Extensão do Baú Drive | Serviço próprio (**recomendado**) |
|---|---|---|
| Domínio | Documentos genéricos, OCR, versões | Áudio: BPM, tom, preview, formatos de instrumento, licença por pack |
| Indexação | FTS5 de texto | Facetas numéricas (BPM, tom, duração), tags hierárquicas, similaridade |
| Workers | OCR/Tesseract | Análise de áudio, conversão de instrumentos, previews Opus, separação de stems |
| Escala de arquivos | Milhares de documentos | Centenas de milhares de samples pequenos |
| Acoplamento | Mistura dois domínios num app maduro | Cada app com dono claro |

O Acervo reaproveita **ideias** do Baú Drive (blobs por SHA-256, upload em chunks, dedupe, cache offline) e importa pastas do Baú Drive, mas não depende dele em execução.

**Escopo ampliado (proposta, depende da Q10 de `daw.md`):** o Acervo é o **hub criativo** da suite, com três áreas:
1. **Biblioteca curada** (packs, somente leitura para clientes; amigos conforme licença), seções 4 e 5.2;
2. **Área do usuário**: kits, programas, presets, coleções e **projetos** da DAW, do Pad e do DJ (sets), seção 5.6. Atende o pedido de `pads.md` §3.2 e evita um servidor por app criativo;
3. **Jobs** de análise e stems, inclusive a análise da biblioteca do Vitrola pedida pelo DJ (`dj.md` §7), seções 5.5 e 5.7.

O Baú Drive recebe só **exportações** (WAV/FLAC/stems) por ação explícita "Salvar no Baú".

Linguagem do servidor: **Rust** (axum + SQLite), seguindo a direção da suite e porque o `ssa-analysis` já é Rust. Usa o `packages/kit-rs` para Pairing v2 e o manifesto de descoberta.

## 2. Portas (registradas em `docs/ports-and-routes.md`)

| Porta tailnet | Local | Serviço | Amigos? |
|---|---|---|---|
| `8560` | `4560` | Acervo Hub: API de catálogo, blobs, previews, favoritos, pareamento, web de curadoria | Opcional (packs com licença que permite compartilhar) |
| `8561` | `4561` | Acervo Worker: análise, conversão de instrumentos, previews, jobs de stems | Não |
| `8562` | `4562` | Acervo Admin/Import: importação de packs, reindexação, cotas | Não |

## 3. Armazenamento (`<SUITE_DATA_ROOT>/sarau/`)

```text
<SUITE_DATA_ROOT>/sarau/
├── sarau.sqlite (+ -wal/-shm)   # catálogo, tags, jobs, favoritos, coleções, área do usuário (revisões), cache de análise do Vitrola
├── devices.json                 # aparelhos pareados (só hash SHA-256 dos tokens, 0600)
├── blobs/<ab>/<cdef…>           # conteúdo por SHA-256: originais importados, mídia do usuário, picos (deduplicado)
├── inbox/                       # solte .zip/pastas aqui e chame POST /v1/admin/inbox/import (vão para inbox/_imported/)
└── tmp/                         # uploads em andamento (gravação temporária + rename atômico; fora do backup)
```

Variável: `SARAU_DATA_DIR` (padrão `<SUITE_DATA_ROOT>/sarau`). Os originais importados ficam em `blobs/` (não há pasta `packs/` separada), então o backup cobre `sarau.sqlite`, `devices.json` e `blobs/`; `tmp/` e `inbox/_imported/` podem ficar de fora.

## 4. Tipos de item

| Tipo | Formatos aceitos | O que o servidor produz |
|---|---|---|
| `sample` (one-shot) | WAV, AIFF, FLAC, MP3, OGG | preview Opus 96 kb/s, picos, BPM/tom quando aplicável, loudness, classificação (kick/snare/hat… heurística + tags do pack) |
| `loop` | idem | + BPM, compasso estimado, tom, marcadores de transiente |
| `kit` (drum kit) | pasta com mapa, **SFZ**, kit do Pad, DecentSampler | manifesto normalizado `.ssinst` |
| `instrument` (multisample) | **SFZ**, **SF2/SF3**, **DecentSampler (`.dspreset`)**, EXS24 (só leitura de mapa, P3) | manifesto normalizado `.ssinst` (zonas, envelopes, round-robin) + samples referenciados por SHA-256 |
| `preset` | presets do motor nativo, `.vstpreset`, `.clap-preset`, `.aupreset` | metadados (plugin alvo, formato) |
| `ir` (resposta a impulso) | WAV/AIFF/FLAC | preview curto, canais, duração |
| `midi` | `.mid` (grooves, progressões) | BPM, compasso, tom estimado |
| `kontakt` | `.nki`/bibliotecas Kontakt | **só armazenamento e catálogo.** Não há leitura nativa: formato proprietário e, nas bibliotecas comerciais, cifrado. Tocar só pelo plugin Kontakt no desktop, com licença do usuário |

**Formato normalizado `.ssinst`:** JSON versionado (zonas: tecla baixa/alta, raiz, velocity, round-robin, loop, afinação, ganho; envelopes e filtro básicos; referências `sha256` aos samples). O servidor converte SFZ/SF2/DecentSampler para `.ssinst`, então **o cliente só precisa de um carregador**. O original continua disponível para quem quiser o arquivo bruto. Opcodes SFZ não suportados entram em `warnings` no item.

## 5. Contrato da API (v1)

Autenticação: token por aparelho do **Pairing v2** (`docs/pairing-protocol.md`), em `Authorization: Bearer`. Escopos: `acervo:read`, `acervo:write` (favoritos/coleções), `acervo:import`, `acervo:admin`. Amigos recebem só `acervo:read` restrito aos packs compartilhados.

### 5.1 Descoberta

`GET /.well-known/suite-service.json`

```json
{
  "suite": "selfstream",
  "schemaVersion": 1,
  "app": "sarau",
  "displayName": "Sarau",
  "version": "0.1.0",
  "pairing": { "version": 2, "scheme": "sarau://pair", "claimPath": "/v1/pair/claim" },
  "capabilities": ["acervo.catalog", "acervo.blobs", "acervo.import", "acervo.favorites-sync", "acervo.user-area", "acervo.vitrola-analysis", "acervo.audio-analysis"],
  "healthPath": "/healthz",
  "license": "AGPL-3.0-or-later",
  "links": { "repository": "https://github.com/BarretoDiego/sarau" }
}
```

O manifesto lista só o que está disponível. O mapa completo, inclusive o que ainda não existe, sai de `GET /v1/capabilities` (com token): `acervo.stems`, `acervo.previews-opus`, `acervo.instrument-normalize` e `acervo.vitrola-library-scan` ficam `false` no MVP. `acervo.audio-analysis` some quando o servidor é compilado sem a feature `analysis`.

### 5.2 Catálogo

| Método e rota | Descrição |
|---|---|
| `GET /v1/packs?q=&tag=&license=&cursor=` | Lista packs (nome, autor, licença, contagem por tipo, capa, tamanho) |
| `GET /v1/packs/:packId` | Detalhe do pack |
| `GET /v1/packs/:packId/manifest` | Lista completa `{itemId, path, sha256, size, type}` para baixar o pack inteiro |
| `GET /v1/items?q=&type=&tags=&bpmMin=&bpmMax=&key=&scale=&durMax=&pack=&fav=&sort=&cursor=` | Busca facetada; `key` em notação `A`, `F#`…, `scale` `major`/`minor`; aceita BPM em dobro/metade (`bpmHalfDouble=1`) |
| `GET /v1/items/:itemId` | Item completo (schema abaixo) |
| `GET /v1/items/:itemId/preview` | **MVP:** transmite o arquivo original (com `Range`, cabeçalho `X-Sarau-Preview: original`). Opus 96 kb/s e frase pré-renderizada para instrumentos ficam para P2 |
| `GET /v1/items/:itemId/peaks` | Picos multi-resolução (formato do `ssa-analysis`) |
| `GET /v1/items/:itemId/similar?limit=` | Itens parecidos (P2: embeddings de áudio locais) |
| `GET /v1/blobs/:sha256` | Conteúdo imutável; `ETag` = sha256, `Cache-Control: immutable`, `Range` |
| `GET /v1/tags?prefix=` | Árvore de tags com contagem |
| `GET /v1/changes?since=<cursor>` | Feed incremental (itens novos/alterados/removidos, favoritos, coleções) para sincronizar o índice local |

Schema de item (resumo):

```json
{
  "id": "itm_01JD…",
  "packId": "pck_01JD…",
  "type": "loop",
  "name": "Dusty Rhodes 92 Am",
  "path": "Loops/Keys/dusty_rhodes_92_Am.wav",
  "sha256": "9f2c…",
  "size": 4210334,
  "format": { "container": "wav", "sampleRate": 44100, "channels": 2, "bits": 24, "durationMs": 10434 },
  "analysis": { "bpm": 92.0, "bpmConfidence": 0.94, "key": "A", "scale": "minor", "lufs": -14.2, "onsets": 46, "analyzer": "ssa-analysis 0.3.0" },
  "tags": ["keys/rhodes", "lofi", "loop"],
  "license": { "id": "royalty-free", "attribution": null, "shareWithFriends": false },
  "derived": { "previewSha256": "…", "peaksSha256": "…", "instrumentSha256": null },
  "warnings": []
}
```

### 5.3 Favoritos e coleções (sincronizados entre aparelhos)

| Método e rota | Descrição |
|---|---|
| `GET /v1/me/favorites` | Favoritos do usuário (não do aparelho) |
| `PUT /v1/me/favorites/:itemId` / `DELETE …` | Idempotentes |
| `GET/POST /v1/me/collections`, `PATCH/DELETE /v1/me/collections/:id` | Coleções (ex.: "kit do projeto X") |
| `PUT /v1/me/collections/:id/items/:itemId` | Adiciona item |

### 5.4 Importação

| Método e rota | Descrição |
|---|---|
| `POST /v1/imports` | Corpo: `{source: "upload" \| "url" \| "inbox" \| "bau-drive", …}`; upload em chunks (mesmo esquema de upload do Baú Drive: `POST` cria, `PATCH` envia partes com SHA-256, `GET` consulta) |
| `GET /v1/imports/:id` | Estado do job: extraindo → indexando → analisando → pronto, com erros por arquivo |
| `POST /v1/items/:itemId/reanalyze` | Refaz análise (ex.: nova versão do analisador) |

Regras de importação: o usuário declara a **licença do pack** (CC0, CC-BY com atribuição, royalty-free comercial, uso pessoal, desconhecida). Sem licença declarada, o pack fica privado e não vai para amigos. Packs comprados ficam só no homelab do comprador. Não há download automático de lojas de terceiros (Splice e similares têm termos próprios); o usuário baixa e solta no `inbox/` ou envia pelo app.

### 5.5 Jobs de stems (P2, opcional)

> **MVP:** `POST /v1/jobs/stems` responde `501` com `{"capability": "acervo.stems", "available": false}`. O contrato abaixo vale para quando for implementado.

`POST /v1/jobs/stems` com `{source: {vitrolaSongId | itemId | blobSha256}, model: "htdemucs" | "htdemucs_ft" | …, stems: 4|6}` → `202 {jobId}`, progresso por SSE em `GET /v1/jobs/:id/events`, no worker 8561 (GPU do homelab quando houver). O resultado vira itens do tipo `loop`/`sample` num pack privado **"Stems gerados"**, com vínculo à faixa de origem do Vitrola e `shareWithFriends: false` fixo (direitos autorais). Cache por `sha256 do original + modelo + versão`: o segundo pedido da mesma faixa sai na hora. DAW, Pad e DJ consomem os mesmos stems.

**Acesso ao original do Vitrola:** o worker baixa via OpenSubsonic com uma **conta de serviço** só de leitura (recomendação de `pads.md` §3.3), o que funciona com o Vitrola em outro nó. Não lê o `MUSIC_ROOT` direto.

Ver o risco de licença dos pesos em `audio-engine.md` §12; o usuário instala o modelo, o app não o distribui.

### 5.6 Área do usuário: kits, presets e projetos

| Método e rota | Descrição |
|---|---|
| `POST /v1/me/items` | Cria item do usuário (kit, programa, preset, sample gravado), com blobs já enviados por `PUT /v1/blobs/:sha256` |
| `PUT /v1/blobs/:sha256` | Upload endereçado por conteúdo, resumível (`Content-Range`); o servidor confere o hash; `HEAD` diz se já existe (dedupe) |
| `GET /v1/me/projects?app=sarau\|batuque\|agulha` | Projetos do usuário por app |
| `PUT /v1/me/projects/:projectId` | Grava nova revisão do `project.json` com `If-Match: <rev>`; conflito → `409` com a revisão atual |
| `GET /v1/me/projects/:projectId/revisions` / `…/revisions/:rev` | Histórico de versões (snapshots) |
| `GET /v1/me/projects/:projectId/manifest` | Lista de blobs referenciados (para baixar o que falta no aparelho) |
| `POST /v1/me/projects/:projectId/lease` / `DELETE …` | Trava de edição por aparelho com validade (renovada pelo app); o segundo aparelho abre só leitura e oferece "duplicar" |

Projetos **não** vão para amigos no MVP. A coleta de lixo de blobs só remove o que nenhum item, projeto ou revisão referencia, depois de um período de carência.

Armazenamento: metadados e revisões no `sarau.sqlite` (por usuário); mídia no mesmo `blobs/` deduplicado. Sem `If-Match` num projeto existente → `428`; revisão velha → `409` com a atual; trava de outro aparelho → `423`; blob referenciado ausente → `422 missing_blobs`. Os mesmos contratos valem para `GET/POST /v1/me/items` e `GET/PUT/DELETE /v1/me/items/:id` (kits, programas, presets, samples, instrumentos).

### 5.7 Análise da biblioteca do Vitrola (pedido do DJ)

O cache é chaveado por `songId + fileSha256 + analyzerVersion`. O corpo `analysis` é o JSON do cliente (formato proposto em `dj.md` §2.6: BPM, beatgrid, tom, waveform de 3 bandas, loudness, cues); o servidor guarda e devolve sem reinterpretar.

| Método e rota | Descrição |
|---|---|
| `PUT /v1/vitrola-analysis/:songId` | `{fileSha256, analyzerVersion, analysis}`; `201` se novo, `200` se substituiu. Só aparelhos de dono |
| `GET /v1/vitrola-analysis/:songId?fileSha256=&analyzerVersion=` | Resultado mais recente que bate com os filtros, ou `404` |
| `POST /v1/vitrola-analysis/batch` | `{ids: [...até 1000], fileSha256?: {songId: sha}, analyzerVersion?}` → `{results: {songId: entrada}, missing: [...]}`; hash diferente conta como `missing` (arquivo mudou) |
| `GET /v1/vitrola-analysis?since=<cursor>&limit=` | Sincronização incremental (`entries`, `cursor`, `hasMore`) para o DJ ter tudo offline |
| `POST /v1/jobs/analyze-vitrola` | **P1, responde `501`** (`acervo.vitrola-library-scan: false`). Quando existir, o worker lista a biblioteca por `getAlbumList2`/`search3` com conta de serviço só leitura e roda o mesmo `ssa-analysis` dos clientes |

Fluxo no MVP: o cliente pede o lote; o que vier em `missing` ele analisa localmente e envia com `PUT`, então o segundo aparelho não reanalisa. O MVP aceita qualquer `analyzerVersion` (vira parte da chave) em vez de rejeitar versões diferentes.

## 6. Cliente: cache sob demanda com cota

- Índice local (SQLite) espelhado por `GET /v1/changes`: busca funciona offline sobre o que já foi indexado; o preview exige rede ou cache.
- Blobs em cache **por SHA-256**, compartilhado entre DAW e Pad quando forem o mesmo app ou tiverem App Group/`sharedUserId` (iOS: App Group `group.org.selfstream.creative`; Android: diretório exportado por `ContentProvider`).
- **Cota por aparelho**, configurável (padrão: iPad 8 GB, iPhone/Android 3 GB, desktop 30 GB), com despejo LRU.
- **Fixado (pin):** itens usados em projetos abertos e kits marcados "manter offline" não são despejados.
- Projetos referenciam itens como `acervo:<itemId>@<sha256>`. Se o blob não estiver no cache, o motor carrega quando chegar (com aviso na faixa); "Coletar e salvar" copia os blobs para dentro do projeto para levar a outro lugar.
- Downloads em lote pelo `manifest` do pack, com retomada por `Range`.

## 7. Web de curadoria (8560)

PWA simples para o dono: importar, etiquetar, corrigir BPM/tom, declarar licenças, ver espaço por pack e compartilhar packs com amigos. A navegação rica fica nos apps (DAW e Pad), com preview sincronizado ao andamento do projeto.

## 8. Critérios de aceite do MVP do Acervo (junto da Fase 1 da DAW)

1. Importar um pack de 5.000 samples (WAV/FLAC) em menos de 10 min num homelab comum, com BPM/tom para loops e previews prontos.
2. Busca facetada (tipo + tag + BPM ±3 + tom) responde em < 150 ms no servidor com 200 mil itens.
3. SFZ (subconjunto: regiões, chaves, velocity, round-robin `seq_*`, loop, ampeg) e SF2 convertem para `.ssinst` e tocam iguais no Pad e na DAW (render dourado).
4. Favoritar no iPad aparece no Mac em < 5 s com ambos online.
5. Cota respeitada: encher o cache além do limite despeja LRU sem tirar itens fixados.
6. Amigo pareado vê apenas os packs marcados como compartilháveis.
