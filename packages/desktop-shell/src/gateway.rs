//! Loopback gateway: serves the bundled UI and proxies the app API to the paired server.
//!
//! The webview loads `http://127.0.0.1:<port>/`. Same origin for UI and API means the
//! existing web apps work unchanged (relative `/v1/...` calls, no CORS), the device token is
//! injected here and never reaches JavaScript, LAN routes get certificate pinning in Rust,
//! and `<video>`/SSE/`Range` work over plain HTTP (WebKitGTK cannot stream custom schemes).
//!
//! Defenses: bind to 127.0.0.1 only, exact `Host` check (DNS rebinding), and a per-launch
//! secret cookie set by `/__shell/boot` and required on every other request, so other local
//! processes and browser tabs cannot ride the token.

use std::sync::Arc;

use axum::body::{to_bytes, Body};
use axum::extract::{Request, State};
use axum::http::{header, HeaderMap, HeaderName, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Router;
use serde::Deserialize;
use serde_json::json;

use crate::core::ShellCore;

const COOKIE: &str = "ss_shell";
const PAIR_PAGE: &str = include_str!("../assets/pair.html");
const MAX_SHELL_BODY: usize = 64 * 1024;

/// Static files of the app's web UI (Tauri's embedded `frontendDist`).
pub trait UiAssets: Send + Sync {
    /// `path` has no leading slash (`index.html`, `assets/app.js`).
    fn get(&self, path: &str) -> Option<(Vec<u8>, String)>;
}

/// Shows a native notification on behalf of the web UI.
pub type Notifier = Arc<dyn Fn(&str, &str) + Send + Sync>;

pub struct Gateway {
    pub port: u16,
    pub launch_secret: String,
    pub api_prefixes: Vec<String>,
    pub app_version: String,
    pub assets: Arc<dyn UiAssets>,
    pub core: Arc<ShellCore>,
    pub notifier: Notifier,
}

impl Gateway {
    /// URL the window opens first; it trades the launch secret for the session cookie.
    pub fn boot_url(&self) -> String {
        self.boot_url_to("/")
    }

    /// Boot URL that lands on `path` afterwards. Every navigation started by the shell goes
    /// through it, so it works even before the first page load has set the cookie (an app
    /// launched by a deep link navigates right away).
    pub fn boot_url_to(&self, path: &str) -> String {
        let next: String = url::form_urlencoded::byte_serialize(path.as_bytes()).collect();
        format!(
            "http://127.0.0.1:{}/__shell/boot?k={}&next={next}",
            self.port, self.launch_secret
        )
    }

    pub fn router(self: Arc<Self>) -> Router {
        Router::new().fallback(handle).with_state(self)
    }
}

async fn handle(State(gw): State<Arc<Gateway>>, req: Request) -> Response {
    let expected_host = format!("127.0.0.1:{}", gw.port);
    if req
        .headers()
        .get(header::HOST)
        .and_then(|h| h.to_str().ok())
        != Some(&expected_host)
    {
        return plain(StatusCode::MISDIRECTED_REQUEST, "wrong host");
    }
    let path = req.uri().path().to_string();
    if path == "/__shell/boot" {
        return boot(&gw, &req);
    }
    if !has_session_cookie(req.headers(), &gw.launch_secret) {
        return plain(StatusCode::FORBIDDEN, "missing shell session");
    }
    if let Some(rest) = path.strip_prefix("/__shell/") {
        return shell_route(&gw, rest, req).await;
    }
    let is_api = gw.api_prefixes.iter().any(|p| path.starts_with(p.as_str()));
    if !gw.core.is_paired() {
        if is_api {
            return json_response(
                StatusCode::SERVICE_UNAVAILABLE,
                json!({"error": "not_paired"}),
            );
        }
        return redirect("/__shell/pair");
    }
    if is_api {
        return proxy(&gw, req).await;
    }
    static_asset(&gw, req.headers(), &path)
}

fn boot(gw: &Gateway, req: &Request) -> Response {
    let mut key_ok = false;
    let mut next = "/".to_string();
    for (k, v) in url::form_urlencoded::parse(req.uri().query().unwrap_or("").as_bytes()) {
        match k.as_ref() {
            "k" => key_ok = v == gw.launch_secret.as_str(),
            // Only local absolute paths: no scheme, no `//host`, no backslash tricks.
            "next" if v.starts_with('/') && !v.starts_with("//") && !v.contains('\\') => {
                next = v.into_owned();
            }
            _ => {}
        }
    }
    if !key_ok {
        return plain(StatusCode::FORBIDDEN, "invalid boot key");
    }
    let mut resp = redirect(&next);
    let cookie = format!(
        "{COOKIE}={}; Path=/; HttpOnly; SameSite=Strict",
        gw.launch_secret
    );
    if let Ok(v) = HeaderValue::from_str(&cookie) {
        resp.headers_mut().insert(header::SET_COOKIE, v);
    }
    resp
}

fn has_session_cookie(headers: &HeaderMap, secret: &str) -> bool {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
        .any(|(k, v)| k == COOKIE && v == secret)
}

#[derive(Deserialize)]
struct PairBody {
    uri: String,
}

#[derive(Deserialize)]
struct ManualBody {
    url: String,
    token: String,
    fp: Option<String>,
}

#[derive(Deserialize)]
struct NotifyBody {
    title: String,
    #[serde(default)]
    body: String,
}

async fn shell_route(gw: &Arc<Gateway>, rest: &str, req: Request) -> Response {
    let identity = gw.core.identity();
    match (req.method().clone(), rest) {
        (Method::GET, "session") => {
            let server = gw.core.server();
            json_response(
                StatusCode::OK,
                json!({
                    "shell": true,
                    "app": identity.slug,
                    "paired": gw.core.is_paired(),
                    "server": server.as_ref().map(|s| s.name.clone()),
                    "deviceId": server.and_then(|s| s.device_id),
                }),
            )
        }
        (Method::GET, "pair") => {
            let mut resp = Response::new(Body::from(PAIR_PAGE));
            set_header(&mut resp, header::CONTENT_TYPE, "text/html; charset=utf-8");
            set_header(&mut resp, header::CACHE_CONTROL, "no-store");
            resp
        }
        (Method::GET, "api/state") => json_response(
            StatusCode::OK,
            json!({
                "app": identity.slug,
                "displayName": identity.display_name,
                "version": gw.app_version,
                "view": gw.core.view(),
            }),
        ),
        (Method::POST, "api/pair") => match read_json::<PairBody>(req).await {
            Ok(body) => result_response(gw.core.pair_from_uri(&body.uri).await),
            Err(resp) => *resp,
        },
        (Method::POST, "api/manual") => match read_json::<ManualBody>(req).await {
            Ok(b) => result_response(
                gw.core
                    .pair_manual(&b.url, &b.token, b.fp.as_deref().filter(|f| !f.is_empty()))
                    .await,
            ),
            Err(resp) => *resp,
        },
        (Method::POST, "api/unpair") => result_response(gw.core.unpair()),
        (Method::POST, "api/notify") => match read_json::<NotifyBody>(req).await {
            Ok(b) => {
                (gw.notifier)(&b.title, &b.body);
                StatusCode::NO_CONTENT.into_response()
            }
            Err(resp) => *resp,
        },
        _ => plain(StatusCode::NOT_FOUND, "not found"),
    }
}

/// JSON-only bodies: a cross-site form cannot send `application/json` without CORS.
async fn read_json<T: for<'de> Deserialize<'de>>(req: Request) -> Result<T, Box<Response>> {
    let is_json = req
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.starts_with("application/json"));
    if !is_json {
        return Err(Box::new(plain(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "expected application/json",
        )));
    }
    let bytes = to_bytes(req.into_body(), MAX_SHELL_BODY)
        .await
        .map_err(|_| Box::new(plain(StatusCode::PAYLOAD_TOO_LARGE, "body too large")))?;
    serde_json::from_slice(&bytes).map_err(|e| {
        Box::new(json_response(
            StatusCode::BAD_REQUEST,
            json!({"error": e.to_string()}),
        ))
    })
}

