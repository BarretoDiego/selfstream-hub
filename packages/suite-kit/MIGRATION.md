# Guia de Migração — `@selfstream/kit`

Este guia explica como migrar cada app do **SelfStream Hub** para a implementação canônica de **Pareamento**, **Discovery (`/.well-known/suite-service.json`)**, **TLS por rota** e **Conformidade black-box** em `packages/suite-kit`.

---

## 1. Apps Node / TypeScript

### 1.1. Instalar `@selfstream/kit` como dependência local

Primeiro gere o build tipado do kit (necessário uma vez após clone limpo; também roda via `prepare`):

```bash
npm --prefix packages/suite-kit run build
```

No `package.json` do servidor do app (ajuste o caminho relativo conforme a profundidade: `file:../../../packages/suite-kit` para `apps/<pasta>/server`, ou `file:../../packages/suite-kit` para `apps/<pasta>`):

```json
{
  "dependencies": {
    "@selfstream/kit": "file:../../../packages/suite-kit"
  }
}
```

> Em repositórios com npm workspaces próprios, adicione o mesmo `file:` no workspace do servidor e rode `npm install`.

### 1.2. Substituir cópias locais de pairing / TLS / discovery

Remova implementações duplicadas de HMAC-SHA256, `parsePairingUri`, `classifyRouteUrl` e `parseTailscaleNetworkInfo` e importe diretamente do kit (subpaths `@selfstream/kit/pairing` e `@selfstream/kit/pairing-v2` são equivalentes):

```ts
import {
  PairingV2Server,
  buildServiceManifest,
  buildPairingUri,
  parsePairingUri,
  computeVerificationCode,
  classifyRouteUrl,
  sortRoutesByPreference,
  detectMeshDnsSuffix,
  TailnetDiscoveryClient,
} from "@selfstream/kit";
```

### 1.3. Expor Manifesto + Health + Rotas de Pareamento

Escolha o adaptador do framework do seu app — todos compartilham exatamente o mesmo router interno (`createPairingRouter` + `createManifestRouter`):

#### Node `http` puro (ex.: `almanaque`, `lume-books`, `dita`)

```ts
import http from "node:http";
import { PairingV2Server, createSuiteHttpHandler } from "@selfstream/kit";

const pairing = new PairingV2Server({ devicesFile: "./data/devices.json" });
const suiteHandler = createSuiteHttpHandler({
  pairing,
  serverName: "HomeLab",
  manifest: {
    app: "almanaque",
    displayName: "Almanaque",
    version: "0.1.0",
    capabilities: ["caldav", "carddav"],
  },
  qr: { urls: () => ["https://homelab.mesh.example.com:8550"] },
});

const server = http.createServer(async (req, res) => {
  if (await suiteHandler(req, res)) return;
  // ... demais rotas do app
});
```

#### Fastify 4/5 (ex.: `lobby`, `revela-photos`, `bau-drive`, `nota-bene`, `folio`)

```ts
import Fastify from "fastify";
import { PairingV2Server, registerFastifySuiteRoutes } from "@selfstream/kit";

const app = Fastify();
const pairing = new PairingV2Server({ devicesFile: "./data/devices.json" });

registerFastifySuiteRoutes(app, {
  pairing,
  serverName: "HomeLab",
  manifest: {
    app: "revela-photos",
    displayName: "Revela Photos",
    version: "0.1.0",
    capabilities: ["sync", "streaming-preview", "friend-sharing"],
  },
  qr: { urls: () => ["https://homelab.mesh.example.com:8480"] },
});
```

#### Express 4/5 (ex.: `matine`)

```ts
import express from "express";
import { PairingV2Server, mountExpressSuiteRoutes } from "@selfstream/kit";

const app = express();
app.use(express.json());
const pairing = new PairingV2Server({ devicesFile: "./data/devices.json" });

mountExpressSuiteRoutes(app, {
  pairing,
  serverName: "HomeLab",
  manifest: {
    app: "matine",
    displayName: "Matinê",
    version: "0.1.0",
    capabilities: ["curated-cinema", "hls", "watch-party"],
  },
  qr: { urls: () => ["https://homelab.mesh.example.com:8490"] },
});
```

> Também há helpers granulares (`createPairingRouter`, `createManifestRouter`, `createPairingHttpHandler`, `createManifestHttpHandler`, `createExpressPairingMiddleware`, `createExpressManifestHandler`, `registerFastifyPairingRoutes`, `registerFastifyManifestRoute`).

---

## 2. Apps não-Node (Python, Go, Rust, Kotlin, Swift)

Apps em **Python** (`vitrola`), **Rust** (`engine-room`, `dita/desktop`), **Kotlin** (`dita/android`) e **Swift** (`vitrola/mac-companion`) não dependem de Node em runtime. Para garantir paridade exata:

