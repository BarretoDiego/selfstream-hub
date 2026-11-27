//! End to end: deep-link pairing against a real Pairing v2 server over pinned TLS, then the
//! loopback gateway proxying with the device token.

use std::collections::HashMap;
use std::convert::Infallible;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use selfstream_desktop::core::{AppIdentity, PairingView, ShellCore};
use selfstream_desktop::gateway::{Gateway, UiAssets};
use selfstream_desktop::vault::MemoryVault;
use selfstream_kit::discovery::{build_service_manifest, BuildManifestInput};
use selfstream_kit::pairing::{
    compute_cert_fingerprint_sha256, ApproveOptions, PairingServer, PairingServerOptions,
};
use selfstream_kit::server::{suite_router, SuiteServerOptions};
use serde_json::{json, Value};

const IDENTITY: AppIdentity = AppIdentity {
    slug: "nota-bene",
    legacy_scheme: Some("caderno"),
    display_name: "Nota Bene",
};

struct MapAssets(HashMap<&'static str, &'static str>);

impl UiAssets for MapAssets {
    fn get(&self, path: &str) -> Option<(Vec<u8>, String)> {
        let body = self.0.get(path)?;
        let mime = if path.ends_with(".html") {
            "text/html"
        } else {
            "text/javascript"
        };
        Some((body.as_bytes().to_vec(), mime.to_string()))
    }
}

async fn echo(headers: HeaderMap) -> impl IntoResponse {
    let get = |k: header::HeaderName| {
        headers
            .get(k)
            .and_then(|v| v.to_str().ok())
            .map(str::to_string)
    };
    axum::Json(json!({
        "authorization": get(header::AUTHORIZATION),
        "origin": get(header::ORIGIN),
        "cookie": get(header::COOKIE),
    }))
}

async fn ranged(headers: HeaderMap) -> Response {
    let full = b"0123456789";
    if headers.get(header::RANGE).and_then(|v| v.to_str().ok()) == Some("bytes=2-5") {
        return Response::builder()
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_RANGE, "bytes 2-5/10")
            .header(header::SET_COOKIE, "upstream=1")
            .body(Body::from(&full[2..6]))
            .unwrap();
    }
    Body::from(&full[..]).into_response()
}

async fn sse() -> Response {
    let events =
        futures_util::stream::iter([Ok::<_, Infallible>("data: one\n\n"), Ok("data: two\n\n")]);
    Response::builder()
        .header(header::CONTENT_TYPE, "text/event-stream")
        .body(Body::from_stream(events))
        .unwrap()
}

/// Nota Bene-like server over TLS with a self-signed cert. Returns (origin, fp, pairing).
async fn spawn_upstream() -> (String, String, Arc<PairingServer>) {
    let manifest = build_service_manifest(BuildManifestInput {
        app: "nota-bene".into(),
        display_name: "Nota Bene".into(),
        version: "0.1.0".into(),
        ..Default::default()
    })
    .unwrap();
    let pairing = Arc::new(PairingServer::new(PairingServerOptions::default()).unwrap());
    let mut opts = SuiteServerOptions::new(manifest, pairing.clone());
    opts.server_name = Some("Homelab".into());
    let app = suite_router(opts)
        .unwrap()
        .route("/v1/echo", get(echo))
        .route("/v1/range", get(ranged))
        .route("/v1/events", get(sse));

    let cert = rcgen::generate_simple_self_signed(vec!["127.0.0.1".into()]).unwrap();
    let der = cert.cert.der().clone();
    let fp = compute_cert_fingerprint_sha256(der.as_ref());
    let key = rustls::pki_types::PrivateKeyDer::Pkcs8(cert.signing_key.serialize_der().into());
    let mut config = rustls::ServerConfig::builder_with_provider(Arc::new(
        rustls::crypto::ring::default_provider(),
    ))
    .with_safe_default_protocol_versions()
    .unwrap()
    .with_no_client_auth()
    .with_single_cert(vec![der], key)
    .unwrap();
    config.alpn_protocols = vec![b"http/1.1".to_vec()];
    let acceptor = tokio_rustls::TlsAcceptor::from(Arc::new(config));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        while let Ok((tcp, remote)) = listener.accept().await {
            let acceptor = acceptor.clone();
            let app = app.clone();
            tokio::spawn(async move {
                let Ok(tls) = acceptor.accept(tcp).await else {
                    return;
                };
                let svc = hyper::service::service_fn(
                    move |mut req: hyper::Request<hyper::body::Incoming>| {
                        req.extensions_mut()
                            .insert(axum::extract::ConnectInfo::<SocketAddr>(remote));
                        let app = app.clone();
                        async move {
                            use tower::ServiceExt;
                            app.oneshot(req.map(Body::new)).await
                        }
                    },
                );
                let _ = hyper_util::server::conn::auto::Builder::new(
                    hyper_util::rt::TokioExecutor::new(),
                )
                .serve_connection(hyper_util::rt::TokioIo::new(tls), svc)
                .await;
            });
        }
    });
    (format!("https://127.0.0.1:{}", addr.port()), fp, pairing)
}

