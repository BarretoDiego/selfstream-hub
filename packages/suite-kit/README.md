# `@barreto-suite/kit`

Pacote compartilhado da **Barreto Personal Suite** (GNU AGPL-3.0-or-later) contendo implementações de referência em TypeScript (zero dependências de runtime, Node.js `>=22.18`), templates reutilizáveis de CI/CD, checklists de lojas e documentos legais.

## Módulos

- **`pairing-v2/`** — Protocolo de Pareamento v2 completo:
  - `pairing.ts`: criptografia HMAC-SHA256, geradores, parser/builder de URI `<app>://pair?v=2...`, vetor de teste obrigatório (`625877`).
  - `tls.ts`: classificação de rotas compatível com **Modo Easy (Tailscale)** e **Modo Full Self-Hosted (Headscale + Caddy)** — qualquer domínio HTTPS válido (`*.ts.net`, `MagicDNSSuffix` customizado ou proxy reverso) usa `system-tls`; apenas LAN/IPs privados/CGNAT `100.64/10`/`*.local`/ULA/link-local exigem verificação em tempo constante do fingerprint SHA-256 (`fp`).
  - `server.ts`: `PairingV2Server` (segredo 32 hex uso único 10 min, máx 5 claims, janela de reentrega 60s + `ack`, papéis `owner`/`friend`, persistência atômica `0600` com hash SHA-256 dos tokens), `SlidingWindowRateLimiter`, extração de último salto `X-Forwarded-For` e `createPairingHttpHandler`.
  - `client.ts`: `PairingV2Client` (parsing + ordenação de rotas com suporte a `meshDnsSuffix`, verificação local do código de 6 dígitos abortando em divergência, polling `1.5s`, `ack` pós-persistência e verificação via `GET /v1/pair`).
- **`discovery/`** — Contrato `GET /.well-known/suite-service.json`:
  - `service-manifest.schema.json`: JSON Schema 2020-12 cobrindo os 12 apps + `portal`.
  - `manifest.ts`: `buildServiceManifest()` e `validateServiceManifest()` com proteção contra vazamento acidental de segredos/tokens.
  - `client.ts`: `TailnetDiscoveryClient`, `parseTailscaleNetworkInfo()` (lê `MagicDNSSuffix` dinamicamente de `tailscale status --json` e detecta `tailscale` vs `headscale` sem hardcode de `*.ts.net`) e sondagem das portas canônicas + subdomínios Caddy.
- **`ci-templates/`** — Workflows reutilizáveis do GitHub Actions (`ci-standard.yml`, `release-docker-ghcr.yml`, `release-mobile-stores.yml`, `release-desktop.yml`).
- **`store-templates/`** — Checklists e templates para App Store Connect, Google Play Console, F-Droid/Obtainium, Privacy Nutrition Labels e Demo Mode.
- **`legal/`** — `ATTRIBUTION.md` e `PRIVACY_POLICY_TEMPLATE.md`.

## Comandos

```bash
npm test            # Executa a suíte completa via node --test
npm run verify:vector # Valida o vetor de teste 625877 do Pareamento v2
npm run typecheck   # Checagem TypeScript estrita (tsc --noEmit)
```

No fluxo `pairFromQr`, passe `meshDnsSuffix` quando disponível para priorizar o DNS da rede. Em LAN, forneça `pinnedFetch(route, fingerprint)` com um transporte nativo que valide o SHA-256 do certificado folha antes de enviar dados e recuse redirecionamentos. O cliente ignora a rota LAN se esse transporte estiver ausente.
