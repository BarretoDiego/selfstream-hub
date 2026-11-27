//! SelfStream Hub desktop shell (`selfstream-desktop`).
//!
//! One Tauri 2 frame shared by every Suite desktop app. An app crate supplies an
//! [`AppSpec`] and its `tauri::generate_context!()`; the shell provides:
//! - the loopback [`gateway`] (bundled UI + authenticated API proxy, see docs/desktop-shell.md),
//! - Pairing v2 with the device token in the OS vault ([`vault`]),
//! - `<slug>://` deep links (plus the legacy scheme), single instance,
//! - native notifications for the web UI (`POST /__shell/api/notify`),
//! - tray + autostart for background apps,
//! - signed updates from the Lobby feed ([`updater`]).

pub mod core;
pub mod gateway;
pub mod updater;
pub mod vault;

use std::sync::Arc;

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, RunEvent, Runtime, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_notification::NotificationExt;

use crate::core::{AppIdentity, ShellCore, ShellEvent};
use crate::gateway::{Gateway, UiAssets};
use crate::vault::OsVault;

/// Errors surfaced by the shell. Messages are shown to the user (pt-BR) when they come from
/// pairing; others are logged.
#[derive(Debug, thiserror::Error)]
pub enum ShellError {
    #[error("{0}")]
    Pairing(String),
    #[error("{0}")]
    Client(#[from] selfstream_kit::pairing::ClientError),
    #[error("cofre do sistema: {0}")]
    Vault(#[from] keyring::Error),
    #[error("arquivo: {0}")]
    Io(#[from] std::io::Error),
    #[error("json: {0}")]
    Json(#[from] serde_json::Error),
}

/// Per-app declaration. Everything else comes from the app's `tauri.conf.json`.
#[derive(Debug, Clone, Copy)]
pub struct AppSpec {
    /// Canonical slug, also the deep-link scheme (`nota-bene`).
    pub slug: &'static str,
    /// Legacy scheme still printed in QR codes (`caderno`).
    pub legacy_scheme: Option<&'static str>,
    pub display_name: &'static str,
    /// Fixed loopback port (`40000 + Tailnet port`) so the web origin, and with it
    /// `localStorage`/IndexedDB, is stable across launches.
    pub gateway_port: u16,
    /// Path prefixes proxied to the server; everything else is the bundled UI.
    pub api_prefixes: &'static [&'static str],
    /// Keep running in the tray when the window closes (and offer autostart).
    pub background: bool,
}

const WINDOW: &str = "main";

/// Runs the app. Call from the app crate's `main` with `tauri::generate_context!()`.
pub fn run(spec: AppSpec, context: tauri::Context<tauri::Wry>) {
    linux_webkit_workarounds();
    selfstream_kit::pairing::ensure_crypto_provider();
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            show_window(app);
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_updater::Builder::new()
                .pubkey(updater::PUBKEY)
                .build(),
        )
        .plugin(tauri_plugin_window_state::Builder::default().build());
    if spec.background {
        builder = builder.plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ));
    }
    let app = builder
        .setup(move |app| {
            setup(app.handle(), spec)?;
            Ok(())
        })
        .on_window_event(move |window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if spec.background {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(context);
    let app = match app {
        Ok(app) => app,
        Err(e) => {
            log::error!("falha ao iniciar {}: {e}", spec.display_name);
            std::process::exit(1);
        }
    };
    app.run(|handle, event| {
        // Dock icon click on macOS after the window was hidden.
        #[cfg(target_os = "macos")]
        if let RunEvent::Reopen { .. } = event {
            show_window(handle);
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (handle, event);
    });
}

fn setup(app: &AppHandle, spec: AppSpec) -> Result<(), Box<dyn std::error::Error>> {
    let identity = AppIdentity {
        slug: spec.slug,
        legacy_scheme: spec.legacy_scheme,
        display_name: spec.display_name,
    };
    let config_path = app.path().app_data_dir()?.join("pairing.json");
    let core = Arc::new(ShellCore::new(
        identity,
        device_name(),
        Box::new(OsVault::new(app.config().identifier.clone())),
        config_path,
    ));
    if let Err(e) = core.load() {
        log::error!("pareamento salvo ilegível: {e}");
    }
    app.manage(core.clone());

    // Bind synchronously: a taken port must fail loudly, never silently change the origin.
    let listener = std::net::TcpListener::bind(("127.0.0.1", spec.gateway_port)).map_err(|e| {
        format!(
            "a porta local {} do {} está em uso: {e}",
            spec.gateway_port, spec.display_name
        )
    })?;
    listener.set_nonblocking(true)?;
    let notify_handle = app.clone();
    let gateway = Arc::new(Gateway {
        port: spec.gateway_port,
        launch_secret: selfstream_kit::pairing::generate_device_token(),
        api_prefixes: spec.api_prefixes.iter().map(|p| p.to_string()).collect(),
        app_version: app.package_info().version.to_string(),
        assets: Arc::new(TauriAssets(app.clone())),
        core: core.clone(),
        notifier: Arc::new(move |title: &str, body: &str| {
            let _ = notify_handle
                .notification()
                .builder()
                .title(title)
                .body(body)
                .show();
        }),
    });
    let boot_url = gateway.boot_url();
    let router = gateway.clone().router();
    tauri::async_runtime::spawn(async move {
        match tokio::net::TcpListener::from_std(listener) {
            Ok(l) => {
                if let Err(e) = axum::serve(l, router).await {
                    log::error!("gateway parou: {e}");
                }
            }
            Err(e) => log::error!("gateway: {e}"),
        }
    });

    let started_minimized = std::env::args().any(|a| a == "--minimized");
    WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::External(boot_url.parse()?))
        .title(spec.display_name)
        .inner_size(1200.0, 800.0)
        .min_inner_size(480.0, 360.0)
        .visible(!started_minimized)
        .build()?;

    app.manage(Navigator(gateway.clone()));
    let nav = app.clone();
    core.on_event(move |event| {
        let path = match event {
            ShellEvent::Paired => "/",
            ShellEvent::Unpaired => "/__shell/pair",
        };
        navigate(&nav, path);
    });

    let verify = core.clone();
    tauri::async_runtime::spawn(async move { verify.connect().await });

    setup_deep_links(app, &core)?;
    if spec.background {
        setup_tray(app, &core, spec)?;
    }
    updater::spawn_background_checks(app.clone(), core, spec.slug);
    Ok(())
}

fn setup_deep_links(
    app: &AppHandle,
    core: &Arc<ShellCore>,
) -> Result<(), Box<dyn std::error::Error>> {
    // AppImages have no installed .desktop file; register the schemes for this executable.
    #[cfg(target_os = "linux")]
    if std::env::var_os("APPIMAGE").is_some() {
        app.deep_link().register_all()?;
    }
    let handle_urls = {
        let app = app.clone();
        let core = core.clone();
        move |urls: Vec<url::Url>| {
            for url in urls {
                open_deep_link(&app, &core, url);
            }
        }
    };
    if let Some(urls) = app.deep_link().get_current()? {
        handle_urls(urls);
    }
    app.deep_link()
        .on_open_url(move |event| handle_urls(event.urls()));
    Ok(())
}

/// `<scheme>://pair?...` starts pairing; any other `<scheme>://a/b?c` opens the SPA route
/// `/a/b?c` so each app can map its own links.
fn open_deep_link(app: &AppHandle, core: &Arc<ShellCore>, url: url::Url) {
    show_window(app);
    if url.host_str() == Some("pair") {
        let core = core.clone();
        let raw = url.to_string();
        navigate(app, "/__shell/pair");
        tauri::async_runtime::spawn(async move {
            if let Err(e) = core.pair_from_uri(&raw).await {
                log::warn!("pareamento por link falhou: {e}");
            }
        });
        return;
    }
    let mut path = format!("/{}{}", url.host_str().unwrap_or_default(), url.path());
    if let Some(q) = url.query() {
        path.push('?');
        path.push_str(q);
    }
    navigate(app, &path);
}

fn setup_tray(
    app: &AppHandle,
    core: &Arc<ShellCore>,
    spec: AppSpec,
) -> Result<(), Box<dyn std::error::Error>> {
    let open = MenuItem::with_id(
        app,
        "open",
        format!("Abrir {}", spec.display_name),
        true,
        None::<&str>,
    )?;
    let update = MenuItem::with_id(app, "update", "Verificar atualizações", true, None::<&str>)?;
    let autostart_on = app.autolaunch().is_enabled().unwrap_or(false);
    let autostart = CheckMenuItem::with_id(
        app,
        "autostart",
        "Abrir ao iniciar a sessão",
        true,
        autostart_on,
        None::<&str>,
    )?;
    let unpair = MenuItem::with_id(
        app,
        "unpair",
        "Desconectar este aparelho",
        true,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &update, &autostart, &sep, &unpair, &quit])?;
    let core = core.clone();
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip(spec.display_name)
        .menu(&menu)
        .on_menu_event(move |app, event| match event.id().as_ref() {
            "open" => show_window(app),
            "update" => updater::check_now(app.clone(), core.clone(), spec.slug),
            "autostart" => {
                let launcher = app.autolaunch();
                let result = if launcher.is_enabled().unwrap_or(false) {
                    launcher.disable()
                } else {
                    launcher.enable()
                };
                if let Err(e) = result {
                    log::warn!("autostart: {e}");
                }
            }
            "unpair" => {
                if let Err(e) = core.unpair() {
                    log::warn!("desparear: {e}");
                }
                show_window(app);
            }
            "quit" => app.exit(0),
            _ => {}
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

fn show_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(WINDOW) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Gateway handle used to build boot URLs for shell-initiated navigations.
struct Navigator(Arc<Gateway>);

/// Opens `path` in the main window through `/__shell/boot`, so the session cookie is always
/// in place (deep links can arrive before the first page load finished).
fn navigate(app: &AppHandle, path: &str) {
    let Some(nav) = app.try_state::<Navigator>() else {
        return;
    };
    if let (Some(window), Ok(url)) = (
        app.get_webview_window(WINDOW),
        nav.0.boot_url_to(path).parse(),
    ) {
        let _ = window.navigate(url);
    }
}

fn device_name() -> String {
    let host = gethostname::gethostname().to_string_lossy().into_owned();
    let host = host.strip_suffix(".local").unwrap_or(&host);
    if host.is_empty() {
        format!("Desktop ({})", std::env::consts::OS)
    } else {
        host.to_string()
    }
}

/// Serves the app's embedded `frontendDist` through Tauri's asset resolver.
struct TauriAssets(AppHandle);

impl UiAssets for TauriAssets {
    fn get(&self, path: &str) -> Option<(Vec<u8>, String)> {
        let asset = self.0.asset_resolver().get(path.to_string())?;
        Some((asset.bytes, asset.mime_type))
    }
}

/// WebKitGTK with the proprietary NVIDIA driver renders blank pages through DMA-BUF.
fn linux_webkit_workarounds() {
    #[cfg(target_os = "linux")]
    if std::path::Path::new("/proc/driver/nvidia/version").exists()
        && std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none()
    {
        // Called first thing in `run`, before any other thread reads the environment.
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
}
