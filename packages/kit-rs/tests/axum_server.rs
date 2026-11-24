#![cfg(feature = "axum")]

use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use axum::body::{to_bytes, Body};
use axum::extract::ConnectInfo;
use axum::http::{Method, Request, StatusCode};
use selfstream_kit::discovery::{
    build_service_manifest, validate_service_manifest_json, BuildManifestInput, SUITE_MANIFEST_PATH,
};
use selfstream_kit::pairing::{
    compute_verification_code, is_valid_device_token_hex, parse_pairing_uri, PairingServer,
    PairingServerOptions, SlidingWindowRateLimiter,
};
use selfstream_kit::server::{suite_router, QrConfig, SuiteServerOptions};
use serde_json::{json, Value};
use tower::ServiceExt;

fn make_request(
    method: Method,
    uri: &str,
    remote: SocketAddr,
    headers: &[(&str, &str)],
    body: Option<String>,
) -> Request<Body> {
    let mut builder = Request::builder().method(method).uri(uri);
    for (k, v) in headers {
        builder = builder.header(*k, *v);
    }
    let mut req = builder
        .body(match body {
            Some(s) => Body::from(s),
            None => Body::empty(),
        })
        .unwrap();
    req.extensions_mut().insert(ConnectInfo(remote));
    req
}

async fn response_json(resp: axum::response::Response) -> (StatusCode, Value) {
    let status = resp.status();
    let bytes = to_bytes(resp.into_body(), 1024 * 1024).await.unwrap();
    let val = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, val)
}

