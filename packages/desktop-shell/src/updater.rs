//! Signed updates (Tauri updater) from the Lobby feed.
//!
//! Endpoints are never compiled in (no personal hostnames in public builds): they are derived
//! at runtime from the paired server's mesh routes, pointing at the Lobby on the same host
//! (`https://<host>:8510/v1/desktop/updates/<slug>/{{target}}/{{arch}}/{{current_version}}`).
//! `SELFSTREAM_UPDATE_FEED=<origin>` overrides it. The minisign signature, not the transport,
//! is what authenticates an update.

use std::sync::Arc;
use std::time::Duration;

use selfstream_kit::pairing::{classify_route_url, RouteClassifyOptions};
use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_updater::UpdaterExt;

use crate::core::ShellCore;

/// Suite-wide updater public key (minisign). The private key lives off-repo; the same file
/// feeds the bundler through `scripts/desktop-build.sh`.
pub const PUBKEY: &str = include_str!("../updater.key.pub");

/// Lobby's Tailnet HTTPS port (docs/ports-and-routes.md).
const LOBBY_PORT: u16 = 8510;
const FIRST_CHECK: Duration = Duration::from_secs(30);
const CHECK_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);

/// Feed URLs for `slug`, in preference order.
pub fn feed_endpoints(core: &ShellCore, slug: &str) -> Vec<url::Url> {
    let path =
        format!("/v1/desktop/updates/{slug}/{{{{target}}}}/{{{{arch}}}}/{{{{current_version}}}}");
    let origins: Vec<String> = match std::env::var("SELFSTREAM_UPDATE_FEED") {
        Ok(feed) if !feed.is_empty() => vec![feed.trim_end_matches('/').to_string()],
        _ => core
            .server()
            .map(|s| s.routes)
            .unwrap_or_default()
            .iter()
            .filter_map(|r| classify_route_url(r, &RouteClassifyOptions::default()).ok())
            // The updater has no fingerprint pinning, so LAN/IP routes are not feed sources.
            .filter(|r| !r.requires_fingerprint)
            .map(|r| format!("https://{}:{LOBBY_PORT}", r.hostname))
            .collect(),
    };
    let mut out: Vec<url::Url> = Vec::new();
    for origin in origins {
        if let Ok(u) = format!("{origin}{path}").parse::<url::Url>() {
            if !out.contains(&u) {
                out.push(u);
            }
        }
    }
    out
}

async fn check_and_install(
    app: &AppHandle,
    core: &ShellCore,
    slug: &str,
) -> Result<Option<String>, tauri_plugin_updater::Error> {
    let endpoints = feed_endpoints(core, slug);
    if endpoints.is_empty() {
        return Ok(None);
    }
    let updater = app.updater_builder().endpoints(endpoints)?.build()?;
    let Some(update) = updater.check().await? else {
        return Ok(None);
    };
    update.download_and_install(|_, _| {}, || {}).await?;
    Ok(Some(update.version))
}

fn notify(app: &AppHandle, title: &str, body: &str) {
    let _ = app.notification().builder().title(title).body(body).show();
}

/// Checks shortly after launch and then every 6 h; installs silently, applies on next launch.
pub fn spawn_background_checks(app: AppHandle, core: Arc<ShellCore>, slug: &'static str) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_CHECK).await;
        loop {
            match check_and_install(&app, &core, slug).await {
                Ok(Some(version)) => {
                    notify(
                        &app,
                        "Atualização instalada",
                        &format!("A versão {version} abre na próxima vez."),
                    );
                    return;
                }
                Ok(None) => {}
                Err(e) => log::info!("updater: {e}"),
            }
            tokio::time::sleep(CHECK_INTERVAL).await;
        }
    });
}

/// Tray "Check for updates": installs and restarts right away.
pub fn check_now(app: AppHandle, core: Arc<ShellCore>, slug: &'static str) {
    tauri::async_runtime::spawn(async move {
        match check_and_install(&app, &core, slug).await {
            Ok(Some(_)) => app.restart(),
            Ok(None) => notify(&app, "Tudo em dia", "Você já está na versão mais recente."),
            Err(e) => notify(&app, "Não foi possível atualizar", &e.to_string()),
        }
    });
}
