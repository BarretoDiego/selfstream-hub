# Integração da Suite com o `dev-sync` (Mac ⇄ Homelab)

Este documento explica como registrar o workspace **`suite`** e seus repositórios dedicados (`fototeca`, `cinemateca`, `discoteca` e futuros apps em `suite/apps/*`) no sistema **`dev-sync`** (`~/.local/share/dev-sync`) sem quebrar o sincronismo já existente entre `diego-mac` e `seu-homelab`.

---

## 1. Como o `dev-sync` Funciona Hoje

O `dev-sync` mantém `~/Developer` espelhado entre o Mac e o Homelab usando **três mecanismos mutuamente exclusivos** (definidos em `~/.local/share/dev-sync/README.md`):

| Tipo de Pasta | Mecanismo | Arquivo de Configuração | Regra Crítica |
|---|---|---|---|
| **Repo Git com remote** (GitHub/Bitbucket) | Remote é a fonte da verdade (`git push` / `git pull` manual; faltou de um lado → `bin/dev-sync-clone`) | Automático via `repo-survey.sh` | **NUNCA** colocar em `folders.txt` (Syncthing ignora `.git`) |
| **Repo Git sem remote público** | Espelho bare em `seu-homelab:~/git-mirrors/<rel>.git` (remote `homelab`, fast-forward diário; divergências vão para `divergent/<host>/<branch>`) | `~/.local/share/dev-sync/mirrors.txt` | Nunca faz force-push em branches normais |
| **Pasta sem Git** | Syncthing bidirecional pela tailnet com `.stversions` (30 dias) | `~/.local/share/dev-sync/folders.txt` + `bin/st-apply` nas duas máquinas | Apenas pastas sem `.git` |

> **Regra de ouro do `dev-sync`**: **NUNCA** adicione `suite/` nem qualquer repo Git dentro de `suite/apps/*` ao `folders.txt` do Syncthing! Todos os projetos da Suite são repositórios Git independentes e devem sincronizar exclusivamente por **remote GitHub** (preferencial) ou **espelho bare (`mirrors.txt`)**.

---

## 2. Estado Atual dos Repositórios da Suite no `dev-sync`

| Caminho relativo a `~/Developer` | Estado Atual | Estratégia Recomendada |
|---|---|---|
| `suite` | Repo Git local (`main`), sem remote | **Opção A** (GitHub `BarretoDiego/suite`) ou **Opção B** (`mirrors.txt`) |
| `suite/apps/fototeca` | Repo Git local (`main`), sem remote | **Opção A** (GitHub `BarretoDiego/fototeca`) ou **Opção B** (`mirrors.txt`) |
| `suite/apps/cinemateca` | Repo Git local (`main`), sem remote | **Opção A** (GitHub `BarretoDiego/cinemateca`) ou **Opção B** (`mirrors.txt`) |
| `suite/apps/discoteca` | Symlink → `~/.t3/scratch/...` (sem Git) | Aguardar fim da thread ativa e seguir [discoteca-migration.md](discoteca-migration.md) → depois **Opção A** (`BarretoDiego/discoteca`) |
| `suite/apps/biblioteca` | Repo Git com `origin: BarretoDiego/biblioteca` | **Já coberto** pelo remote GitHub (alinhado com `personal/biblioteca` no homelab) |
| `suite/apps/homelab` | Repo Git com `origin: BarretoDiego/homelab` | **Já coberto** pelo remote GitHub |
| `suite/apps/network-console` | Repo Git com `origin: BarretoDiego/network-console` | **Já coberto** pelo remote GitHub |
| `suite/apps/dita` | Repo Git com remote `homelab` apontando para `git-mirrors/open-source/voice-keyboard.git` | Ver nota na Seção 5 abaixo |

---

## 3. Opção A (Recomendada) — Sincronização via GitHub + `dev-sync-clone`

Como toda a Suite será open source (**AGPL-3.0-or-later**) com CI/CD no GitHub Actions, o caminho mais limpo é criar os repositórios em `github.com/BarretoDiego` (podem nascer `private` e virar `public` após aprovação no `scripts/suite-audit.mjs`).

### Passo 1 — Criar remotes e enviar a partir do Mac

```bash
# Raiz do workspace guarda-chuva
cd ~/Developer/suite
gh repo create BarretoDiego/suite --private --source=. --remote=origin --push

# Fototeca e Cinemateca (quando as threads paralelas concluírem os commits)
cd ~/Developer/suite/apps/fototeca
gh repo create BarretoDiego/fototeca --private --source=. --remote=origin --push

cd ~/Developer/suite/apps/cinemateca
gh repo create BarretoDiego/cinemateca --private --source=. --remote=origin --push

# Discoteca (SOMENTE após executar docs/discoteca-migration.md)
cd ~/Developer/suite/apps/discoteca
gh repo create BarretoDiego/discoteca --private --source=. --remote=origin --push
```

### Passo 2 — Clonar no Homelab usando `bin/dev-sync-clone` (idempotente, nunca sobrescreve)

Crie um manifesto TSV temporário (com TAB entre colunas: `caminho_relativo<TAB>url<TAB>branch`) e rode `dev-sync-clone` no homelab:

