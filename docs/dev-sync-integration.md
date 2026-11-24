# Integração do SelfStream Hub com o `dev-sync` (Mac ⇄ Homelab)

Este documento explica como o workspace **`suite`** e todos os seus **11 apps** (mais o **Portal** institucional) ficam registrados e sincronizados no sistema **`dev-sync`** (`~/.local/share/dev-sync`) entre `diego-mac` e `seu-homelab`, sem quebrar os caminhos legados nem o sync existente.

---

## 1. Como o `dev-sync` Funciona

O `dev-sync` mantém `~/Developer` espelhado entre Mac e Homelab usando **três mecanismos mutuamente exclusivos** (ver `~/.local/share/dev-sync/README.md`):

| Tipo de Pasta | Mecanismo | Arquivo de Configuração | Regra Crítica |
|---|---|---|---|
| **Repo Git com remote** (GitHub/Bitbucket) | Remote é a fonte da verdade (`git push` / `git pull` manual; faltou de um lado → `bin/dev-sync-clone`) | Automático via `repo-survey.sh` | **NUNCA** colocar em `folders.txt` (Syncthing ignora `.git`) |
| **Repo Git sem remote público** | Espelho bare em `seu-homelab:~/git-mirrors/<rel>.git` (remote `homelab`, push fast-forward diário; divergências vão para `divergent/<host>/<branch>`) | `~/.local/share/dev-sync/mirrors.txt` | Nunca sobrescreve nem mexe na working tree |
| **Pasta sem Git** | Syncthing bidirecional pela tailnet com `.stversions` (30 dias) | `~/.local/share/dev-sync/folders.txt` + `bin/st-apply` nas duas máquinas | Apenas pastas sem `.git` |

> **Regra de ouro do `dev-sync`**: **NUNCA** adicione `suite/` nem qualquer repositório dentro de `suite/apps/*` ao `folders.txt` do Syncthing! Todos os apps são repositórios Git independentes e sincronizam exclusivamente por **remote GitHub** ou **espelho bare (`mirrors.txt`)**.

---

## 2. Mapa Atual dos 11 Apps + Raiz + Portal no `dev-sync`

| App | Caminho canônico (`~/Developer/...`) | Symlink de retrocompatibilidade (Mac) | Mecanismo `dev-sync` | Status |
|---|---|---|---|---|
| **SelfStream Hub** | `suite` | — | `mirrors.txt` *(ou GitHub `BarretoDiego/suite`)* | Registrado em `mirrors.txt` |
| **Lobby** | `suite/apps/nucleo` | — | `mirrors.txt` *(ou GitHub)* | Registrado em `mirrors.txt` |
| **Revela Photos** | `suite/apps/fototeca` | — | `mirrors.txt` *(ou GitHub)* | Registrado em `mirrors.txt` |
| **Matinê** | `suite/apps/cinemateca` | — | `mirrors.txt` *(ou GitHub)* | Registrado em `mirrors.txt` |
| **Baú Drive** | `suite/apps/arquivoteca` | — | `mirrors.txt` *(ou GitHub)* | Registrado em `mirrors.txt` |
| **Nota Bene** | `suite/apps/caderno` | — | `mirrors.txt` *(ou GitHub)* | Registrado em `mirrors.txt` |
| **Folio** | `suite/apps/hemeroteca` | — | `mirrors.txt` *(ou GitHub)* | Registrado em `mirrors.txt` |
| **Almanaque** | `suite/apps/agenda` | — | `mirrors.txt` *(ou GitHub)* | Registrado em `mirrors.txt` |
| **Portal** | `suite/apps/portal` | — | `mirrors.txt` *(ou GitHub)* | Registrado em `mirrors.txt` |
| **Dita Keyboard** | `suite/apps/dita` | `open-source/voice-keyboard -> suite/apps/dita` | `mirrors.txt` via `open-source/voice-keyboard` (`git-mirrors/open-source/voice-keyboard.git`) | **Preservado** (zero quebra no espelho existente!) |
| **Lume Books** | `suite/apps/biblioteca` | `personal/biblioteca -> suite/apps/biblioteca` | Remote GitHub (`BarretoDiego/biblioteca`) | **Já coberto** |
| **Engine Room** | `suite/apps/homelab` | `personal/homelab -> suite/apps/homelab` | Remote GitHub (`BarretoDiego/homelab`) | **Já coberto** |
| **Vitrola** | `suite/apps/discoteca` | Symlink temporário → `~/.t3/scratch/...` | Fora do `dev-sync` enquanto for scratch | Promover após fim da thread ativa (ver [discoteca-migration.md](discoteca-migration.md)) |

> O antigo **Network Console** (`suite/apps/network-console`) foi descontinuado e não faz mais parte do catálogo do SelfStream Hub (o symlink legado em `personal/network-console` permanece preservado no disco).

---

## 3. Sincronização Imediata via Espelhos Bare (`mirrors.txt` — já configurado)

O arquivo `~/.local/share/dev-sync/mirrors.txt` (sincronizado automaticamente entre Mac e Homelab pelo Syncthing `dev-sync`) já inclui a raiz `suite` e os novos repositórios locais sem remote público:

```text
# SelfStream Hub (remover daqui quando ganharem remote origin no GitHub)
suite
suite/apps/nucleo
suite/apps/fototeca
suite/apps/cinemateca
suite/apps/arquivoteca
suite/apps/caderno
suite/apps/hemeroteca
suite/apps/agenda
suite/apps/portal
```

> **Por que mantivemos `open-source/voice-keyboard` em `mirrors.txt`?**
> Porque o espelho bare já existente no homelab é `~/git-mirrors/open-source/voice-keyboard.git` e o remote `homelab` dentro de `suite/apps/dita` aponta para ele. Como `~/Developer/open-source/voice-keyboard` é symlink para `~/Developer/suite/apps/dita`, o `dev-sync-mirror` continua sincronizando o **Dita Keyboard** sem criar um espelho duplicado nem exigir reconfiguração imediata no homelab.

### Passo 1 — Ativar os espelhos bare no Homelab (quando as threads paralelas concluírem os commits iniciais)

```bash
# Simulação segura (não altera nada)
~/.local/share/dev-sync/bin/dev-sync-mirror --dry-run \
  suite suite/apps/nucleo suite/apps/fototeca suite/apps/cinemateca \
  suite/apps/arquivoteca suite/apps/caderno suite/apps/hemeroteca \
  suite/apps/agenda suite/apps/portal

# Executar espelhamento fast-forward real
~/.local/share/dev-sync/bin/dev-sync-mirror \
  suite suite/apps/nucleo suite/apps/fototeca suite/apps/cinemateca \
  suite/apps/arquivoteca suite/apps/caderno suite/apps/hemeroteca \
  suite/apps/agenda suite/apps/portal
```

### Passo 2 — Criar o checkout espelhado em `~/Developer/suite` no Homelab

```bash
ssh homelab '
  set -euo pipefail
  mkdir -p ~/Developer/suite/apps

  # Clonar a raiz e os novos repos a partir dos espelhos bare locais
  for rel in suite suite/apps/nucleo suite/apps/fototeca suite/apps/cinemateca \
             suite/apps/arquivoteca suite/apps/caderno suite/apps/hemeroteca \
             suite/apps/agenda suite/apps/portal; do
    [ -e "$HOME/Developer/$rel/.git" ] && continue
    [ -d "$HOME/git-mirrors/$rel.git" ] || continue
    git clone -o homelab "$HOME/git-mirrors/$rel.git" "$HOME/Developer/$rel"
  done

  # Alinhar os apps já existentes no homelab via symlink (sem duplicar checkouts nem quebrar T3)
  [ -e ~/Developer/suite/apps/dita ] || ln -sfn ~/Developer/open-source/voice-keyboard ~/Developer/suite/apps/dita
  [ -e ~/Developer/suite/apps/homelab ] || ln -sfn ~/Developer/personal/homelab ~/Developer/suite/apps/homelab
  [ -e ~/Developer/suite/apps/biblioteca ] || ln -sfn ~/Developer/personal/biblioteca/catalogo-web ~/Developer/suite/apps/biblioteca
'
```

---

## 4. Transição Futura para GitHub (`origin`) + `dev-sync-clone`

Quando cada app passar na auditoria (`node scripts/suite-audit.mjs`) e for publicado em `github.com/BarretoDiego/<app>`:

1. Crie o repositório no GitHub e adicione `origin`:
   ```bash
   cd ~/Developer/suite/apps/<pasta>
   gh repo create BarretoDiego/<app> --private --source=. --remote=origin --push
   ```
2. Remova a linha correspondente (`suite/apps/<pasta>`) de `~/.local/share/dev-sync/mirrors.txt`.
3. No homelab, adicione o mesmo remote `origin` (ou clone via `bin/dev-sync-clone` se ainda não existir lá):
   ```bash
   ssh homelab "git -C ~/Developer/suite/apps/<pasta> remote add origin git@github.com:BarretoDiego/<app>.git && git -C ~/Developer/suite/apps/<pasta> fetch origin"
   ```
4. Para o **Vitrola**, após concluir [discoteca-migration.md](discoteca-migration.md), use diretamente o fluxo GitHub (`BarretoDiego/vitrola` ou `BarretoDiego/discoteca`) ou adicione `suite/apps/discoteca` em `mirrors.txt`.

---

## 5. Verificação Pós-Configuração

```bash
# No Mac
dev-sync-check -m -v

# No Homelab
ssh homelab '~/.local/share/dev-sync/bin/dev-sync-check -m -v'

# Auditoria completa dos 11 apps + portal
cd ~/Developer/suite && node scripts/suite-audit.mjs
```

## Lume Books (ex-Biblioteca): alinhamento em etapas

O checkout já tem licença AGPL e um handler para o manifesto e `/healthz`, coberto por `server/suite-discovery.test.mjs`. Integre o Pareamento primeiro em ambiente local ou em homologação, com tokens individuais e revogáveis, mantendo as rotas e a autenticação atuais do catálogo e do KOSync. Use o workflow de CI existente para executar o teste de discovery e a suíte de pareamento antes de habilitar a integração. Valide catálogo, leitura e KOSync em homologação antes de aplicar qualquer mudança a `books.example.com`. Os templates de loja são uma etapa independente da integração do servidor.