fn result_response(result: Result<(), crate::ShellError>) -> Response {
    match result {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(e) => json_response(StatusCode::BAD_REQUEST, json!({"error": e.to_string()})),
    }
}

const HOP_BY_HOP: [&str; 8] = [
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
];

/// Request headers the gateway owns: the webview's own auth and origin never go upstream.
const DROP_REQUEST: [&str; 5] = ["host", "cookie", "authorization", "origin", "referer"];

fn forward_request_header(name: &HeaderName) -> bool {
    let n = name.as_str();
    !HOP_BY_HOP.contains(&n) && !DROP_REQUEST.contains(&n)
}

fn forward_response_header(name: &HeaderName) -> bool {
    let n = name.as_str();
    !HOP_BY_HOP.contains(&n) && n != "set-cookie" && !n.starts_with("access-control-")
}

async fn proxy(gw: &Gateway, req: Request) -> Response {
    if req.headers().contains_key(header::UPGRADE) {
        return plain(
            StatusCode::NOT_IMPLEMENTED,
            "websocket proxy not supported yet",
        );
    }
    let Some(upstream) = gw.core.upstream() else {
        return json_response(
            StatusCode::SERVICE_UNAVAILABLE,
            json!({"error": "not_paired"}),
        );
    };
    let url = match upstream_url(&upstream.base, req.uri(), &upstream.token) {
        Ok(u) => u,
        Err(e) => return plain(StatusCode::BAD_REQUEST, &e),
    };
    let method = req.method().clone();
    let mut headers = HeaderMap::new();
    for (name, value) in req.headers() {
        if forward_request_header(name) {
            headers.append(name.clone(), value.clone());
        }
    }
    let body = reqwest::Body::wrap_stream(req.into_body().into_data_stream());
    let sent = upstream
        .client
        .request(method.clone(), url)
        .headers(headers)
        .bearer_auth(&upstream.token)
        .body(body)
        .send()
        .await;
    let resp = match sent {
        Ok(r) => r,
        Err(e) => {
            if e.is_connect() || e.is_timeout() {
                // The route may have changed (Wi-Fi ↔ Tailnet): re-pick for the next request.
                let core = gw.core.clone();
                tokio::spawn(async move { core.connect().await });
            }
            log::warn!("proxy {method} failed: {e}");
            return json_response(
                StatusCode::BAD_GATEWAY,
                json!({"error": "upstream_unreachable"}),
            );
        }
    };
    let mut out = Response::builder().status(resp.status().as_u16());
    if let Some(h) = out.headers_mut() {
        for (name, value) in resp.headers() {
            if forward_response_header(name) {
                h.append(name.clone(), value.clone());
            }
        }
    }
    out.body(Body::from_stream(resp.bytes_stream()))
        .unwrap_or_else(|_| plain(StatusCode::BAD_GATEWAY, "bad upstream response"))
}

