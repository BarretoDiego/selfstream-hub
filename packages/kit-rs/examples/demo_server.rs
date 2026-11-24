use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use selfstream_kit::discovery::{build_service_manifest, BuildManifestInput, DEFAULT_LICENSE};
use selfstream_kit::pairing::{PairingServer, PairingServerOptions};
use selfstream_kit::server::{suite_router, QrConfig, SuiteServerOptions};

fn env_or(key: &str, fallback: &str) -> String {
    std::env::var(key)
        .ok()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| fallback.to_string())
}

#[tokio::main]
async fn main() {
    let host = env_or("HOST", "127.0.0.1");
    let port: u16 = env_or("PORT", "8591")
        .parse()
        .expect("PORT must be a valid u16");
    let app_id = env_or("APP_ID", "revela-photos");
    let display_name = env_or("DISPLAY_NAME", "SelfStream Demo (Rust)");
    let demo_url = env_or("DEMO_PUBLIC_URL", "https://demo.mesh.invalid:8480");
    let devices_file = std::env::var("DEVICES_FILE")
        .ok()
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    let demo_mode = env_or("DEMO_MODE", "1");

    let manifest = build_service_manifest(BuildManifestInput {
        app: app_id,
        display_name: display_name.clone(),
        version: "0.1.0".to_string(),
        capabilities: vec!["pairing-v2".to_string(), "demo".to_string()],
        health_path: Some("/healthz".to_string()),
        license: Some(DEFAULT_LICENSE.to_string()),
        ..Default::default()
    })
    .expect("build service manifest");

    let pairing = Arc::new(
        PairingServer::new(PairingServerOptions {
            devices_file,
            ..Default::default()
        })
        .expect("init pairing server"),
    );

    let mut opts = SuiteServerOptions::new(manifest.clone(), pairing);
    opts.server_name = Some(display_name);
    opts.qr = Some(QrConfig {
        scheme: None,
        name: None,
        urls: Arc::new(move || vec![demo_url.clone()]),
        fp: None,
    });

    let app = suite_router(opts).expect("build suite router");

    let addr: SocketAddr = format!("{host}:{port}").parse().expect("valid SocketAddr");
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("bind tcp listener");
    let local_addr = listener.local_addr().expect("local_addr");

    eprintln!(
        "kit-rs demo_server listening on http://{local_addr} (app={} DEMO_MODE={demo_mode})",
        manifest.app
    );

    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown_signal())
    .await
    .expect("axum serve");
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}
