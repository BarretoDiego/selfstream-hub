#![cfg(feature = "client")]
//! LAN routes accept only the leaf certificate whose SHA-256 matches the pairing `fp`.

use std::sync::Arc;

use selfstream_kit::pairing::{compute_cert_fingerprint_sha256, http_client_for_route};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

/// Serves `HTTP/1.1 200 ok` over TLS with a fresh self-signed cert; returns (port, fp).
async fn spawn_tls_server() -> (u16, String) {
    let cert = rcgen::generate_simple_self_signed(vec!["127.0.0.1".into()]).unwrap();
    let der = cert.cert.der().clone();
    let fp = compute_cert_fingerprint_sha256(der.as_ref());
    let key = rustls::pki_types::PrivateKeyDer::Pkcs8(cert.signing_key.serialize_der().into());
    let config = rustls::ServerConfig::builder_with_provider(Arc::new(
        rustls::crypto::ring::default_provider(),
    ))
    .with_safe_default_protocol_versions()
    .unwrap()
    .with_no_client_auth()
    .with_single_cert(vec![der], key)
    .unwrap();
    let acceptor = tokio_rustls::TlsAcceptor::from(Arc::new(config));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        while let Ok((tcp, _)) = listener.accept().await {
            let acceptor = acceptor.clone();
            tokio::spawn(async move {
                if let Ok(mut tls) = acceptor.accept(tcp).await {
                    let mut buf = [0u8; 2048];
                    let _ = tls.read(&mut buf).await;
                    let _ = tls
                        .write_all(
                            b"HTTP/1.1 200 OK\r\ncontent-length: 2\r\nconnection: close\r\n\r\nok",
                        )
                        .await;
                    let _ = tls.shutdown().await;
                }
            });
        }
    });
    (port, fp)
}

#[tokio::test]
async fn pinned_client_accepts_matching_fingerprint() {
    let (port, fp) = spawn_tls_server().await;
    let url = format!("https://127.0.0.1:{port}");
    let client = http_client_for_route(&url, Some(&fp), &Default::default()).unwrap();
    let body = client.get(&url).send().await.unwrap().text().await.unwrap();
    assert_eq!(body, "ok");
}

#[tokio::test]
async fn pinned_client_rejects_other_fingerprint() {
    let (port, _fp) = spawn_tls_server().await;
    let url = format!("https://127.0.0.1:{port}");
    let client = http_client_for_route(&url, Some(&"0".repeat(64)), &Default::default()).unwrap();
    assert!(client.get(&url).send().await.is_err());
}