```bash
cat > /tmp/suite-clone-hl.tsv <<'EOF'
suite	git@github.com:BarretoDiego/suite.git	main
suite/apps/fototeca	git@github.com:BarretoDiego/fototeca.git	main
suite/apps/cinemateca	git@github.com:BarretoDiego/cinemateca.git	main
suite/apps/discoteca	git@github.com:BarretoDiego/discoteca.git	main
EOF

scp /tmp/suite-clone-hl.tsv homelab:/tmp/suite-clone-hl.tsv
ssh homelab '~/.local/share/dev-sync/bin/dev-sync-clone /tmp/suite-clone-hl.tsv && rm -f /tmp/suite-clone-hl.tsv'
rm -f /tmp/suite-clone-hl.tsv
```

> O `dev-sync-clone` nunca sobrescreve pastas já existentes e preserva todos os outros repositórios do homelab.

---

## 4. Opção B (Intermediária, Antes de Criar no GitHub) — Espelhos Bare em `mirrors.txt`

Se você quiser sincronizar `suite`, `fototeca`, `cinemateca` (e qualquer novo app em `suite/apps/*`) entre Mac e Homelab **antes** de publicá-los no GitHub:

### Passo 1 — Adicionar entradas ao `mirrors.txt`

Como `~/.local/share/dev-sync` já é sincronizado pelo Syncthing entre Mac e Homelab, editar no Mac propaga para os dois lados automaticamente:

```bash
cat >> ~/.local/share/dev-sync/mirrors.txt <<'EOF'
# Suite Pessoal (remover daqui quando ganharem remote origin no GitHub)
suite
suite/apps/fototeca
suite/apps/cinemateca
EOF
```

*(Adicione `suite/apps/discoteca` somente depois de executar a migração de `docs/discoteca-migration.md`.)*

### Passo 2 — Testar em `--dry-run` e criar os espelhos bare no Homelab

```bash
~/.local/share/dev-sync/bin/dev-sync-mirror --dry-run suite suite/apps/fototeca suite/apps/cinemateca
~/.local/share/dev-sync/bin/dev-sync-mirror suite suite/apps/fototeca suite/apps/cinemateca
```

Isso cria automaticamente no homelab os repositórios bare:
- `~/git-mirrors/suite.git`
- `~/git-mirrors/suite/apps/fototeca.git`
- `~/git-mirrors/suite/apps/cinemateca.git`

E adiciona o remote `homelab` em cada repo local sem alterar nenhuma branch nem working tree.

### Passo 3 — Clonar os espelhos no `~/Developer` do Homelab

```bash
ssh homelab '
  mkdir -p ~/Developer/suite/apps
  for rel in suite suite/apps/fototeca suite/apps/cinemateca; do
    [ -e "$HOME/Developer/$rel/.git" ] && continue
    git clone -o homelab "$HOME/git-mirrors/$rel.git" "$HOME/Developer/$rel"
  done
'
```

### Transição posterior da Opção B → Opção A

Quando um repo ganhar `origin` no GitHub:
1. Remova sua linha de `~/.local/share/dev-sync/mirrors.txt`.
2. Adicione `origin` nas duas máquinas (`git remote add origin git@github.com:BarretoDiego/<app>.git`).
3. Opcionalmente mantenha ou remova o remote `homelab` (`git remote remove homelab`).

---

## 5. Cuidados com Caminhos Existentes e Symlinks

Para não quebrar projetos T3 Code nem gerar duplicação no `dev-sync-check`:

1. **`biblioteca`, `homelab`, `network-console`**: já possuem remote `origin` no GitHub. No homelab, se já estiverem clonados em `~/Developer/personal/*`, você pode criar symlinks em `~/Developer/suite/apps/` (em vez de clonar duas vezes):
   ```bash
   ssh homelab '
     mkdir -p ~/Developer/suite/apps
     ln -sfn ~/Developer/personal/biblioteca/catalogo-web ~/Developer/suite/apps/biblioteca
     ln -sfn ~/Developer/personal/homelab ~/Developer/suite/apps/homelab
     ln -sfn ~/Developer/personal/network-console ~/Developer/suite/apps/network-console
   '
   ```
2. **`dita` (`voice-keyboard`)**: em `mirrors.txt`, o espelho bare histórico é `open-source/voice-keyboard` (`homelab:git-mirrors/open-source/voice-keyboard.git`).
   - Se o diretório físico estiver em `~/Developer/open-source/voice-keyboard` (com symlink em `suite/apps/dita`), `mirrors.txt` já funciona como está.
   - Se tiver sido copiado/movido para `~/Developer/suite/apps/dita` sem o caminho antigo, atualize `mirrors.txt` (ou dê `origin` no GitHub em `BarretoDiego/dita`) para que `dev-sync-mirror` encontre o diretório correto nas duas máquinas.
3. **Apps extras da suite (`agenda`, `arquivoteca`, `caderno`, `hemeroteca`, `nucleo`, `portal`)**: seguem exatamente o mesmo fluxo da Opção A ou Opção B acima.

---

## 6. Verificação Pós-Configuração

Execute nas duas máquinas e confira que não há alertas inesperados:

```bash
# No Mac
dev-sync-check -m -v

# No Homelab
ssh homelab '~/.local/share/dev-sync/bin/dev-sync-check -m -v'

# Auditoria de conformidade da Suite (inclui coluna Git & dev-sync)
cd ~/Developer/suite && node scripts/suite-audit.mjs
```
