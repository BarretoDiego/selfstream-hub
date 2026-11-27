//! Pairing v2 HTTP client (feature `client`).
//!
//! Used by native clients (desktop shell, CLIs) to claim, poll, acknowledge and verify a
//! pairing against any SelfStream Hub server. TLS follows the per-route policy of
//! [`crate::pairing::tls`]: system trust for DNS names, exact SHA-256 leaf pinning (`fp`)
//! for LAN/IP routes.

use std::sync::Arc;
use std::time::Duration;

use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::crypto::{verify_tls12_signature, verify_tls13_signature, CryptoProvider};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{DigitallySignedStruct, SignatureScheme};
use serde::{Deserialize, Serialize};
use url::Url;

use crate::pairing::crypto::{compute_verification_code, generate_nonce};
use crate::pairing::server::{ClaimResponse, DeviceRole, PollResponse};
use crate::pairing::tls::{
    classify_route_url, normalize_fingerprint, verify_lan_certificate_fingerprint,
    RouteClassifyOptions,
};

/// Errors returned by [`PairingClient`] and [`http_client_for_route`].
#[derive(Debug, thiserror::Error)]
pub enum ClientError {
    #[error("invalid route: {0}")]
    InvalidRoute(String),
    #[error("route {0} needs a certificate fingerprint (fp)")]
    MissingFingerprint(String),
    #[error("network error: {0}")]
    Http(#[from] reqwest::Error),
    #[error("server answered {status}: {code} {message}")]
    Status {
        status: u16,
        code: String,
        message: String,
    },
    #[error("verification code mismatch (server {server}, local {local}): possible interception")]
    CodeMismatch { server: String, local: String },
    #[error("invalid pairing input: {0}")]
    Invalid(String),
}

/// A claim accepted by the server and checked against the locally computed code.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartedClaim {
    pub request_id: String,
    pub code: String,
    pub expires_in_sec: u64,
}

/// Response of `GET /v1/pair` with a valid Bearer token.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairVerification {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub app: Option<String>,
    #[serde(default)]
    pub version: Option<String>,
    #[serde(default)]
    pub device_id: Option<String>,
    #[serde(default)]
    pub role: Option<DeviceRole>,
    #[serde(default)]
    pub capabilities: Vec<String>,
}

/// Builds an HTTP client honoring the TLS policy of `route_url`.
///
/// DNS routes (`*.ts.net`, Headscale suffix, public domains) use the system trust store.
/// LAN/IP routes require `fp` and accept only a leaf certificate with that SHA-256.
pub fn http_client_for_route(
    route_url: &str,
    fp: Option<&str>,
    opts: &RouteClassifyOptions,
) -> Result<reqwest::Client, ClientError> {
    let route = classify_route_url(route_url, opts).map_err(ClientError::InvalidRoute)?;
    let builder = base_builder();
    if !route.requires_fingerprint {
        return Ok(builder.build()?);
    }
    let fp = fp
        .and_then(normalize_fingerprint)
        .ok_or_else(|| ClientError::MissingFingerprint(route.url.clone()))?;
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let verifier = Arc::new(PinnedLeafVerifier {
        fp,
        provider: provider.clone(),
    });
    let tls = rustls::ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|e| ClientError::Invalid(e.to_string()))?
        .dangerous()
        .with_custom_certificate_verifier(verifier)
        .with_no_client_auth();
    Ok(builder.use_preconfigured_tls(tls).build()?)
}

/// Installs `ring` as the process-wide rustls provider (needed by reqwest's
/// `rustls-no-provider` build). Idempotent; call before any HTTP client is built.
pub fn ensure_crypto_provider() {
    // Err only means a provider is already installed.
    let _ = rustls::crypto::ring::default_provider().install_default();
}

fn base_builder() -> reqwest::ClientBuilder {
    ensure_crypto_provider();
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(8))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(concat!("selfstream-kit/", env!("CARGO_PKG_VERSION")))
}

/// Accepts exactly one leaf certificate (by SHA-256) and still checks handshake signatures.
#[derive(Debug)]
struct PinnedLeafVerifier {
    fp: String,
    provider: Arc<CryptoProvider>,
}

impl ServerCertVerifier for PinnedLeafVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        if verify_lan_certificate_fingerprint(&self.fp, end_entity.as_ref()) {
            Ok(ServerCertVerified::assertion())
        } else {
            Err(rustls::Error::General(
                "certificate fingerprint does not match pairing fp".into(),
            ))
        }
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        verify_tls12_signature(
            message,
            cert,
            dss,
            &self.provider.signature_verification_algorithms,
        )
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        verify_tls13_signature(
            message,
            cert,
            dss,
            &self.provider.signature_verification_algorithms,
        )
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.provider
            .signature_verification_algorithms
            .supported_schemes()
    }
}

