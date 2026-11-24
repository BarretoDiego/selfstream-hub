use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{ConnectInfo, Path, Query, State};
use axum::http::{header, Extensions, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::Router;
use serde_json::{json, Value};

use crate::discovery::{
    validate_service_manifest, ServiceManifest, SUITE_MANIFEST_PATH,
};
use crate::pairing::{
    build_pairing_uri, ApproveOptions, ClaimInput, DeviceRole, PairingError, PairingServer,
    QrPayload, SlidingWindowRateLimiter, DEFAULT_CLAIM_RATE_LIMIT, DEFAULT_POLL_RATE_LIMIT,
};

const MAX_REQUEST_BODY_BYTES: usize = 16 * 1024;

pub type UrlsProvider = Arc<dyn Fn() -> Vec<String> + Send + Sync>;
pub type FpProvider = Arc<dyn Fn() -> Option<String> + Send + Sync>;
pub type HealthCheckFn = Arc<dyn Fn() -> bool + Send + Sync>;
pub type ExtraAdminFn = Arc<dyn Fn(&HeaderMap, Option<SocketAddr>) -> bool + Send + Sync>;

#[derive(Clone)]
pub struct QrConfig {
    pub scheme: Option<String>,
    pub name: Option<String>,
    pub urls: UrlsProvider,
    pub fp: Option<FpProvider>,
}

pub struct SuiteServerOptions {
    pub manifest: ServiceManifest,
    pub pairing: Arc<PairingServer>,
    pub server_name: Option<String>,
    pub qr: Option<QrConfig>,
    pub serve_health: bool,
    pub health_check: Option<HealthCheckFn>,
    pub claim_rate_limiter: Option<Arc<SlidingWindowRateLimiter>>,
    pub poll_rate_limiter: Option<Arc<SlidingWindowRateLimiter>>,
    pub is_extra_admin: Option<ExtraAdminFn>,
}

impl SuiteServerOptions {
    pub fn new(manifest: ServiceManifest, pairing: Arc<PairingServer>) -> Self {
        Self {
            manifest,
            pairing,
            server_name: None,
            qr: None,
            serve_health: true,
            health_check: None,
            claim_rate_limiter: None,
            poll_rate_limiter: None,
            is_extra_admin: None,
        }
    }
}

struct AppState {
    manifest: ServiceManifest,
    manifest_bytes: Bytes,
    pairing: Arc<PairingServer>,
    server_name: String,
    qr: Option<QrConfig>,
    health_check: Option<HealthCheckFn>,
    claim_limiter: Arc<SlidingWindowRateLimiter>,
    poll_limiter: Arc<SlidingWindowRateLimiter>,
    is_extra_admin: Option<ExtraAdminFn>,
}

/// Builds a ready-to-mount [`axum::Router`] exposing:
/// - `GET /.well-known/suite-service.json`
/// - `GET <manifest.healthPath>` (unless `serve_health == false`)
/// - All Pairing v2 public and admin routes (`/v1/pair*`, `/v1/admin/pair*`, `/v1/admin/devices*`)
///
/// Validates the manifest fail-fast at startup.
pub fn suite_router(opts: SuiteServerOptions) -> Result<Router, String> {
    let val = serde_json::to_value(&opts.manifest).map_err(|e| e.to_string())?;
    let check = validate_service_manifest(&val);
    if !check.valid {
        return Err(format!(
            "Invalid suite service manifest: {}",
            check.errors.join("; ")
        ));
    }
    let manifest_bytes =
        Bytes::from(serde_json::to_vec(&opts.manifest).map_err(|e| e.to_string())?);
    let server_name = opts
        .server_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&opts.manifest.display_name)
        .to_string();

    let health_path = opts.manifest.health_path.clone();
    let serve_health = opts.serve_health;

    let state = Arc::new(AppState {
        manifest: opts.manifest,
        manifest_bytes,
        pairing: opts.pairing,
        server_name,
        qr: opts.qr,
        health_check: opts.health_check,
        claim_limiter: opts.claim_rate_limiter.unwrap_or_else(|| {
            Arc::new(SlidingWindowRateLimiter::new(
                DEFAULT_CLAIM_RATE_LIMIT,
                60_000,
                None,
            ))
        }),
        poll_limiter: opts.poll_rate_limiter.unwrap_or_else(|| {
            Arc::new(SlidingWindowRateLimiter::new(
                DEFAULT_POLL_RATE_LIMIT,
                60_000,
                None,
            ))
        }),
        is_extra_admin: opts.is_extra_admin,
    });

    let mut router = Router::new()
        .route(SUITE_MANIFEST_PATH, get(handle_manifest))
        .route("/v1/pair", get(handle_verify_pair))
        .route("/v1/pair/claim", post(handle_claim))
        .route("/v1/pair/claim/{id}", get(handle_poll))
        .route("/v1/pair/claim/{id}/ack", post(handle_ack))
        .route("/v1/admin/pair/secret", post(handle_admin_secret))
        .route("/v1/admin/pair/pending", get(handle_admin_pending))
        .route("/v1/admin/pair/approve/{id}", post(handle_admin_approve))
        .route("/v1/admin/pair/deny/{id}", post(handle_admin_deny))
        .route("/v1/admin/devices", get(handle_admin_devices))
        .route("/v1/admin/devices/{id}", delete(handle_admin_revoke));

    if serve_health {
        router = router.route(&health_path, get(handle_health));
    }

    Ok(router.with_state(state))
}

