# `selfstream-kit` (`packages/kit-rs`)

Native Rust shared kit for **SelfStream Hub**, providing a reference-compatible, zero-Node-runtime implementation of:

- **`pairing`**: Pairing v2 protocol (HMAC-SHA256 6-digit verification codes with mandatory vector `625877`, secret-free QR URIs, per-device tokens persisted **only** as SHA-256 hex hashes, single-use ephemeral secrets, TTL expiration, individual device revocation, sliding-window rate limiting, and per-route TLS classification: `system-tls` vs `pinned-lan-fingerprint`).
- **`discovery`**: `GET /.well-known/suite-service.json` manifest builder & validator (including secret-leak scanning and legacy slug compatibility) plus dynamic `tailscale status --json` parsing (`MagicDNSSuffix` with zero hardcoded `*.ts.net`, supporting both Tailscale Easy and Headscale + Caddy Self-Hosted).
- **`server`** (optional feature `axum`): ready-to-mount `axum::Router` exposing the manifest, `healthPath`, and all Pairing v2 HTTP endpoints with the exact same paths, status codes, headers, and JSON payloads as `@selfstream/kit` (TypeScript) and `kit-go` (Go).

## Crate Features & Dependencies

| Feature | Extra dependencies | What it enables |
|---|---|---|
| *(default)* | `hmac`, `sha2`, `subtle`, `serde`, `serde_json`, `rand`, `url` | `pairing` + `discovery` (sync, minimal deps) |
| `tokio` | `tokio` | Async `discovery::detect_mesh_dns_suffix_async` |
| `axum` | `axum`, `http`, `tokio` | `server::suite_router` + `demo_server` example |

## Quick Usage

### 1. Pairing v2 & TLS Route Classification (default features)

```rust
use selfstream_kit::pairing::{
    classify_route_url, compute_verification_code, PairingServer, PairingServerOptions,
    RouteClassifyOptions,
};

let code = compute_verification_code(
    "00112233445566778899aabbccddeeff",
    "0123456789abcdef",
)?;
assert_eq!(code, "625877");

let route = classify_route_url(
    "https://homelab.mesh.example.com:8480",
    &RouteClassifyOptions {
        mesh_dns_suffix: Some("mesh.example.com".into()),
    },
)?;
assert_eq!(route.policy.as_str(), "system-tls");

let server = PairingServer::new(PairingServerOptions {
    devices_file: Some("./data/devices.json".into()), // mode 0600, SHA-256 hashes only
    ..Default::default()
})?;
let secret = server.create_secret();
```

### 2. Axum HTTP Server (`features = ["axum"]`)

```rust
use std::net::SocketAddr;
use std::sync::Arc;
use selfstream_kit::discovery::{build_service_manifest, BuildManifestInput};
use selfstream_kit::pairing::{PairingServer, PairingServerOptions};
use selfstream_kit::server::{suite_router, QrConfig, SuiteServerOptions};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let manifest = build_service_manifest(BuildManifestInput {
        app: "revela-photos".into(),
        display_name: "Revela Photos".into(),
        version: "0.1.0".into(),
        capabilities: vec!["sync".into(), "streaming-preview".into()],
        ..Default::default()
    })?;

    let pairing = Arc::new(PairingServer::new(PairingServerOptions {
        devices_file: Some("./data/devices.json".into()),
        ..Default::default()
    })?);

    let mut opts = SuiteServerOptions::new(manifest, pairing);
    opts.qr = Some(QrConfig {
        scheme: None,
        name: None,
        urls: Arc::new(|| vec!["https://homelab.mesh.example.com:8480".into()]),
        fp: None,
    });

    let router = suite_router(opts)?;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:8480").await?;
    axum::serve(
        listener,
        router.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;
    Ok(())
}
```

## Testing & Conformance

### Native Unit & Fixture Tests

Loads all language-neutral JSON fixtures from `packages/suite-kit/conformance/fixtures/` (`pairing-vectors.json` and `manifest-vectors.json`):

```bash
cd packages/kit-rs
cargo test                # core pairing + discovery + fixtures
cargo test --all-features # + axum HTTP router integration tests
```

### Black-Box Conformance CLI

```bash
# Terminal 1: start the demo server in DEMO_MODE
DEMO_MODE=1 PORT=8591 cargo run --release --manifest-path packages/kit-rs/Cargo.toml --example demo_server --features axum

# Terminal 2: run the canonical Suite conformance suite
node packages/suite-kit/bin/suite-conformance.mjs --url http://127.0.0.1:8591 --demo
```

## Measured Footprint (macOS arm64, `rustc 1.96.0`)

Built with release profile (`opt-level = "z"`, `lto = true`, `codegen-units = 1`, `panic = "abort"`, `strip = true`):

| Metric | Value |
|---|---|
| Release binary (`examples/demo_server`) | **899 KB** (`920,560 bytes`) |
| Idle RSS (after listen) | **2.5 MB** (`2,576 KB`) |
| RSS after 1,000 manifest requests (`ab -n 1000 -c 10`) | **2.9 MB** (`2,976 KB`) |
| Throughput (`GET /.well-known/suite-service.json`) | **~24,100–27,500 req/s** (`0` failed, `~0.36–0.41 ms` mean) |
| Conformance CLI (`--demo`) | **PASS (13/13 checks)** |
| `scratch` Docker image (`Dockerfile`) | Multi-stage Alpine musl → `FROM scratch` (~1.2 MB estimated with CA certs; Docker daemon offline during measurement) |

## License

`AGPL-3.0-or-later`