1. **Consumir as fixtures JSON neutras de linguagem** nos testes unitários nativos:
   - `packages/suite-kit/conformance/fixtures/pairing-vectors.json`
     - `verificationCodes` (inclui o vetor obrigatório `625877` + caso com zero à esquerda `017579`)
     - `invalidVerificationInputs`
     - `tokenHashing` (SHA-256 hex para `devices.json`)
     - `certFingerprint` (DER → SHA-256 hex minúsculo sem `:`)
     - `qrUris.valid` / `qrUris.invalid` (incluindo rejeição de `token`/`apiKey` no QR e LAN/CGNAT sem `fp`)
     - `tlsRoutes` (tabela completa `system-tls` vs `pinned-lan-fingerprint` para Tailscale, Headscale, público, RFC1918, CGNAT, mDNS, link-local, ULA e loopback)
     - `tailscaleStatus` (saídas de `tailscale status --json` para Tailscale Easy e Headscale Self-Hosted com `MagicDNSSuffix` dinâmico)
   - `packages/suite-kit/conformance/fixtures/manifest-vectors.json`
     - `valid` / `invalid` (campos obrigatórios, `pairing.version = 2`, rejeição de chaves/valores secretos e slugs legados aceitos como compatibilidade de leitura)

   Exemplo rápido em Python (`unittest`):

   ```python
   import json, pathlib
   vectors = json.loads(
       pathlib.Path("../../packages/suite-kit/conformance/fixtures/pairing-vectors.json").read_text()
   )
   for case in vectors["verificationCodes"]:
       assert compute_verification_code(case["secret"], case["nonce"]) == case["expectedCode"]
   ```

2. **Expor `GET /.well-known/suite-service.json`** validado contra `packages/suite-kit/discovery/service-manifest.schema.json`.
3. **Ler `MagicDNSSuffix` dinamicamente** de `tailscale status --json` — nunca fazer hardcode de `.ts.net` nem de hostnames pessoais.

---

## 3. Rodar a Conformidade Black-Box (qualquer linguagem)

Com o servidor do app rodando (local ou na rede mesh):

```bash
# Validação básica (manifesto, healthPath, GET /v1/pair sem auth -> 401)
node packages/suite-kit/bin/suite-conformance.mjs --url https://host:porta

# Validação completa em DEMO_MODE (início -> QR -> código 6 dígitos -> token -> auth -> revogação -> 401)
DEMO_MODE=1 <comando-start-do-app> &
node packages/suite-kit/bin/suite-conformance.mjs --url http://127.0.0.1:4880 --demo

# Saída JSON para CI (exit code 0 em sucesso, 1 em falha)
node packages/suite-kit/bin/suite-conformance.mjs --url http://127.0.0.1:4880 --demo --json

# Quando admin fica em loopback separado da URL pública:
node packages/suite-kit/bin/suite-conformance.mjs \
  --url https://homelab.mesh.example.com:8480 \
  --admin-url http://127.0.0.1:4880 \
  --demo
```

Em apps Node, você também pode invocar a mesma suíte programaticamente em um teste (`node:test` / `tsx --test`):

```ts
import { runConformanceSuite } from "@selfstream/kit/conformance";

const report = await runConformanceSuite({ url: baseUrl, demo: true, expectedApp: "revela-photos" });
assert.equal(report.ok, true, JSON.stringify(report.checks, null, 2));
```

---

## 4. Auditoria Estática da Suite

Antes de abrir PR ou finalizar a migração de um app, rode:

```bash
node scripts/suite-audit.mjs          # Falha (exit 1) se houver hostname pessoal/*.ts.net literal em código público
node scripts/suite-audit.mjs --strict # Também falha se faltar manifesto /.well-known ou licença AGPLv3
node scripts/suite-audit.mjs --json   # Relatório estruturado com missingManifestApps e appsWithPublicTailnetLeaks
```

---

## 5. Apps em Go/Rust

Apps cujo servidor não roda Node (ex.: **Engine Room**, agentes nativos) têm implementações nativas equivalentes ao `@selfstream/kit`, com as mesmas fixtures, paths e payloads:

- **Go** — `packages/kit-go`, módulo `github.com/selfstream-hub/kit-go` (Go ≥ 1.22, standard library only por padrão). Pacotes `pairing`, `discovery` e `server`. Veja [`packages/kit-go/README.md`](../kit-go/README.md).
- **Rust** — `packages/kit-rs`, crate `selfstream-kit` (features opcionais `tokio` e `axum`). Módulos `pairing`, `discovery` e `server`. Veja [`packages/kit-rs/README.md`](../kit-rs/README.md).

Ambos consomem os mesmos vetores de `conformance/fixtures/` deste pacote — se você mudar um contrato no TypeScript, atualize os três (TS, Go, Rust) na mesma PR para manter paridade.
