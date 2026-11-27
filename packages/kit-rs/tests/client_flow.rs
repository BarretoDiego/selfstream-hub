#![cfg(all(feature = "axum", feature = "client"))]

use std::net::SocketAddr;
use std::sync::Arc;

use selfstream_kit::discovery::{build_service_manifest, BuildManifestInput};
use selfstream_kit::pairing::{
    ApproveOptions, ClaimStatus, PairingClient, PairingServer, PairingServerOptions,
};
use selfstream_kit::server::{suite_router, SuiteServerOptions};

async fn spawn_server() -> (String, Arc<PairingServer>) {
    let manifest = build_service_manifest(BuildManifestInput {
        app: "nota-bene".into(),
        display_name: "Nota Bene".into(),
        version: "0.1.0".into(),
        ..Default::default()
    })
    .unwrap();
    let pairing = Arc::new(PairingServer::new(PairingServerOptions::default()).unwrap());
    let router = suite_router(SuiteServerOptions::new(manifest, pairing.clone())).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(
            listener,
            router.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .await
        .unwrap();
    });
    (format!("http://{addr}"), pairing)
}

#[tokio::test]
async fn client_pairs_and_verifies_against_kit_server() {
    let (base, server) = spawn_server().await;
    let client = {
        selfstream_kit::pairing::ensure_crypto_provider();
        PairingClient::new(reqwest::Client::new(), &base)
    }
    .unwrap();
    let secret = server.create_secret().secret;

    let claim = client
        .start_claim(&secret, "Mac de teste", "macos")
        .await
        .unwrap();
    assert_eq!(
        client
            .poll(&claim.request_id, &secret)
            .await
            .unwrap()
            .status,
        ClaimStatus::Pending
    );

    server
        .approve(&claim.request_id, ApproveOptions::default())
        .unwrap();
    let approved = client.poll(&claim.request_id, &secret).await.unwrap();
    let token = approved.token.expect("approved claim carries a token");
    client.ack(&claim.request_id, &secret).await.unwrap();

    let verified = client.verify(&token).await.unwrap();
    assert_eq!(verified.app.as_deref(), Some("nota-bene"));
}

#[tokio::test]
async fn verify_with_wrong_token_returns_401() {
    let (base, _server) = spawn_server().await;
    let client = {
        selfstream_kit::pairing::ensure_crypto_provider();
        PairingClient::new(reqwest::Client::new(), &base)
    }
    .unwrap();
    let err = client.verify(&"ab".repeat(32)).await.unwrap_err();
    assert!(matches!(
        err,
        selfstream_kit::pairing::ClientError::Status { status: 401, .. }
    ));
}