/// Joins the upstream origin with the request path and replaces a `token` query parameter
/// (media and WebSocket URLs that cannot carry headers) with the real device token.
fn upstream_url(base: &str, uri: &axum::http::Uri, token: &str) -> Result<url::Url, String> {
    let mut url = url::Url::parse(base).map_err(|e| e.to_string())?;
    url.set_path(uri.path());
    let pairs: Vec<(String, String)> =
        url::form_urlencoded::parse(uri.query().unwrap_or("").as_bytes())
            .map(|(k, v)| {
                let v = if k == "token" {
                    token.to_string()
                } else {
                    v.into_owned()
                };
                (k.into_owned(), v)
            })
            .collect();
    if pairs.is_empty() {
        url.set_query(None);
    } else {
        url.query_pairs_mut().clear().extend_pairs(pairs);
    }
    Ok(url)
}

fn static_asset(gw: &Gateway, headers: &HeaderMap, path: &str) -> Response {
    // The shell owns caching and updates; a page service worker would serve stale bundles
    // after an OTA update. Browsers mark the worker script fetch with this header.
    if headers.contains_key("service-worker") {
        return plain(
            StatusCode::NOT_FOUND,
            "service workers are disabled in the desktop app",
        );
    }
    let rel = path.trim_start_matches('/');
    let rel = if rel.is_empty() { "index.html" } else { rel };
    let last = rel.rsplit('/').next().unwrap_or(rel);
    let found = gw.assets.get(rel).or_else(|| {
        // SPA routes (`/notes/42`) fall back to index.html; missing files stay 404.
        (!last.contains('.'))
            .then(|| gw.assets.get("index.html"))
            .flatten()
    });
    let Some((bytes, mime)) = found else {
        return plain(StatusCode::NOT_FOUND, "not found");
    };
    let is_html = mime.starts_with("text/html");
    let mut resp = Response::new(Body::from(bytes));
    set_header(&mut resp, header::CONTENT_TYPE, &mime);
    if is_html {
        set_header(&mut resp, header::CACHE_CONTROL, "no-cache");
    }
    resp
}

fn set_header(resp: &mut Response, name: HeaderName, value: &str) {
    if let Ok(v) = HeaderValue::from_str(value) {
        resp.headers_mut().insert(name, v);
    }
}

fn redirect(location: &str) -> Response {
    let mut resp = StatusCode::FOUND.into_response();
    set_header(&mut resp, header::LOCATION, location);
    resp
}

fn plain(status: StatusCode, msg: &str) -> Response {
    (status, msg.to_string()).into_response()
}

fn json_response(status: StatusCode, value: serde_json::Value) -> Response {
    let mut resp = (status, value.to_string()).into_response();
    set_header(&mut resp, header::CONTENT_TYPE, "application/json");
    set_header(&mut resp, header::CACHE_CONTROL, "no-store");
    resp
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upstream_url_replaces_token_query_param() {
        let uri: axum::http::Uri = "/v1/media/7/direct?token=fake&q=a%20b".parse().unwrap();
        let url = upstream_url("https://host.ts.net:8490", &uri, "real").unwrap();
        assert_eq!(
            url.as_str(),
            "https://host.ts.net:8490/v1/media/7/direct?token=real&q=a+b"
        );
    }

    #[test]
    fn upstream_url_without_query_has_none() {
        let uri: axum::http::Uri = "/v1/notes".parse().unwrap();
        let url = upstream_url("https://host.ts.net:8530", &uri, "t").unwrap();
        assert_eq!(url.as_str(), "https://host.ts.net:8530/v1/notes");
    }

    #[test]
    fn session_cookie_must_match_secret() {
        let mut h = HeaderMap::new();
        h.insert(
            header::COOKIE,
            HeaderValue::from_static("a=1; ss_shell=abc"),
        );
        assert!(has_session_cookie(&h, "abc"));
        assert!(!has_session_cookie(&h, "abd"));
    }
}
