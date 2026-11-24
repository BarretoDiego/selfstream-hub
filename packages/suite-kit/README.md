# `@selfstream/kit`

Pacote compartilhado do **SelfStream Hub** (GNU AGPL-3.0-or-later) contendo a implementação canônica em TypeScript (zero dependências de runtime, Node.js `>=22.18`), adaptadores HTTP neutros (Node, Express, Fastify), fixtures JSON multi-linguagem, suíte de conformidade black-box, templates reutilizáveis de CI/CD, checklists de lojas e documentos legais.

Consulte [MIGRATION.md](./MIGRATION.md) para o guia prático de migração dos 11 apps.

## Módulos

- **`pairing-v2/`** (exportado em `@selfstream/kit/pairing` e no alias legado `@selfstream/kit/pairing-v2`) — Protocolo de Pareamento completo:
  - `pairing.ts`: criptografia HMAC-SHA256, `sha256Hex`, geradores, parser/builder de URI `<app>://pair?v=2...` (rejeitando tokens/segredos mestres no QR), vetor de teste obrigatório (`625877`).
  - `tls.ts`: classificação de rotas compatível com **Modo Easy (Tailscale)** e **Modo Full Self-Hosted (Headscale + Caddy)** — qualquer domínio HTTPS válido (`*.ts.net`, `MagicDNSSuffix` customizado ou proxy reverso) usa `system-tls`; apenas LAN/IPs privados/CGNAT `100.64/10`/`*.local`/ULA/link-local/loopback exigem verificação em tempo constante do fingerprint SHA-256 (`fp`).
  - `server.ts`: `PairingV2Server` (segredo 32 hex uso único 10 min, máx 5 claims, janela de reentrega 60s + `ack`, papéis `owner`/`friend`, persistência atômica `0600` com hash SHA-256 dos tokens), `SlidingWindowRateLimiter`, extração de último salto `X-Forwarded-For`, router neutro `createPairingRouter`, handler Node `createPairingHttpHandler`, adaptadores Express (`createExpressPairingMiddleware`, `mountExpressPairingRoutes`) e Fastify (`registerFastifyPairingRoutes`).
  - `client.ts`: `PairingV2Client` (parsing + ordenação de rotas com suporte a `meshDnsSuffix`, verificação local do código de 6 dígitos abortando em divergência, polling `1.5s`, `ack` pós-persistência e verificação via `GET /v1/pair`).
- **`discovery/`** — Contrato `GET /.well-known/suite-service.json`:
  - `service-manifest.schema.json`: JSON Schema 2020-12 cobrindo os 11 apps + `portal` (e aliases legados de leitura).
  - `manifest.ts`: `SUITE_APP_IDS`, `LEGACY_SUITE_APP_ALIASES`, `resolveSuiteAppId()`, `buildServiceManifest()`, `validateServiceManifest()` (com proteção contra vazamento de segredos/tokens), `createManifestRouter`, `createManifestHttpHandler`, `createExpressManifestHandler`, `registerFastifyManifestRoute`.
  - `client.ts`: `TailnetDiscoveryClient`, `parseTailscaleNetworkInfo()`, `detectMeshDnsSuffix()` (lê `MagicDNSSuffix` dinamicamente de `tailscale status --json` e detecta `tailscale` vs `headscale` sem hardcode de `*.ts.net`).
- **`src/http.ts`** — Helpers combinados (`createSuiteRouter`, `createSuiteHttpHandler`, `mountExpressSuiteRoutes`, `registerFastifySuiteRoutes`) para registrar manifesto + `healthPath` + Pareamento em uma chamada.
- **`conformance/` & `bin/suite-conformance.mjs`** — Fixtures neutras de linguagem (`pairing-vectors.json`, `manifest-vectors.json`) e CLI executável de conformidade black-box (`--url`, `--demo`, `--json`).
- **`ci-templates/`**, **`store-templates/`**, **`legal/`** — Workflows GitHub Actions, checklists de lojas e documentos legais.

## Comandos

```bash
npm run build         # Compila dist/ (.js + .d.ts) para consumo via tsc/Node
npm test              # Executa a suíte completa via node --test
npm run test:coverage # Executa testes com relatório de cobertura
npm run verify:vector # Valida o vetor de teste 625877 do Pareamento
npm run typecheck     # Checagem TypeScript estrita (tsc --noEmit)

# Suíte de conformidade black-box contra qualquer servidor HTTP da suite:
node bin/suite-conformance.mjs --url https://host:porta [--demo] [--json]
```