#[tokio::test]
async fn full_axum_http_pairing_flow() {
    let manifest = build_service_manifest(BuildManifestInput {
        app: "revela-photos".into(),
        display_name: "Revela Photos".into(),
        version: "0.1.0".into(),
        capabilities: vec!["sync".into(), "demo".into()],
        ..Default::default()
    })
    .unwrap();
    let pairing = Arc::new(PairingServer::new(PairingServerOptions::default()).unwrap());
    let mut opts = SuiteServerOptions::new(manifest, pairing);
    opts.server_name = Some("HomeLab".into());
    opts.qr = Some(QrConfig {
        scheme: None,
        name: None,
        urls: Arc::new(|| vec!["https://homelab.mesh.example.com:8480".into()]),
        fp: None,
    });
    let app = suite_router(opts).unwrap();

    let local = SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), 50000);
    let remote = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(198, 51, 100, 10)), 50001);

    // 1. Manifest
    let resp = app
        .clone()
        .oneshot(make_request(Method::GET, SUITE_MANIFEST_PATH, remote, &[], None))
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body = to_bytes(resp.into_body(), 65536).await.unwrap();
    assert!(validate_service_manifest_json(std::str::from_utf8(&body).unwrap()).valid);

    // 2. Health
    let (status, val) = response_json(
        app.clone()
            .oneshot(make_request(Method::GET, "/healthz", remote, &[], None))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(val["ok"], Value::Bool(true));

    // 3. GET /v1/pair unauthenticated -> 401
    let (status, _) = response_json(
        app.clone()
            .oneshot(make_request(Method::GET, "/v1/pair", remote, &[], None))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // 4. Admin from remote -> 403; loopback with XFF -> 403
    let (status, _) = response_json(
        app.clone()
            .oneshot(make_request(Method::POST, "/v1/admin/pair/secret", remote, &[], None))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _) = response_json(
        app.clone()
            .oneshot(make_request(
                Method::POST,
                "/v1/admin/pair/secret",
                local,
                &[("x-forwarded-for", "100.64.0.5")],
                None,
            ))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    // 5. Admin create secret -> 201 + valid QR URI
    let (status, sec_val) = response_json(
        app.clone()
            .oneshot(make_request(Method::POST, "/v1/admin/pair/secret", local, &[], None))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let secret = sec_val["secret"].as_str().unwrap().to_string();
    let uri = sec_val["uri"].as_str().unwrap();
    let parsed_uri = parse_pairing_uri(uri).unwrap();
    assert_eq!(parsed_uri.pair, secret);

    // 6. Claim -> 202 + matching HMAC-SHA256 code
    let nonce = "0123456789abcdef";
    let expected_code = compute_verification_code(&secret, nonce).unwrap();
    let (status, claim_val) = response_json(
        app.clone()
            .oneshot(make_request(
                Method::POST,
                "/v1/pair/claim",
                local,
                &[
                    ("content-type", "application/json"),
                    ("x-forwarded-for", "100.64.0.99"),
                ],
                Some(
                    json!({
                        "secret": secret,
                        "device": "Galaxy S24+",
                        "platform": "android",
                        "nonce": nonce,
                    })
                    .to_string(),
                ),
            ))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    assert_eq!(claim_val["code"].as_str().unwrap(), expected_code);
    let req_id = claim_val["requestId"].as_str().unwrap().to_string();

    // 7. Pending
    let (status, pend_val) = response_json(
        app.clone()
            .oneshot(make_request(Method::GET, "/v1/admin/pair/pending", local, &[], None))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(pend_val["pending"].as_array().unwrap().len(), 1);

    // 8. Approve
    let (status, app_val) = response_json(
        app.clone()
            .oneshot(make_request(
                Method::POST,
                &format!("/v1/admin/pair/approve/{req_id}"),
                local,
                &[("content-type", "application/json")],
                Some(json!({ "role": "owner" }).to_string()),
            ))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let device_id = app_val["device"]["id"].as_str().unwrap().to_string();

    // 9. Poll -> approved + token
    let (status, poll_val) = response_json(
        app.clone()
            .oneshot(make_request(
                Method::GET,
                &format!("/v1/pair/claim/{req_id}"),
                remote,
                &[("x-pair-secret", &secret)],
                None,
            ))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(poll_val["status"].as_str().unwrap(), "approved");
    let token = poll_val["token"].as_str().unwrap().to_string();
    assert!(is_valid_device_token_hex(&token));

    // 10. Ack wipes token
    let (status, _) = response_json(
        app.clone()
            .oneshot(make_request(
                Method::POST,
                &format!("/v1/pair/claim/{req_id}/ack"),
                remote,
                &[("x-pair-secret", &secret)],
                None,
            ))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (status, after_ack) = response_json(
        app.clone()
            .oneshot(make_request(
                Method::GET,
                &format!("/v1/pair/claim/{req_id}?secret={secret}"),
                remote,
                &[],
                None,
            ))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(after_ack.get("token").is_none());

    // 11. Authenticated GET /v1/pair
    let auth_header = format!("Bearer {token}");
    let (status, pair_val) = response_json(
        app.clone()
            .oneshot(make_request(
                Method::GET,
                "/v1/pair",
                remote,
                &[("authorization", &auth_header)],
                None,
            ))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(pair_val["deviceId"].as_str().unwrap(), device_id);
    assert_eq!(pair_val["app"].as_str().unwrap(), "revela-photos");

    // 12. Owner Bearer can access /v1/admin/devices remotely
    let (status, devs_val) = response_json(
        app.clone()
            .oneshot(make_request(
                Method::GET,
                "/v1/admin/devices",
                remote,
                &[("authorization", &auth_header)],
                None,
            ))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(devs_val["devices"].as_array().unwrap().len(), 1);

    // 13. Revoke -> 200, second revoke -> 404, auth -> 401
    let (status, _) = response_json(
        app.clone()
            .oneshot(make_request(
                Method::DELETE,
                &format!("/v1/admin/devices/{device_id}"),
                local,
                &[],
                None,
            ))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (status, _) = response_json(
        app.clone()
            .oneshot(make_request(
                Method::DELETE,
                &format!("/v1/admin/devices/{device_id}"),
                local,
                &[],
                None,
            ))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    let (status, _) = response_json(
        app.clone()
            .oneshot(make_request(
                Method::GET,
                "/v1/pair",
                remote,
                &[("authorization", &auth_header)],
                None,
            ))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn axum_edge_cases_health_ratelimit_payload_and_deny() {
    let manifest = build_service_manifest(BuildManifestInput {
        app: "revela-photos".into(),
        display_name: "Revela Photos".into(),
        version: "0.1.0".into(),
        capabilities: vec!["demo".into()],
        ..Default::default()
    })
    .unwrap();
    let pairing = Arc::new(PairingServer::new(PairingServerOptions::default()).unwrap());
    let healthy = Arc::new(AtomicBool::new(false));
    let h_clone = Arc::clone(&healthy);

    let mut opts = SuiteServerOptions::new(manifest, pairing);
    opts.health_check = Some(Arc::new(move || h_clone.load(Ordering::SeqCst)));
    opts.claim_rate_limiter = Some(Arc::new(SlidingWindowRateLimiter::new(1, 60_000, None)));
    opts.poll_rate_limiter = Some(Arc::new(SlidingWindowRateLimiter::new(1, 60_000, None)));
    opts.is_extra_admin = Some(Arc::new(|headers, _| {
        headers.get("x-test-admin").and_then(|v| v.to_str().ok()) == Some("1")
    }));
    let app = suite_router(opts).unwrap();

    let remote = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(10, 0, 0, 5)), 1234);

    // Unhealthy -> 503
    let (status, _) = response_json(
        app.clone()
            .oneshot(make_request(Method::GET, "/healthz", remote, &[], None))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);

    // Extra admin header -> 201
    let (status, sec_val) = response_json(
        app.clone()
            .oneshot(make_request(
                Method::POST,
                "/v1/admin/pair/secret",
                remote,
                &[("x-test-admin", "1")],
                None,
            ))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let secret = sec_val["secret"].as_str().unwrap().to_string();

    // Bad JSON -> 400, 2nd claim from same IP -> 429
    let (status, _) = response_json(
        app.clone()
            .oneshot(make_request(
                Method::POST,
                "/v1/pair/claim",
                remote,
                &[],
                Some("{bad".into()),
            ))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (status, _) = response_json(
        app.clone()
            .oneshot(make_request(Method::POST, "/v1/pair/claim", remote, &[], None))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS);

    // Oversized body -> 413
    let remote2 = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(10, 0, 0, 6)), 1234);
    let (status, _) = response_json(
        app.clone()
            .oneshot(make_request(
                Method::POST,
                "/v1/pair/claim",
                remote2,
                &[],
                Some("a".repeat(20 * 1024)),
            ))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);

    // Deny route
    let remote3 = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(10, 0, 0, 7)), 1234);
    let (status, claim_val) = response_json(
        app.clone()
            .oneshot(make_request(
                Method::POST,
                "/v1/pair/claim",
                remote3,
                &[],
                Some(json!({ "secret": secret, "nonce": "0123456789abcdef" }).to_string()),
            ))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let req_id = claim_val["requestId"].as_str().unwrap();

    let (status, _) = response_json(
        app.clone()
            .oneshot(make_request(
                Method::POST,
                &format!("/v1/admin/pair/deny/{req_id}"),
                remote,
                &[("x-test-admin", "1")],
                None,
            ))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
}