pub fn is_loopback_addr(addr: Option<SocketAddr>) -> bool {
    match addr {
        Some(sa) => match sa.ip() {
            std::net::IpAddr::V4(v4) => v4.is_loopback(),
            std::net::IpAddr::V6(v6) => {
                v6.is_loopback()
                    || v6.to_ipv4_mapped().map(|v4| v4.is_loopback()).unwrap_or(false)
            }
        },
        None => false,
    }
}

pub fn extract_client_ip(remote: Option<SocketAddr>, headers: &HeaderMap) -> String {
    let remote_str = remote
        .map(|s| s.ip().to_string())
        .unwrap_or_else(|| "127.0.0.1".to_string());
    if let Some(xff) = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if is_loopback_addr(remote) || remote.is_none() {
            if let Some(last) = xff.split(',').map(str::trim).filter(|s| !s.is_empty()).last() {
                return last.to_string();
            }
        }
    }
    remote_str
}

pub fn extract_bearer(headers: &HeaderMap) -> Option<String> {
    let auth = headers.get(header::AUTHORIZATION)?.to_str().ok()?.trim();
    if auth.len() < 7 || !auth[..6].eq_ignore_ascii_case("bearer") {
        return None;
    }
    let rest = &auth[6..];
    if !rest.starts_with(' ') && !rest.starts_with('\t') {
        return None;
    }
    let tok = rest.trim();
    if tok.is_empty() {
        None
    } else {
        Some(tok.to_string())
    }
}

fn is_admin_request(
    state: &AppState,
    remote: Option<SocketAddr>,
    headers: &HeaderMap,
) -> bool {
    let has_xff = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    if is_loopback_addr(remote) && !has_xff {
        return true;
    }
    if let Some(bearer) = extract_bearer(headers) {
        if let Some(dev) = state.pairing.authenticate_token(&bearer) {
            if dev.role == DeviceRole::Owner {
                return true;
            }
        }
    }
    if let Some(ref extra) = state.is_extra_admin {
        if extra(headers, remote) {
            return true;
        }
    }
    false
}

fn is_lower_hex_len(s: &str, len: usize) -> bool {
    s.len() == len && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

fn json_no_store(status: StatusCode, body: &impl serde::Serialize) -> Response {
    match serde_json::to_vec(body) {
        Ok(bytes) => {
            let mut resp = (status, bytes).into_response();
            resp.headers_mut().insert(
                header::CONTENT_TYPE,
                HeaderValue::from_static("application/json; charset=utf-8"),
            );
            resp.headers_mut().insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static("no-store"),
            );
            resp
        }
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            [(header::CONTENT_TYPE, "application/json; charset=utf-8")],
            r#"{"error":"internal_error","message":"failed to encode response"}"#,
        )
            .into_response(),
    }
}

fn error_response(status: StatusCode, code: &str, message: &str) -> Response {
    json_no_store(status, &json!({ "error": code, "message": message }))
}