struct Harness {
    core: Arc<ShellCore>,
    base: String,
    host: String,
    cookie: String,
    http: reqwest::Client,
}

async fn spawn_gateway() -> Harness {
    let core = Arc::new(ShellCore::new(
        IDENTITY,
        "Mac de teste".into(),
        Box::new(MemoryVault::default()),
        std::env::temp_dir().join(format!("ss-shell-{}.json", rand_suffix())),
    ));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let gw = Arc::new(Gateway {
        port,
        launch_secret: "s3cret".into(),
        api_prefixes: vec!["/v1/".into()],
        app_version: "0.1.0".into(),
        assets: Arc::new(MapAssets(HashMap::from([
            ("index.html", "<html>app</html>"),
            ("assets/app.js", "console.log(1)"),
        ]))),
        core: core.clone(),
        notifier: Arc::new(|_, _| {}),
    });
    let router = gw.router();
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    Harness {
        core,
        base: format!("http://127.0.0.1:{port}"),
        host: format!("127.0.0.1:{port}"),
        cookie: "ss_shell=s3cret".into(),
        http: reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .unwrap(),
    }
}

fn rand_suffix() -> String {
    selfstream_kit::pairing::generate_nonce()
}

impl Harness {
    async fn get(&self, path: &str, extra: &[(&str, &str)]) -> reqwest::Response {
        let mut req = self
            .http
            .get(format!("{}{path}", self.base))
            .header("cookie", &self.cookie);
        for (k, v) in extra {
            req = req.header(*k, *v);
        }
        req.send().await.unwrap()
    }

