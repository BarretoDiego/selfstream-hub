# Guia de Migração Segura do Vitrola (`~/.t3/scratch/` → `suite/apps/discoteca`)

Este guia descreve o procedimento exato — **sem perda de dados, sem vazar credenciais e sem derrubar o deploy do homelab** — para promover o **Vitrola** *(ex-Discoteca)* da pasta temporária de scratch para um repositório Git dedicado em `~/Developer/suite/apps/discoteca`, com GitHub, projeto no T3 Code e sincronização via `dev-sync`.

---

## 0. Pré-requisito Obrigatório (Trava de Segurança)

> **NÃO execute nenhum passo abaixo enquanto a thread `33cbdd41-019e-4169-8b6d-1ff8318c8e61` estiver ativa.**

Antes de iniciar:
1. Confirme no T3 Code que a thread `33cbdd41-019e-4169-8b6d-1ff8318c8e61` terminou e está parada/arquivada.
2. Verifique que não há processos de build (`expo`, `swift build`, `metro`, `rsync`) rodando dentro de `~/.t3/scratch/2026-11-22-preciso-criar-um-spotify-pessoal-318c8e61`.

```bash
lsof +D "$HOME/.t3/scratch/2026-11-22-preciso-criar-um-spotify-pessoal-318c8e61" 2>/dev/null || true
```

---

## 1. Mapa do que existe hoje (Mac vs Homelab)

| Local | Conteúdo | Risco / Cuidado |
|---|---|---|
| **Mac (scratch)** `~/.t3/scratch/2026-11-22-preciso-criar-um-spotify-pessoal-318c8e61` | `homelab-music/`, `expo-client/`, `mac-companion/`, `DISCOGRAFIAS_LOSSLESS.md`, `catalog-selector.html` | Contém `homelab-music/.env` (segredos locais!), `homelab-music/data/`, `node_modules/`, `.expo/`, `.build/` — **nada disso pode entrar no Git**. |
| **Mac (symlink)** `~/Developer/suite/apps/discoteca` | Symlink apontando para o scratch acima | Será substituído por um diretório Git real após a cópia validada. |
| **Homelab (produção)** `~/homelab/music` | Stack Docker (`navidrome`, `lidarr`, `beets`, `filebrowser`, `music-importer`, `discoteca`, `bandcampsync`), volumes `./data/*`, `.env`, systemd timers `homelab-podcast-*` | **NÃO mexa em `~/homelab/music/data`, `~/homelab/music/.env` nem em `~/Music/*`!** O deploy em produção continua rodando normalmente durante toda a migração. |

---

## 2. Backup e Promoção da Pasta no Mac (Copiando Primeiro, Sem Destruir o Scratch)

Use `rsync` com exclusões explícitas para copiar o código-fonte limpo para uma pasta de staging e só então trocar o symlink `apps/discoteca`:

```bash
set -euo pipefail

SCRATCH="$HOME/.t3/scratch/2026-11-22-preciso-criar-um-spotify-pessoal-318c8e61"
STAGING="$HOME/Developer/suite/apps/discoteca.migrating"
TARGET="$HOME/Developer/suite/apps/discoteca"

# 1. Backup compactado de segurança fora da pasta do Git (inclui .env local para referência)
mkdir -p "$HOME/.local/share/suite-backups"
tar -czf "$HOME/.local/share/suite-backups/discoteca-scratch-$(date +%F-%H%M).tar.gz" \
  --exclude="node_modules" --exclude=".build" --exclude=".expo" --exclude="dist" \
  -C "$(dirname "$SCRATCH")" "$(basename "$SCRATCH")"

# 2. Cópia limpa do código (sem segredos, dados runtime ou artefatos de build)
mkdir -p "$STAGING"
rsync -av \
  --exclude=".git" \
  --exclude="node_modules" \
  --exclude=".expo" \
  --exclude=".build" \
  --exclude="dist" \
  --exclude=".DS_Store" \
  --exclude="homelab-music/.env" \
  --exclude="homelab-music/data" \
  --exclude="expo-client/android/app/build" \
  --exclude="expo-client/ios/build" \
  --exclude="expo-client/ios/Pods" \
  "$SCRATCH/" "$STAGING/"

# 3. Criar .env.example sanitizado a partir das chaves do .env (sem valores!)
if [ -f "$SCRATCH/homelab-music/.env" ]; then
  awk -F= '/^[A-Za-z_][A-Za-z0-9_]*=/{print $1 "="}' "$SCRATCH/homelab-music/.env" \
    > "$STAGING/homelab-music/.env.example"
fi

# 4. Trocar o symlink pelo diretório real
test -L "$TARGET" && rm "$TARGET"
mv "$STAGING" "$TARGET"
```

> O diretório original em `~/.t3/scratch/...` permanece intacto como rede de segurança até que você confirme que o novo repo e o deploy funcionam 100%.

---

## 3. Inicializar Git, `.gitignore`, Licença AGPLv3 e Higiene Open Source

Dentro de `~/Developer/suite/apps/discoteca`:

```bash
cd "$HOME/Developer/suite/apps/discoteca"

# 1. Copiar licença padrão do SelfStream Hub (GNU AGPL-3.0-or-later, Diego Barreto)
cp "$HOME/Developer/suite/LICENSE" ./LICENSE

# 2. Criar .gitignore unificado na raiz do Vitrola
cat > .gitignore <<'EOF'
.DS_Store
*.log
.env
.env.*
!.env.example
node_modules/
dist/
build/
.expo/
.build/
homelab-music/data/
expo-client/android/app/build/
expo-client/ios/build/
expo-client/ios/Pods/
mac-companion/.build/
mac-companion/dist/
EOF

# 3. Conferir que NENHUM segredo ou arquivo .env entrou na árvore
find . -maxdepth 3 -name ".env" -o -name "*.key" -o -name "*.pem"
```

