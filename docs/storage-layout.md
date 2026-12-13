# Layout de Armazenamento do SelfStream Hub (`SUITE_DATA_ROOT`)

Convenção para guardar acervos e dados persistentes dos apps do **SelfStream Hub** num **disco de dados dedicado**, separado do sistema e do código. Vale para execução nativa (systemd) e para Docker Compose.

---

## 1. Convenção

- `SUITE_DATA_ROOT` é a raiz do disco de dados da suite (ex.: `/srv/suite-data`). É uma **convenção de documentação**: cada app recebe o próprio caminho pela sua variável (tabela abaixo); Sarau, Muro e Esteira também aceitam `SUITE_DATA_ROOT` como padrão e usam `<SUITE_DATA_ROOT>/<slug>` quando a variável própria não está definida.
- **Uma subpasta por app**, usando o slug canônico do app: `<SUITE_DATA_ROOT>/<slug>/`.
- Dentro de apps com acervo (**Lume Books**, **Vitrola**, **Matinê**), as pastas de mídia ficam na raiz do app e o estado interno do app vai em pastas com prefixo `_` (ex.: `_catalogo/`, `_dados/`).
- Nos demais apps, a subpasta do app **é** o diretório de dados (`*_DATA_DIR`); o próprio app cria a estrutura interna.
- Caminhos absolutos pessoais entram apenas no `.env` local / flavor `personal`, nunca no código ou nos exemplos públicos.

```text
<SUITE_DATA_ROOT>/
├── lume-books/     # livros/, quadrinhos/, idiomas/, _convertidos-xteink/, _catalogo/
├── vitrola/        # library/, inbox/, downloads/
├── matine/         # filmes/, series/, documentarios/, inbox/, _dados/
├── revela-photos/  # diretório de dados do Revela Photos
├── bau-drive/      # diretório de dados do Baú Drive
├── folio/          # diretório de dados do Folio
├── nota-bene/      # diretório de dados do Nota Bene
├── almanaque/      # diretório de dados do Almanaque
├── sarau/          # diretório de dados do Sarau (Acervo: biblioteca de sons, área criativa, cache de análise)
├── muro/           # diretório de dados do Muro (projetos .muro, revisões, lixeira, biblioteca de pincéis/paletas/texturas)
└── esteira/        # diretório de dados do Esteira (repos bare, runs, blobs de artefatos, workspaces de build, segredos)
```

### Compatibilidade de pastas legadas (pasta legada → slug novo)

Instalações existentes que usam os nomes de pasta anteriores continuam aceitas sem interrupção até que você migre o diretório usando o procedimento `rsync -aHAX` descrito na seção 3 (e atualize a variável correspondente no `.env` / drop-in systemd):

| Pasta legada (`<SUITE_DATA_ROOT>/...`) | Slug novo (`<SUITE_DATA_ROOT>/...`) | App |
|---|---|---|
| `biblioteca/` | `lume-books/` | **Lume Books** |
| `discoteca/` | `vitrola/` | **Vitrola** |
| `cinemateca/` | `matine/` | **Matinê** |
| `fototeca/` | `revela-photos/` | **Revela Photos** |
| `arquivoteca/` | `bau-drive/` | **Baú Drive** |
| `hemeroteca/` | `folio/` | **Folio** |
| `caderno/` | `nota-bene/` | **Nota Bene** |
| `agenda/` | `almanaque/` | **Almanaque** |

## 2. Variáveis por app

> Os nomes das variáveis de ambiente abaixo permanecem inalterados nesta fase; os agentes de cada app introduzirão aliases com os novos nomes mantendo compatibilidade retroativa.

