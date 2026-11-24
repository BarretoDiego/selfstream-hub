# Template — Apple App Store Connect (iOS / iPadOS / macOS)

## 1. Identificação do App

- **Bundle ID**: `org.selfstream.<slug>` (ver `docs/store-and-cicd.md`)
- **SKU**: `selfstream-<slug>`
- **Esquema Deep Link**: `<slug>://pair`
- **Idioma principal**: Português (Brasil) (`pt-BR`) + secundário Inglês (EUA) (`en-US`)
- **Licença do código-fonte**: GNU AGPL-3.0-or-later (publicado diretamente pelo detentor dos direitos autorais, Diego Barreto)

## 2. Textos Base (Fastlane `metadata/pt-BR/` e `en-US/`)

- **Nome (até 30 chars)**: `<Nome do App>`
- **Subtítulo (até 30 chars)**: `Seu acervo privado via Tailscale` *(adaptar por app)*
- **Texto Promocional (170 chars)**: `Conecte seu dispositivo ao seu próprio servidor com pareamento rápido por QR, sem anúncios, sem rastreamento e 100% open source.`
- **URL de Privacidade**: `https://github.com/BarretoDiego/<app>/blob/main/PRIVACY.md`
- **URL de Suporte**: `https://github.com/BarretoDiego/<app>/issues`

## 3. Permissões (`Info.plist`) — Textos Obrigatórios

Inclua apenas as chaves realmente usadas pelo app:

- `NSCameraUsageDescription`: `"Usamos a câmera exclusivamente para ler o QR Code de pareamento com o seu servidor privado."`
- `NSLocalNetworkUsageDescription`: `"Usamos a rede local para conectar ao seu servidor doméstico por HTTPS com certificado verificado."`
- `NSPhotoLibraryUsageDescription` *(Revela Photos)*: `"Usamos sua biblioteca de fotos para fazer backup automático para o seu servidor privado."`
- `NSPhotoLibraryAddUsageDescription` *(Revela Photos / Lume Books)*: `"Usamos esta permissão para salvar itens baixados do seu servidor no dispositivo."`
- `NSMicrophoneUsageDescription` *(Dita Keyboard)*: `"Usamos o microfone para transcrever sua voz no servidor configurado por você."`

## 4. Conformidade & Revisão Apple

- **Export Compliance (`ITSAppUsesNonExemptEncryption`)**: definir `false` no `Info.plist` quando o app usa apenas criptografia padrão do sistema (HTTPS/TLS, Keychain, HMAC-SHA256 para autenticação).
- **App Review Notes (Template)**:
  > Este aplicativo é um cliente open source (AGPL-3.0) para servidores auto-hospedados (self-hosted).
  > Para testar todas as telas e funcionalidades sem precisar configurar um servidor próprio, toque em **"Explorar Modo Demonstração"** na tela inicial de conexão. O modo demonstração usa um catálogo local de amostra embutido no app (sem login necessário).
  > Para conexão real, o usuário escaneia um QR Code gerado pelo seu próprio servidor.
- **Account Deletion (Guideline 5.1.1(v))**: como o app não cria contas em servidores do desenvolvedor, esclarecer nas notas que contas existem apenas no servidor auto-hospedado do usuário, e oferecer botão **"Desparear e apagar dados locais"** em Ajustes.

## 5. Checklist Pré-Submissão

- [ ] Screenshots para iPhone 6.7" e iPad 13" (gerados em `DEMO_MODE=1`, sem dados pessoais reais).
- [ ] Build `APP_FLAVOR=public` sem `*.sua-tailnet.ts.net` nem tokens embutidos.
- [ ] TestFlight interno validado em dispositivo físico antes de enviar para App Review.
- [ ] Tela **Sobre & Licenças** acessível em Ajustes.
