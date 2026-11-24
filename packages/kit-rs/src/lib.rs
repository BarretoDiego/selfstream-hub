//! SelfStream Hub shared kit (`selfstream-kit`).
//!
//! Reference-compatible Rust implementation of:
//! - [`pairing`]: Pairing v2 (HMAC-SHA256 6-digit verification codes, secret-free QR URIs,
//!   per-device SHA-256 hashed tokens, single-use secrets, rate limiting, TLS route classification)
//! - [`discovery`]: `/.well-known/suite-service.json` manifest builder/validator and dynamic
//!   `tailscale status --json` parsing (`MagicDNSSuffix` without hardcoding `*.ts.net`)
//! - [`server`] (feature `axum`): ready-to-mount `axum::Router` implementing the exact same HTTP
//!   contract as `@barreto-suite/kit` and `kit-go`.

pub mod discovery;
pub mod pairing;

#[cfg(feature = "axum")]
pub mod server;