fn pairing_error_response(err: PairingError) -> Response {
    let status = StatusCode::from_u16(err.status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
    error_response(status, err.code, &err.message)
}

fn parse_json_body<T: serde::de::DeserializeOwned + Default>(
    bytes: &Bytes,
) -> Result<T, PairingError> {
    if bytes.len() > MAX_REQUEST_BODY_BYTES {
        return Err(PairingError::new(
            "payload_too_large",
            "Payload exceeds allowed limit.",
            413,
        ));
    }
    let text = std::str::from_utf8(bytes)
        .map_err(|_| PairingError::new("invalid_json", "Invalid UTF-8 body.", 400))?
        .trim();
    if text.is_empty() {
        return Ok(T::default());
    }
    let val: Value = serde_json::from_str(text)
        .map_err(|_| PairingError::new("invalid_json", "Invalid JSON body.", 400))?;
    if !val.is_object() {
        return Ok(T::default());
    }
    serde_json::from_value(val)
        .map_err(|_| PairingError::new("invalid_json", "Invalid JSON body.", 400))
}

async fn handle_manifest(State(state): State<Arc<AppState>>) -> Response {
    let mut resp = (StatusCode::OK, state.manifest_bytes.clone()).into_response();
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-cache"),
    );
    resp
}

async fn handle_health(State(state): State<Arc<AppState>>) -> Response {
    let ok = state
        .health_check
        .as_ref()
        .map(|f| f())
        .unwrap_or(true);
    let status = if ok {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    };
    json_no_store(status, &json!({ "ok": ok }))
}

fn remote_addr(extensions: &Extensions) -> Option<SocketAddr> {
    extensions.get::<ConnectInfo<SocketAddr>>().map(|c| c.0)
}

async fn handle_claim(
    State(state): State<Arc<AppState>>,
    extensions: Extensions,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let ip = extract_client_ip(remote_addr(&extensions), &headers);
    if !state.claim_limiter.allow(&ip) {
        return error_response(
            StatusCode::TOO_MANY_REQUESTS,
            "rate_limited",
            "Too many pairing attempts; please wait.",
        );
    }
    let input: ClaimInput = match parse_json_body(&body) {
        Ok(v) => v,
        Err(e) => return pairing_error_response(e),
    };
    match state.pairing.claim(input) {
        Ok(res) => json_no_store(StatusCode::ACCEPTED, &res),
        Err(e) => pairing_error_response(e),
    }
}

async fn handle_poll(
    State(state): State<Arc<AppState>>,
    extensions: Extensions,
    Path(id): Path<String>,
    Query(query): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Response {
    if !is_lower_hex_len(&id, 32) {
        return error_response(StatusCode::NOT_FOUND, "not_found", "Pairing route not found.");
    }
    let ip = extract_client_ip(remote_addr(&extensions), &headers);
    if !state.poll_limiter.allow(&ip) {
        return error_response(
            StatusCode::TOO_MANY_REQUESTS,
            "rate_limited",
            "Too many poll requests; please wait.",
        );
    }
    let secret = headers
        .get("x-pair-secret")
        .and_then(|v| v.to_str().ok())
        .map(ToOwned::to_owned)
        .or_else(|| query.get("secret").cloned())
        .unwrap_or_default();
    match state.pairing.poll(&id, &secret) {
        Ok(res) => json_no_store(StatusCode::OK, &res),
        Err(e) => pairing_error_response(e),
    }
}

async fn handle_ack(
    State(state): State<Arc<AppState>>,
    extensions: Extensions,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    if !is_lower_hex_len(&id, 32) {
        return error_response(StatusCode::NOT_FOUND, "not_found", "Pairing route not found.");
    }
    let ip = extract_client_ip(remote_addr(&extensions), &headers);
    if !state.poll_limiter.allow(&ip) {
        return error_response(
            StatusCode::TOO_MANY_REQUESTS,
            "rate_limited",
            "Too many poll requests; please wait.",
        );
    }
    let secret = headers
        .get("x-pair-secret")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    match state.pairing.ack(&id, secret) {
        Ok(()) => json_no_store(StatusCode::OK, &json!({ "ok": true })),
        Err(e) => pairing_error_response(e),
    }
}

async fn handle_verify_pair(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Response {
    let device = extract_bearer(&headers).and_then(|b| state.pairing.authenticate_token(&b));
    let Some(dev) = device else {
        return error_response(
            StatusCode::UNAUTHORIZED,
            "unauthorized",
            "Invalid or revoked device token.",
        );
    };
    json_no_store(
        StatusCode::OK,
        &json!({
            "name": state.server_name,
            "app": state.manifest.app,
            "version": state.manifest.version,
            "deviceId": dev.id,
            "role": dev.role,
            "capabilities": state.manifest.capabilities,
        }),
    )
}

async fn handle_admin_secret(
    State(state): State<Arc<AppState>>,
    extensions: Extensions,
    headers: HeaderMap,
) -> Response {
    if !is_admin_request(&state, remote_addr(&extensions), &headers) {
        return error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "Admin access restricted to localhost or owner.",
        );
    }
    let mut created = state.pairing.create_secret();
    if let Some(ref qr) = state.qr {
        let urls = (qr.urls)();
        if !urls.is_empty() {
            let scheme = qr
                .scheme
                .as_deref()
                .unwrap_or(&state.manifest.pairing.scheme)
                .trim_end_matches("://pair")
                .to_string();
            let name = qr
                .name
                .clone()
                .unwrap_or_else(|| state.server_name.clone());
            let fp = qr.fp.as_ref().and_then(|f| f());
            match build_pairing_uri(&QrPayload {
                scheme,
                version: 2,
                name,
                pair: created.secret.clone(),
                urls,
                fp,
            }) {
                Ok(uri) => created.uri = Some(uri),
                Err(e) => {
                    return error_response(StatusCode::INTERNAL_SERVER_ERROR, "internal_error", &e);
                }
            }
        }
    }
    json_no_store(StatusCode::CREATED, &created)
}

async fn handle_admin_pending(
    State(state): State<Arc<AppState>>,
    extensions: Extensions,
    headers: HeaderMap,
) -> Response {
    if !is_admin_request(&state, remote_addr(&extensions), &headers) {
        return error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "Admin access restricted to localhost or owner.",
        );
    }
    json_no_store(StatusCode::OK, &json!({ "pending": state.pairing.pending() }))
}

