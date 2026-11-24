# `kit-go` (`packages/kit-go`)

Stdlib-first Go shared kit for **SelfStream Hub** (`module github.com/selfstream-hub/kit-go`, Go ≥ 1.22), providing a reference-compatible implementation of:

- **`pairing`**: Pairing v2 protocol (HMAC-SHA256 6-digit verification codes with mandatory vector `625877`, secret-free QR URIs, per-device tokens persisted **only** as SHA-256 hex hashes, single-use ephemeral secrets, TTL expiration, individual device revocation, sliding-window rate limiting, and per-route TLS classification: `system-tls` vs `pinned-lan-fingerprint`).
  - Pluggable `DeviceStore` interface with `MemoryStore`, `JSONFileStore` (atomic temp+rename, `0600` file / `0700` dir), and optional CGO-free `SQLiteStore` via build tag `-tags sqlite` (`modernc.org/sqlite`).
- **`discovery`**: `GET /.well-known/suite-service.json` manifest builder & validator (including secret-leak scanning and legacy slug compatibility) plus dynamic `tailscale status --json` parsing (`MagicDNSSuffix` with zero hardcoded `*.ts.net`, supporting both Tailscale Easy and Headscale + Caddy Self-Hosted) and parallel mesh probing (`Client`).
- **`server`**: stdlib `http.Handler` mounting `/.well-known/suite-service.json`, `healthPath`, and all Pairing v2 public & admin endpoints with the exact same paths, status codes, headers, and JSON payloads as `@selfstream/kit` (TypeScript) and `selfstream-kit` (Rust).

Default builds (without `-tags sqlite`) compile using **Go standard library only** (`net/http`, `crypto/hmac`, `crypto/sha256`, `crypto/subtle`, `net/netip`).

## Quick Usage

### 1. Unified Suite HTTP Server

```go
package main

import (
	"log"
	"net/http"

	"github.com/selfstream-hub/kit-go/discovery"
	"github.com/selfstream-hub/kit-go/pairing"
	"github.com/selfstream-hub/kit-go/server"
)

func main() {
	manifest, err := discovery.BuildServiceManifest(discovery.BuildManifestInput{
		App:          "revela-photos",
		DisplayName:  "Revela Photos",
		Version:      "0.1.0",
		Capabilities: []string{"sync", "streaming-preview"},
	})
	if err != nil {
		log.Fatal(err)
	}

	pairingSrv, err := pairing.NewServer(pairing.ServerOptions{
		DevicesFile: "./data/devices.json", // atomic 0600, SHA-256 token hashes only
	})
	if err != nil {
		log.Fatal(err)
	}

	handler, err := server.NewHandler(server.Options{
		Manifest:   manifest,
		Pairing:    pairingSrv,
		ServerName: "HomeLab",
		QR: &server.QRConfig{
			URLs: func() []string { return []string{"https://homelab.mesh.example.com:8480"} },
		},
		Next: myAppMux, // optional fallback handler for app-specific routes
	})
	if err != nil {
		log.Fatal(err)
	}

	log.Fatal(http.ListenAndServe("127.0.0.1:8480", handler))
}
```

### 2. Optional SQLite Persistence (Zero CGO)

Build or test with `-tags sqlite` to enable `pairing.NewSQLiteStore`:

```go
store, err := pairing.NewSQLiteStore("./data/devices.db")
if err != nil {
	log.Fatal(err)
}
defer store.Close()

pairingSrv, err := pairing.NewServer(pairing.ServerOptions{Store: store})
```

### 3. Dynamic Mesh Suffix & TLS Policy

```go
suffix := discovery.DetectMeshDNSSuffix(ctx, discovery.ClientOptions{})
route, err := pairing.ClassifyRouteURL("https://homelab.mesh.example.com:8480", pairing.RouteClassifyOptions{
	MeshDNSSuffix: suffix,
})
// route.Policy == pairing.TLSPolicySystemTLS
```

## Testing & Conformance

### Native Unit & Fixture Tests

Loads all language-neutral JSON fixtures from `packages/suite-kit/conformance/fixtures/` (`pairing-vectors.json` and `manifest-vectors.json`):

```bash
cd packages/kit-go
go test ./pairing ./discovery ./server -cover -race
go test -tags sqlite ./pairing -cover -race
```

### Black-Box Conformance CLI

```bash
# Terminal 1: start the demo server in DEMO_MODE
DEMO_MODE=1 PORT=8590 go run ./packages/kit-go/cmd/demo-server

# Terminal 2: run the canonical Suite conformance suite
node packages/suite-kit/bin/suite-conformance.mjs --url http://127.0.0.1:8590 --demo
```

## Measured Footprint (macOS arm64, `go1.27.4`)

Built with `go build -trimpath -ldflags="-s -w" ./cmd/demo-server` (default stdlib-only build):

| Metric | Value |
|---|---|
| Release binary (`cmd/demo-server`) | **6.3 MB** (`6,607,810 bytes`) |
| Idle RSS | **11.2 MB** (`11,504 KB`) |
| RSS after 1,000 manifest requests (`ab -n 1000 -c 10`) | **17.1 MB** (`17,552 KB`) |
| Throughput (`GET /.well-known/suite-service.json`) | **~27,988 req/s** (`0` failed, `0.357 ms` mean) |
| Test coverage (`pairing` / `discovery` / `server` / total) | **91.5% / 93.5% / 92.1% / 92.2%** |
| Conformance CLI (`--demo`) | **PASS (13/13 checks)** |
| `scratch` Docker image (`Dockerfile`) | Multi-stage Alpine `CGO_ENABLED=0` → `FROM scratch` (~6.6 MB estimated with CA certs; Docker daemon offline during measurement) |

## License

`AGPL-3.0-or-later`