    /// Pairs through the deep-link flow and approves on the server side.
    async fn pair(&self, origin: &str, fp: &str, server: &PairingServer) -> String {
        let secret = server.create_secret().secret;
        let uri = format!("caderno://pair?v=2&name=Homelab&pair={secret}&url={origin}&fp={fp}");
        self.core.pair_from_uri(&uri).await.unwrap();
        assert!(matches!(
            self.core.view(),
            PairingView::AwaitingApproval { .. }
        ));
        let request_id = server.pending()[0].request_id.clone();
        let device = server
            .approve(&request_id, ApproveOptions::default())
            .unwrap();
        for _ in 0..50 {
            if self.core.is_paired() {
                return device.id;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        panic!("pairing did not complete: {:?}", self.core.view());
    }
}

fn init() {
    selfstream_kit::pairing::ensure_crypto_provider();
}

#[tokio::test]
async fn boot_sets_cookie_and_requests_without_it_are_refused() {
    init();
    let h = spawn_gateway().await;
    let boot = h
        .http
        .get(format!("{}/__shell/boot?k=s3cret", h.base))
        .send()
        .await
        .unwrap();
    assert_eq!(boot.status(), StatusCode::FOUND);
    let cookie = boot.headers()[header::SET_COOKIE].to_str().unwrap();
    assert!(cookie.starts_with("ss_shell=s3cret;") && cookie.contains("HttpOnly"));

    let bad_boot = h
        .http
        .get(format!("{}/__shell/boot?k=nope", h.base))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_boot.status(), StatusCode::FORBIDDEN);
    let no_cookie = h.http.get(format!("{}/", h.base)).send().await.unwrap();
    assert_eq!(no_cookie.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn boot_redirects_to_local_next_path_only() {
    init();
    let h = spawn_gateway().await;
    let go = |next: &'static str| {
        let url = format!("{}/__shell/boot?k=s3cret&next={next}", h.base);
        let http = h.http.clone();
        async move { http.get(url).send().await.unwrap() }
    };
    // A deep link can navigate before the first page load: boot must still set the cookie.
    let pair = go("%2F__shell%2Fpair").await;
    assert_eq!(pair.headers()[header::LOCATION], "/__shell/pair");
    assert!(pair.headers().contains_key(header::SET_COOKIE));
    for evil in [
        "%2F%2Fevil.example",
        "https%3A%2F%2Fevil.example",
        "%2F%5Cevil.example",
    ] {
        assert_eq!(
            go(evil).await.headers()[header::LOCATION],
            "/",
            "next={evil}"
        );
    }
}

#[tokio::test]
async fn foreign_host_header_is_refused() {
    init();
    let h = spawn_gateway().await;
    let resp = h.get("/", &[("host", "evil.example:80")]).await;
    assert_eq!(resp.status(), StatusCode::MISDIRECTED_REQUEST);
    let _ = &h.host;
}

#[tokio::test]
async fn unpaired_gateway_redirects_ui_and_blocks_api() {
    init();
    let h = spawn_gateway().await;
    let ui = h.get("/", &[]).await;
    assert_eq!(ui.headers()[header::LOCATION], "/__shell/pair");
    assert_eq!(
        h.get("/v1/echo", &[]).await.status(),
        StatusCode::SERVICE_UNAVAILABLE
    );
    let page = h.get("/__shell/pair", &[]).await.text().await.unwrap();
    assert!(page.contains("Avançado"));
}

#[tokio::test]
async fn link_for_another_app_is_rejected() {
    init();
    let h = spawn_gateway().await;
    let err = h
        .core
        .pair_from_uri("fototeca://pair?v=2&name=X&pair=00112233445566778899aabbccddeeff&url=https://x.example.ts.net")
        .await
        .unwrap_err();
    assert!(err.to_string().contains("fototeca"));
}

#[tokio::test]
async fn paired_gateway_proxies_with_device_token_only() {
    init();
    let (origin, fp, server) = spawn_upstream().await;
    let h = spawn_gateway().await;
    h.pair(&origin, &fp, &server).await;

    let session: Value = h.get("/__shell/session", &[]).await.json().await.unwrap();
    assert_eq!(session["shell"], true);
    assert_eq!(session["server"], "Homelab");

    let seen: Value = h
        .get(
            "/v1/echo",
            &[
                ("authorization", "Bearer fake"),
                ("origin", "https://evil.example"),
            ],
        )
        .await
        .json()
        .await
        .unwrap();
    let auth = seen["authorization"].as_str().unwrap();
    assert!(auth.starts_with("Bearer ") && auth != "Bearer fake" && auth.len() == 7 + 64);
    assert_eq!(seen["origin"], Value::Null);
    assert_eq!(seen["cookie"], Value::Null);
}

#[tokio::test]
async fn proxy_passes_range_and_strips_upstream_cookies() {
    init();
    let (origin, fp, server) = spawn_upstream().await;
    let h = spawn_gateway().await;
    h.pair(&origin, &fp, &server).await;

    let resp = h.get("/v1/range", &[("range", "bytes=2-5")]).await;
    assert_eq!(resp.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(resp.headers()[header::CONTENT_RANGE], "bytes 2-5/10");
    assert!(resp.headers().get(header::SET_COOKIE).is_none());
    assert_eq!(resp.text().await.unwrap(), "2345");
}

#[tokio::test]
async fn proxy_streams_server_sent_events() {
    init();
    let (origin, fp, server) = spawn_upstream().await;
    let h = spawn_gateway().await;
    h.pair(&origin, &fp, &server).await;

    let resp = h.get("/v1/events", &[]).await;
    assert_eq!(resp.headers()[header::CONTENT_TYPE], "text/event-stream");
    assert_eq!(resp.text().await.unwrap(), "data: one\n\ndata: two\n\n");
}

#[tokio::test]
async fn static_assets_spa_fallback_and_service_worker_block() {
    init();
    let (origin, fp, server) = spawn_upstream().await;
    let h = spawn_gateway().await;
    h.pair(&origin, &fp, &server).await;

    assert_eq!(
        h.get("/notes/42", &[]).await.text().await.unwrap(),
        "<html>app</html>"
    );
    assert_eq!(h.get("/assets/app.js", &[]).await.status(), StatusCode::OK);
    assert_eq!(
        h.get("/assets/missing.js", &[]).await.status(),
        StatusCode::NOT_FOUND
    );
    let sw = h.get("/sw.js", &[("service-worker", "script")]).await;
    assert_eq!(sw.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn revoked_device_returns_to_pairing_with_reason() {
    init();
    let (origin, fp, server) = spawn_upstream().await;
    let h = spawn_gateway().await;
    let device_id = h.pair(&origin, &fp, &server).await;

    server.revoke(&device_id).unwrap();
    h.core.connect().await;
    match h.core.view() {
        PairingView::Unpaired { error: Some(e) } => assert!(e.contains("desconectado")),
        other => panic!("expected unpaired with reason, got {other:?}"),
    }
}