async fn handle_admin_approve(
    State(state): State<Arc<AppState>>,
    extensions: Extensions,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    if !is_admin_request(&state, remote_addr(&extensions), &headers) {
        return error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "Admin access restricted to localhost or owner.",
        );
    }
    if !is_lower_hex_len(&id, 32) {
        return error_response(StatusCode::NOT_FOUND, "not_found", "Pairing route not found.");
    }
    let opts: ApproveOptions = match parse_json_body(&body) {
        Ok(v) => v,
        Err(e) => return pairing_error_response(e),
    };
    match state.pairing.approve(&id, opts) {
        Ok(device) => json_no_store(StatusCode::OK, &json!({ "device": device })),
        Err(e) => pairing_error_response(e),
    }
}

async fn handle_admin_deny(
    State(state): State<Arc<AppState>>,
    extensions: Extensions,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    if !is_admin_request(&state, remote_addr(&extensions), &headers) {
        return error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "Admin access restricted to localhost or owner.",
        );
    }
    if !is_lower_hex_len(&id, 32) {
        return error_response(StatusCode::NOT_FOUND, "not_found", "Pairing route not found.");
    }
    match state.pairing.deny(&id) {
        Ok(()) => json_no_store(StatusCode::OK, &json!({ "ok": true })),
        Err(e) => pairing_error_response(e),
    }
}

async fn handle_admin_devices(
    State(state): State<Arc<AppState>>,
    extensions: Extensions,
    headers: HeaderMap,
) -> Response {
    if !is_admin_request(&state, remote_addr(&extensions), &headers) {
        return error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "Admin access restricted to localhost or owner.",
        );
    }
    json_no_store(StatusCode::OK, &json!({ "devices": state.pairing.devices() }))
}

async fn handle_admin_revoke(
    State(state): State<Arc<AppState>>,
    extensions: Extensions,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    if !is_admin_request(&state, remote_addr(&extensions), &headers) {
        return error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "Admin access restricted to localhost or owner.",
        );
    }
    if !is_lower_hex_len(&id, 16) {
        return error_response(StatusCode::NOT_FOUND, "not_found", "Pairing route not found.");
    }
    match state.pairing.revoke(&id) {
        Ok(true) => json_no_store(StatusCode::OK, &json!({ "ok": true })),
        Ok(false) => json_no_store(StatusCode::NOT_FOUND, &json!({ "ok": false })),
        Err(e) => pairing_error_response(e),
    }
}
