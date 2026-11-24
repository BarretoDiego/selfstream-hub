# Lojas de Apps, CI/CD e Padrão Open Source — SelfStream Hub

## 1. Licença e Atribuição

- **Licença padrão**: **GNU AGPL-3.0-or-later** (`LICENSE` na raiz de cada repo).
- **Por que AGPL-3.0-or-later?**
  - 100% gratuita e open source.
  - Garante que qualquer fork, app derivado ou servidor modificado disponibilizado pela rede **também permaneça open source** (copyleft forte).
  - Exige preservação de copyright e crédito ao projeto original (**Diego Barreto**).
- **Publicação nas Lojas (Google Play & Apple App Store)**:
  - Como autor e detentor integral dos direitos autorais (ou com CLA simples para contribuidores externos), você pode publicar binários oficiais na **App Store** e na **Google Play** mantendo o código-fonte 100% AGPL-3.0 no GitHub (mesmo modelo adotado por Signal, Immich e Nextcloud).
  - Todos os apps devem exibir uma tela **Sobre & Licenças** com link para o repositório, licença AGPL-3.0 e licenças de terceiros (`THIRD-PARTY-NOTICES.md`).

## 2. Higiene para Publicação Pública / Lojas

Antes de qualquer build de loja ou abertura pública do repositório, validar (e conferir via `node scripts/suite-audit.mjs`):
- [ ] Zero URLs hardcoded da sua tailnet (`*.sua-tailnet.ts.net`), IPs locais ou e-mails pessoais no build padrão.
- [ ] Builds pessoais com pré-configuração devem usar flavor/env separado (`APP_FLAVOR=personal`), nunca entrando nos artefatos de loja.
- [ ] Política de privacidade pública (sem coleta de telemetria, sem anúncios, dados trafegam apenas entre o dispositivo e o servidor escolhido pelo usuário) — template em `packages/suite-kit/legal/PRIVACY_POLICY_TEMPLATE.md`.
- [ ] Conta demo / modo demonstração offline (`DEMO_MODE=1`) para revisores da Apple App Store e Google Play conseguirem testar o app sem precisar de um homelab configurado — guia em `packages/suite-kit/store-templates/demo-mode-guide.md`.

## 3. Padronização de Identificadores de Pacote (11 Apps)

Todos os apps usam o namespace neutro **`org.selfstream.<slug>`** (substituindo identificadores legados vinculados a nome pessoal como `dev.barreto.*`, `com.diego.*` e `br.com.*`).

| App | Slug (`manifest.app`) | Bundle ID / Application ID | Esquema Deep Link |
|---|---|---|---|
| **Lobby** | `lobby` | `org.selfstream.lobby` | `lobby://` |
| **Dita Keyboard** | `dita` | `org.selfstream.dita` | `dita://` |
| **Vitrola** | `vitrola` | `org.selfstream.vitrola` | `vitrola://` |
| **Lume Books** | `lume-books` | `org.selfstream.lume-books` | `lume-books://` |
| **Revela Photos** | `revela-photos` | `org.selfstream.revela-photos` | `revela-photos://` |
| **Matinê** | `matine` | `org.selfstream.matine` | `matine://` |
| **Baú Drive** | `bau-drive` | `org.selfstream.bau-drive` | `bau-drive://` |
| **Nota Bene** | `nota-bene` | `org.selfstream.nota-bene` | `nota-bene://` |
| **Folio** | `folio` | `org.selfstream.folio` | `folio://` |
| **Almanaque** | `almanaque` | `org.selfstream.almanaque` | `almanaque://` |
| **Engine Room** | `engine-room` | `org.selfstream.engine-room` | `engine-room://` |

## 4. Pipeline CI/CD Padrão (GitHub Actions)

Templates reutilizáveis prontos em `packages/suite-kit/ci-templates/`. Cada repositório da suite deve incluir:
1. **`.github/workflows/ci.yml`** (em todo PR e push em `main`, baseado em `ci-standard.yml`):
   - Typecheck + Lint + Testes unitários (server, web, mobile, desktop).
   - Verificação de `LICENSE` AGPL-3.0-or-later e ausência de segredos (`gitleaks` + regex de tailnet pessoal).
   - Validação do vetor de teste `625877` do **Pareamento**.
2. **`.github/workflows/release-server.yml`** (em tags `v*`, baseado em `release-docker-ghcr.yml`):
   - Build multi-arch (`linux/amd64`, `linux/arm64` para Raspberry Pi) e publicação no **GHCR** (`ghcr.io/barretodiego/<app>`).
3. **`.github/workflows/release-mobile.yml`** (em tags `v*` ou manual, baseado em `release-mobile-stores.yml`):
   - Android: build assinado de `.aab` (Google Play Internal/Production via Fastlane ou EAS) e `.apk` (GitHub Releases + F-Droid/Obtainium).
   - iOS: build assinado `.ipa` + upload automático para TestFlight / App Store Connect via EAS ou Fastlane.
4. **`.github/workflows/release-desktop.yml`** (em tags `v*`, baseado em `release-desktop.yml`):
   - macOS universal `.dmg`, Linux `.deb` + `AppImage`, Windows `.msi` + atualização opcional de fórmula no Homebrew Tap (`BarretoDiego/homebrew-tap`).

## 5. Templates de Metadados de Lojas

Disponíveis em `packages/suite-kit/store-templates/`:
- `app-store-connect.md` (Apple App Store & TestFlight)
- `google-play-console.md` (Google Play Console & Fastlane Supply)
- `fdroid-obtainium.md` (F-Droid FOSS & Obtainium GitHub Releases)
- `privacy-nutrition-labels.md` (App Privacy + Google Play Data Safety)
- `demo-mode-guide.md` (`DEMO_MODE=1` para revisão das lojas)
