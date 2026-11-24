# Template — F-Droid & Obtainium (Distribuição Open Source Android)

Todos os apps Android do **SelfStream Hub** devem oferecer distribuição direta fora da Google Play via **GitHub Releases + Obtainium** e estrutura compatível com **F-Droid**.

## 1. Requisitos para F-Droid (Builds 100% FOSS)

- **Zero blobs proprietários no flavor `foss`/`public`**:
  - Não incluir Google Play Services, Firebase Analytics/Crashlytics ou SDKs fechados no flavor FOSS.
  - Assinatura e build determinísticos via Gradle (`./gradlew assembleFossRelease`).
- **Metadados Fastlane** em `fastlane/metadata/android/` (mesma estrutura usada pela Google Play — o F-Droid lê automaticamente!).
- **Arquivo de receita F-Droid (`metadata/org.selfstream.<slug>.yml`)**:

```yaml
Categories:
  - Multimedia # ou Writing / Reading / Connectivity conforme o app
License: AGPL-3.0-or-later
AuthorName: Diego Barreto
SourceCode: https://github.com/BarretoDiego/<app>
IssueTracker: https://github.com/BarretoDiego/<app>/issues
Changelog: https://github.com/BarretoDiego/<app>/releases

AutoName: <Nome do App>
RepoType: git
Repo: https://github.com/BarretoDiego/<app>.git

Builds:
  - versionName: 0.1.0
    versionCode: 1
    commit: v0.1.0
    subdir: android/app
    gradle:
      - foss

AutoUpdateMode: Version
UpdateCheckMode: Tags
CurrentVersion: 0.1.0
CurrentVersionCode: 1
```

## 2. Receita Obtainium (Instalação & Updates Direto do GitHub Releases)

Inclua no `README.md` do app um botão/bloco para usuários de Android atualizarem diretamente pelos Releases do GitHub:

```json
{
  "id": "org.selfstream.<slug>",
  "url": "https://github.com/BarretoDiego/<app>",
  "author": "Diego Barreto",
  "name": "<Nome do App>",
  "additionalSettings": "{\"apkFilterRegEx\":\"public-release.*\\\\.apk$\",\"includePrereleases\":false}"
}
```

## 3. Verificação de Integridade

Todo release no GitHub deve anexar:
- `<app>-v<version>-public-release.apk`
- `SHA256SUMS.txt` contendo o hash SHA-256 de cada artefato publicado.