| App | Nativo / systemd | Docker Compose (caminho no host) | Subpastas esperadas |
|---|---|---|---|
| **Lume Books** | `BIBLIOTECA_LIBRARY_ROOT=<SUITE_DATA_ROOT>/lume-books` (padrão: pasta acima do app) | — | `livros/`, `quadrinhos/`, `idiomas/`, `_convertidos-xteink/`, `_catalogo/` |
| **Vitrola** | `MUSIC_ROOT=<SUITE_DATA_ROOT>/vitrola` (no `.env` da stack; lido também por `auto-import-cron.sh` e `sync-podcasts.py`) | `MUSIC_ROOT` (obrigatória) | `library/` (com `playlists/`, `Podcasts/`), `inbox/`, `downloads/` |
| **Matinê** | `CINEMATECA_MOVIES_DIRS=<…>/matine/filmes,<…>/matine/documentarios`, `CINEMATECA_SERIES_DIRS=<…>/matine/series`, `CINEMATECA_DATA_DIR=<…>/matine/_dados` | `HOST_MOVIES_DIR`, `HOST_SERIES_DIR`, `HOST_DOCUMENTARIES_DIR`, `CINEMATECA_HOST_DATA_DIR`, `CINEMATECA_HOST_HLS_CACHE_DIR` | `filmes/`, `series/`, `documentarios/`, `inbox/`, `_dados/` |
| **Revela Photos** | `FOTOTECA_DATA_DIR=<SUITE_DATA_ROOT>/revela-photos` | `FOTOTECA_HOST_DATA_DIR` | `library/`, `cache/`, `tmp/`, `fototeca.sqlite`, `devices.json` |
| **Baú Drive** | `ARQUIVOTECA_DATA_DIR=<SUITE_DATA_ROOT>/bau-drive` | `ARQUIVOTECA_HOST_DATA_DIR` | `blobs/`, `uploads/`, `arquivoteca.sqlite`, `devices.json` |
| **Folio** | `DATA_DIR=<SUITE_DATA_ROOT>/folio` | `HEMEROTECA_HOST_DATA_DIR` | `assets/`, `videos/`, `hemeroteca.db`, `devices.json` |
| **Nota Bene** | `CADERNO_DATA_DIR=<SUITE_DATA_ROOT>/nota-bene` | `CADERNO_HOST_DATA_DIR` | `vault/`, `attachments/`, `caderno.db`, `devices.json` |
| **Almanaque** | `AGENDA_DATA_DIR=<SUITE_DATA_ROOT>/almanaque` | `AGENDA_HOST_DATA_DIR` | `agenda.db`, `devices.json` |
| **Sarau** | `SARAU_DATA_DIR=<SUITE_DATA_ROOT>/sarau` (padrão quando `SUITE_DATA_ROOT` está definido) | bind mount em `/data` (imagem do `apps/sarau/server/Dockerfile`) | `blobs/`, `inbox/`, `tmp/`, `sarau.sqlite`, `devices.json` |
| **Muro** | `MURO_DATA_DIR=<SUITE_DATA_ROOT>/muro` (padrão quando `SUITE_DATA_ROOT` está definido; sem nenhum dos dois, `./data`) | volume em `/var/lib/muro` (imagem do `apps/muro/Dockerfile`, uid 65532) | `projects/`, `trash/`, `library/`, `tmp/`, `devices.json` |
| **Esteira** | `ESTEIRA_DATA_DIR=<SUITE_DATA_ROOT>/esteira` (padrão quando `SUITE_DATA_ROOT` está definido) | — | `repos/`, `runs/`, `blobs/`, `work/`, `secrets/`, `esteira.db`, `devices.json` |

Nos composes, a variável `*_HOST_DATA_DIR` vazia mantém o volume nomeado de antes; preenchida, vira bind mount do caminho no host.

**Pontes entre apps:** o **Folio** copia vídeos para o **Matinê** quando `CINEMATECA_MOVIES_DIR` aponta para uma pasta gravável que o Matinê também indexa. Na convenção: `CINEMATECA_MOVIES_DIR=<SUITE_DATA_ROOT>/matine/inbox`, com `inbox` incluída em `CINEMATECA_MOVIES_DIRS`.

## 3. Cuidados

- **Sandbox do systemd:** as units com `ProtectSystem=strict` (Matinê, Baú Drive, Folio, Nota Bene, Almanaque) só gravam nos caminhos de `ReadWritePaths`/`StateDirectory`. Ao mudar o diretório de dados, crie um drop-in (`systemctl edit <app>` ou `systemctl --user edit <app>`) com `Environment=` e `ReadWritePaths=<SUITE_DATA_ROOT>/<slug>`.
- **Lume Books e symlinks:** `safeFile` resolve links simbólicos e recusa arquivos fora da raiz. Mova a raiz inteira (`BIBLIOTECA_LIBRARY_ROOT` ou bind mount), nunca subpastas por symlink.
- **Montagem:** monte o disco por UUID no `fstab` (com `nofail` se o sistema precisar subir sem ele) e garanta que o usuário do serviço (ou `PUID`/`PGID` dos contêineres) seja dono de `<SUITE_DATA_ROOT>/<slug>`.
- **Migração:** pare o serviço, copie com `rsync -aHAX`, aponte a variável, recrie/reinicie e confira; só então apague o local antigo.
- **Backup:** `<SUITE_DATA_ROOT>` é o único lugar a copiar para preservar acervos e estado; caches (`matine` HLS, `revela-photos/cache`) podem ser excluídos do backup.

## 4. Valores reais do servidor pessoal

Valores reais de montagem, UUIDs e caminhos operacionais do homelab ficam exclusivamente no flavor `personal` local (fora dos arquivos públicos versionados).
