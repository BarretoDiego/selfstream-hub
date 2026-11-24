# Template — Google Play Console (Android)

## 1. Identificação do Pacote

- **Application ID**: `org.selfstream.<slug>` (ex.: `org.selfstream.revela-photos`, `org.selfstream.dita`)
- **Artefato de loja**: `.aab` assinado (Google Play App Signing habilitado)
- **Artefato paralelo (GitHub Releases / Obtainium)**: `.apk` assinado com a mesma chave de upload ou chave dedicada documentada em `SHA256SUMS`
- **Target SDK**: sempre alinhado à exigência atual da Google Play (API 35+)

## 2. Estrutura Fastlane Supply (`fastlane/metadata/android/`)

```text
fastlane/metadata/android/
  pt-BR/
    title.txt               # até 30 chars
    short_description.txt   # até 80 chars
    full_description.txt    # até 4000 chars (mencionar open source AGPL-3.0 e self-hosted)
    changelogs/<versionCode>.txt
    images/
      icon.png              # 512x512 PNG 32-bit
      featureGraphic.png    # 1024x500 PNG/JPG
      phoneScreenshots/     # mínimo 2 screenshots em DEMO_MODE=1
  en-US/
    ...
```

## 3. Declarações Obrigatórias no Console

- **Privacidade**: apontar para `PRIVACY.md` público (baseado em `packages/suite-kit/legal/PRIVACY_POLICY_TEMPLATE.md`).
- **Data Safety**: ver [privacy-nutrition-labels.md](privacy-nutrition-labels.md) — **nenhum dado coletado ou compartilhado com terceiros pelo desenvolvedor**.
- **Acesso ao App (App Access)**:
  - Selecionar **"Todas as funcionalidades estão disponíveis sem acesso especial"** quando o **Modo Demonstração** estiver disponível em 1 toque na tela inicial, OU fornecer instruções explícitas do botão **"Explorar Modo Demonstração"** caso a revisão solicite credenciais.
- **Permissões sensíveis** (declarar justificativa somente para os apps que as utilizam):
  - `READ_MEDIA_IMAGES` / `READ_MEDIA_VIDEO` *(Revela Photos)*: core functionality de backup e sincronização de galeria pessoal para o servidor privado do usuário.
  - `FOREGROUND_SERVICE_MEDIA_PLAYBACK` *(Vitrola / Matinê / Lume Books)*: reprodução contínua de áudio/vídeo.
  - `FOREGROUND_SERVICE_DATA_SYNC` *(Revela Photos)*: upload confiável de backup em segundo plano.
  - `CAMERA`: leitura do QR Code de Pareamento.

## 4. Faixas de Publicação Recomendadas

1. **Internal Testing** (`track: internal`): automático via GitHub Actions em tags `v*.*.*-rc*` ou `workflow_dispatch`.
2. **Closed Testing (Amigos / Beta)** (`track: beta`): validação com amigos em Tailscale Sharing.
3. **Production** (`track: production`): rollout gradual (20% → 50% → 100%).