/// Pairing v2 client bound to one server base URL.
#[derive(Debug, Clone)]
pub struct PairingClient {
    http: reqwest::Client,
    base: Url,
}

impl PairingClient {
    /// `base` is the server origin, e.g. `https://host.tailnet.ts.net:8530`.
    pub fn new(http: reqwest::Client, base: &str) -> Result<Self, ClientError> {
        let base = Url::parse(base).map_err(|e| ClientError::InvalidRoute(e.to_string()))?;
        Ok(Self { http, base })
    }

    fn url(&self, path: &str) -> Result<Url, ClientError> {
        self.base
            .join(path)
            .map_err(|e| ClientError::InvalidRoute(e.to_string()))
    }

    /// `POST /v1/pair/claim`, then checks the server code against the local HMAC.
    pub async fn start_claim(
        &self,
        secret: &str,
        device: &str,
        platform: &str,
    ) -> Result<StartedClaim, ClientError> {
        let nonce = generate_nonce();
        let local = compute_verification_code(secret, &nonce).map_err(ClientError::Invalid)?;
        let resp = self
            .http
            .post(self.url("/v1/pair/claim")?)
            .json(&serde_json::json!({
                "secret": secret, "device": device, "platform": platform, "nonce": nonce
            }))
            .send()
            .await?;
        let claim: ClaimResponse = expect_json(resp).await?;
        if claim.code != local {
            return Err(ClientError::CodeMismatch {
                server: claim.code,
                local,
            });
        }
        Ok(StartedClaim {
            request_id: claim.request_id,
            code: claim.code,
            expires_in_sec: claim.expires_in_sec,
        })
    }

    /// `GET /v1/pair/claim/{id}` with `X-Pair-Secret`.
    pub async fn poll(&self, request_id: &str, secret: &str) -> Result<PollResponse, ClientError> {
        let resp = self
            .http
            .get(self.url(&format!("/v1/pair/claim/{request_id}"))?)
            .header("X-Pair-Secret", secret)
            .send()
            .await?;
        expect_json(resp).await
    }

    /// `POST /v1/pair/claim/{id}/ack` once the token is stored safely.
    pub async fn ack(&self, request_id: &str, secret: &str) -> Result<(), ClientError> {
        let resp = self
            .http
            .post(self.url(&format!("/v1/pair/claim/{request_id}/ack"))?)
            .header("X-Pair-Secret", secret)
            .send()
            .await?;
        expect_success(resp).await
    }

    /// `GET /v1/pair` with the device token.
    pub async fn verify(&self, token: &str) -> Result<PairVerification, ClientError> {
        let resp = self
            .http
            .get(self.url("/v1/pair")?)
            .bearer_auth(token)
            .send()
            .await?;
        expect_json(resp).await
    }
}

async fn expect_success(resp: reqwest::Response) -> Result<(), ClientError> {
    if resp.status().is_success() {
        return Ok(());
    }
    Err(status_error(resp).await)
}

async fn expect_json<T: serde::de::DeserializeOwned>(
    resp: reqwest::Response,
) -> Result<T, ClientError> {
    if !resp.status().is_success() {
        return Err(status_error(resp).await);
    }
    Ok(resp.json().await?)
}

async fn status_error(resp: reqwest::Response) -> ClientError {
    let status = resp.status().as_u16();
    let body: serde_json::Value = resp.json().await.unwrap_or_default();
    let field = |k: &str| {
        body.get(k)
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string()
    };
    ClientError::Status {
        status,
        code: field("error"),
        message: field("message"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lan_route_without_fp_is_rejected() {
        let err = http_client_for_route("https://192.168.1.10:8530", None, &Default::default())
            .unwrap_err();
        assert!(matches!(err, ClientError::MissingFingerprint(_)));
    }

    #[test]
    fn mesh_route_uses_system_tls_without_fp() {
        let client = http_client_for_route(
            "https://host.example.ts.net:8530",
            None,
            &Default::default(),
        );
        assert!(client.is_ok());
    }

    #[test]
    fn http_route_is_rejected() {
        let err =
            http_client_for_route("http://host.example.ts.net:8530", None, &Default::default())
                .unwrap_err();
        assert!(matches!(err, ClientError::InvalidRoute(_)));
    }
}