### 3.1. Sanitização Obrigatória Antes de Abrir no GitHub

A auditoria automática (`node scripts/suite-audit.mjs`) identificou 4 arquivos no Vitrola com referências hardcoded à tailnet pessoal (`homelab.sua-tailnet.ts.net`):

1. `homelab-music/discoteca/server.py` (linha ~66): remover fallback hardcoded de `NAVIDROME_PUBLIC`, deixando `os.environ.get("NAVIDROME_PUBLIC", "").rstrip("/")`.
2. `homelab-music/importer/app.py` (linhas ~305–308): ler URLs dos chips (`Navidrome`, `Lidarr`, `Beets`, `FileBrowser`) a partir de variáveis de ambiente ou caminho relativo, sem host pessoal hardcoded.
3. `homelab-music/discoteca/static/index.html`: substituir URLs fixas por placeholders neutros (`https://seu-homelab.ts.net:8470`) ou preenchidos dinamicamente pela API.
4. `expo-client/opensubsonic.ts` (linha ~13): trocar o exemplo no comentário JSDoc por `https://homelab.example.ts.net:8470`.

### 3.2. Alinhamento com o SelfStream Hub (Recomendado no mesmo ciclo)

- Expor `GET /.well-known/suite-service.json` e `GET /healthz` em `homelab-music/discoteca/server.py` (schema em `packages/suite-kit/discovery/service-manifest.schema.json`, `app: "vitrola"`, `displayName: "Vitrola"`, `pairing.scheme: "vitrola://pair"`).
- Copiar templates de CI/CD de `packages/suite-kit/ci-templates/` para `.github/workflows/ci.yml`.
- Adicionar `PRIVACY.md` a partir de `packages/suite-kit/legal/PRIVACY_POLICY_TEMPLATE.md`.

### 3.3. Commit Inicial e Validação

```bash
cd "$HOME/Developer/suite/apps/discoteca"
git init -b main
git add .
# Conferir staged files antes do commit (garantir 0 .env, 0 data/, 0 node_modules/)
git status -s
git commit -m "chore: promote Vitrola to dedicated AGPL-3.0-or-later repository"

# Validar com o auditor da Suite
cd "$HOME/Developer/suite"
node scripts/suite-audit.mjs
```

---

## 4. Publicar no GitHub e Registrar no T3 Code

1. **Criar repositório no GitHub** (comece como `private` até concluir a sanitização dos 4 arquivos acima; depois torne `public` quando `suite-audit.mjs` reportar `Higiene Build Público: OK`):

```bash
cd "$HOME/Developer/suite/apps/discoteca"
gh repo create BarretoDiego/discoteca --private --source=. --remote=origin --push
```

2. **Registrar como Projeto T3 Code**:
   - No T3 Code (ou via MCP `t3_project_create`), registrar `~/Developer/suite/apps/discoteca` com título `Vitrola`.
   - Mantém `suite.code-workspace` funcionando automaticamente porque o caminho relativo `apps/discoteca` não mudou!

---

## 5. Preservar o Deploy em Produção no Homelab (Zero Downtime)

No `SelfStream HomeLab`, a stack em produção roda em `~/homelab/music` com volumes relativos `./data/*` e `./.env` + units systemd `homelab-podcast-download.{path,timer}` apontando para `~/homelab/music`.

**Estratégia segura (sem recriar volumes nem apagar `.env`):**

1. **Clonar o repo no homelab em `~/Developer/suite/apps/discoteca`** (alinhado com o Mac via `dev-sync`, ver [dev-sync-integration.md](dev-sync-integration.md)):

```bash
ssh homelab '
  mkdir -p ~/Developer/suite/apps
  git clone git@github.com:BarretoDiego/discoteca.git ~/Developer/suite/apps/discoteca
'
```

2. **Atualizar a pasta runtime `~/homelab/music` sem tocar em `.env`, `data/` ou `~/Music/`**:
   - Mantenha um script simples de deploy (`deploy-to-homelab.sh` ou `rsync`) que sincroniza apenas código/configuração (`docker-compose.yml`, `discoteca/`, `importer/`, `scripts/`, `config/`, `playlists/`) de `~/Developer/suite/apps/discoteca/homelab-music/` para `~/homelab/music/`, **sempre excluindo `.env` e `data/`**:

```bash
ssh homelab '
  rsync -av \
    --exclude=".env" \
    --exclude="data/" \
    ~/Developer/suite/apps/discoteca/homelab-music/ ~/homelab/music/
  cd ~/homelab/music && docker compose config -q && docker compose up -d
  docker compose ps
'
```

3. **Verificar que todos os serviços e rotas Tailscale Serve continuam saudáveis**:

```bash
ssh homelab 'tailscale serve status && systemctl --user status homelab-podcast-download.path homelab-podcast-download.timer --no-pager'
```

---

## 6. Registrar no `dev-sync` e Limpeza Final

1. Como o repositório terá remote `origin` no GitHub e checkout em `~/Developer/suite/apps/discoteca` nas duas máquinas, o `dev-sync-check` passa a rastreá-lo automaticamente (veja detalhes em [dev-sync-integration.md](dev-sync-integration.md)).
2. Execute `dev-sync-check -v` no Mac e no homelab e confirme ausência de alertas para `suite/apps/discoteca`.
3. Somente após 1 semana de uso estável (e backup confirmado em `~/.local/share/suite-backups/`), remova a pasta antiga em `~/.t3/scratch/2026-11-22-preciso-criar-um-spotify-pessoal-318c8e61`.
