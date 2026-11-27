//! Session core: paired server, device token, active route and pairing progress.
//!
//! Shared by the gateway (HTTP), deep links and the tray. Holds no Tauri types so it can be
//! tested against a real Pairing v2 server.

use std::path::PathBuf;
use std::sync::{Arc, RwLock, RwLockReadGuard, RwLockWriteGuard};
use std::time::Duration;

use selfstream_kit::pairing::{
    http_client_for_route, parse_pairing_uri, sort_routes_by_preference, ClaimStatus, ClientError,
    PairingClient, RouteClassifyOptions,
};
use serde::{Deserialize, Serialize};

use crate::vault::TokenVault;
use crate::ShellError;

const POLL_INTERVAL: Duration = Duration::from_millis(1500);
const VERIFY_TIMEOUT: Duration = Duration::from_secs(5);

/// Which app this shell is, as declared by the app crate.
#[derive(Debug, Clone, Copy)]
pub struct AppIdentity {
    /// Canonical slug and deep-link scheme (`nota-bene`).
    pub slug: &'static str,
    /// Legacy scheme still used by existing QR codes (`caderno`).
    pub legacy_scheme: Option<&'static str>,
    pub display_name: &'static str,
}

impl AppIdentity {
    fn accepts_scheme(&self, scheme: &str) -> bool {
        scheme.eq_ignore_ascii_case(self.slug)
            || self
                .legacy_scheme
                .is_some_and(|s| scheme.eq_ignore_ascii_case(s))
    }
}

/// Persisted, non-secret pairing data (`pairing.json` in the app data dir).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairedServer {
    pub name: String,
    /// HTTPS origins in preference order.
    pub routes: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fp: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device_id: Option<String>,
}

/// What the pairing page shows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum PairingView {
    #[serde(rename_all = "camelCase")]
    Unpaired {
        error: Option<String>,
    },
    Claiming,
    #[serde(rename_all = "camelCase")]
    AwaitingApproval {
        server: String,
        code: String,
    },
    #[serde(rename_all = "camelCase")]
    Paired {
        server: String,
        offline: bool,
    },
}

/// Notifications from the core to the window layer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShellEvent {
    Paired,
    Unpaired,
}

/// The upstream the gateway proxies to.
#[derive(Clone)]
pub struct Upstream {
    pub base: String,
    pub client: reqwest::Client,
    pub token: String,
}

struct Inner {
    server: Option<PairedServer>,
    token: Option<String>,
    upstream: Option<Upstream>,
    view: PairingView,
}

type EventSink = Box<dyn Fn(ShellEvent) + Send + Sync>;

pub struct ShellCore {
    identity: AppIdentity,
    device_name: String,
    vault: Box<dyn TokenVault>,
    config_path: PathBuf,
    inner: RwLock<Inner>,
    events: RwLock<Option<EventSink>>,
}

impl ShellCore {
    pub fn new(
        identity: AppIdentity,
        device_name: String,
        vault: Box<dyn TokenVault>,
        config_path: PathBuf,
    ) -> Self {
        Self {
            identity,
            device_name,
            vault,
            config_path,
            inner: RwLock::new(Inner {
                server: None,
                token: None,
                upstream: None,
                view: PairingView::Unpaired { error: None },
            }),
            events: RwLock::new(None),
        }
    }

    pub fn identity(&self) -> AppIdentity {
        self.identity
    }

    pub fn on_event(&self, sink: impl Fn(ShellEvent) + Send + Sync + 'static) {
        *self.events.write().unwrap_or_else(|e| e.into_inner()) = Some(Box::new(sink));
    }

    fn emit(&self, event: ShellEvent) {
        if let Some(sink) = self
            .events
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
        {
            sink(event);
        }
    }

    fn read(&self) -> RwLockReadGuard<'_, Inner> {
        self.inner.read().unwrap_or_else(|e| e.into_inner())
    }

    fn write(&self) -> RwLockWriteGuard<'_, Inner> {
        self.inner.write().unwrap_or_else(|e| e.into_inner())
    }

    pub fn view(&self) -> PairingView {
        self.read().view.clone()
    }

    pub fn is_paired(&self) -> bool {
        matches!(self.read().view, PairingView::Paired { .. })
    }

    pub fn upstream(&self) -> Option<Upstream> {
        self.read().upstream.clone()
    }

    pub fn server(&self) -> Option<PairedServer> {
        self.read().server.clone()
    }

    /// Loads the saved pairing and optimistically activates the preferred route so the UI
    /// opens at once (offline-first apps keep working). Call [`Self::connect`] afterwards to
    /// verify the token and pick the route that actually answers.
    pub fn load(&self) -> Result<(), ShellError> {
        let server = match std::fs::read(&self.config_path) {
            Ok(bytes) => serde_json::from_slice::<PairedServer>(&bytes).ok(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(e) => return Err(e.into()),
        };
        let token = self.vault.load()?;
        let (Some(server), Some(token)) = (server, token) else {
            return Ok(());
        };
        let first = server.routes.iter().find_map(|base| {
            let client = http_client_for_route(base, server.fp.as_deref(), &mesh_opts()).ok()?;
            Some(Upstream {
                base: base.clone(),
                client,
                token: token.clone(),
            })
        });
        let name = server.name.clone();
        {
            let mut inner = self.write();
            inner.server = Some(server);
            inner.token = Some(token);
        }
        if let Some(upstream) = first {
            self.activate(upstream, &name, false);
        }
        Ok(())
    }

    /// Verifies the token on each route in order and activates the first that answers.
    /// A `401` means the device was revoked; no answer at all keeps the first route (offline).
    pub async fn connect(&self) {
        let (server, token) = {
            let inner = self.read();
            match (inner.server.clone(), inner.token.clone()) {
                (Some(s), Some(t)) => (s, t),
                _ => return,
            }
        };
        let mut fallback: Option<Upstream> = None;
        for base in &server.routes {
            let Ok(client) = http_client_for_route(base, server.fp.as_deref(), &mesh_opts()) else {
                continue;
            };
            let upstream = Upstream {
                base: base.clone(),
                client: client.clone(),
                token: token.clone(),
            };
            let Ok(pairing) = PairingClient::new(client, base) else {
                continue;
            };
            match tokio::time::timeout(VERIFY_TIMEOUT, pairing.verify(&token)).await {
                Ok(Ok(_)) => {
                    self.activate(upstream, &server.name, false);
                    return;
                }
                Ok(Err(ClientError::Status { status: 401, .. })) => {
                    self.forget(Some(
                        "Este aparelho foi desconectado no servidor. Pareie de novo.".into(),
                    ));
                    return;
                }
                _ => {
                    fallback.get_or_insert(upstream);
                }
            }
        }
        if let Some(upstream) = fallback {
            self.activate(upstream, &server.name, true);
        }
    }

    fn activate(&self, upstream: Upstream, server_name: &str, offline: bool) {
        let was_paired = {
            let mut inner = self.write();
            let was = matches!(inner.view, PairingView::Paired { .. });
            inner.upstream = Some(upstream);
            inner.view = PairingView::Paired {
                server: server_name.to_string(),
                offline,
            };
            was
        };
        if !was_paired {
            self.emit(ShellEvent::Paired);
        }
    }

    /// Starts Pairing v2 from a `<scheme>://pair?v=2&...` link. Returns once the claim is
    /// accepted; approval is polled in the background.
    pub async fn pair_from_uri(self: &Arc<Self>, uri: &str) -> Result<(), ShellError> {
        let result = self.claim(uri).await;
        if let Err(e) = &result {
            self.write().view = PairingView::Unpaired {
                error: Some(e.to_string()),
            };
        }
        result
    }

    async fn claim(self: &Arc<Self>, uri: &str) -> Result<(), ShellError> {
        let payload = parse_pairing_uri(uri.trim()).map_err(ShellError::Pairing)?;
        if !self.identity.accepts_scheme(&payload.scheme) {
            return Err(ShellError::Pairing(format!(
                "Este link é do app \"{}\", não do {}.",
                payload.scheme, self.identity.display_name
            )));
        }
        self.write().view = PairingView::Claiming;
        let routes =
            sort_routes_by_preference(&payload.urls, &mesh_opts()).map_err(ShellError::Pairing)?;
        let mut last_error = ShellError::Pairing("O link não tem endereço do servidor.".into());
        for route in &routes {
            let started = async {
                let client =
                    http_client_for_route(&route.url, payload.fp.as_deref(), &mesh_opts())?;
                let pairing = PairingClient::new(client, &route.url)?;
                let claim = pairing
                    .start_claim(&payload.pair, &self.device_name, std::env::consts::OS)
                    .await?;
                Ok::<_, ClientError>((pairing, claim))
            }
            .await;
            match started {
                Ok((pairing, claim)) => {
                    self.write().view = PairingView::AwaitingApproval {
                        server: payload.name.clone(),
                        code: claim.code.clone(),
                    };
                    let server = PairedServer {
                        name: payload.name.clone(),
                        routes: routes.iter().map(|r| r.url.clone()).collect(),
                        fp: payload.fp.clone(),
                        device_id: None,
                    };
                    let core = Arc::clone(self);
                    let secret = payload.pair.clone();
                    tokio::spawn(async move {
                        if let Err(e) = core
                            .await_approval(pairing, &claim.request_id, &secret, server)
                            .await
                        {
                            core.write().view = PairingView::Unpaired {
                                error: Some(e.to_string()),
                            };
                        }
                    });
                    return Ok(());
                }
                // A code mismatch is an attack signal: stop instead of trying other routes.
                Err(e @ ClientError::CodeMismatch { .. }) => return Err(e.into()),
                Err(e) => last_error = e.into(),
            }
        }
        Err(last_error)
    }

    async fn await_approval(
        &self,
        pairing: PairingClient,
        request_id: &str,
        secret: &str,
        mut server: PairedServer,
    ) -> Result<(), ShellError> {
        loop {
            tokio::time::sleep(POLL_INTERVAL).await;
            let poll = pairing.poll(request_id, secret).await?;
            match poll.status {
                ClaimStatus::Pending => continue,
                ClaimStatus::Denied => {
                    return Err(ShellError::Pairing(
                        "O pedido foi recusado no servidor.".into(),
                    ))
                }
                ClaimStatus::Expired => {
                    return Err(ShellError::Pairing(
                        "O pedido expirou. Gere um código novo e tente de novo.".into(),
                    ))
                }
                ClaimStatus::Approved => {
                    let token = poll.token.ok_or_else(|| {
                        ShellError::Pairing("O servidor aprovou mas não enviou o token.".into())
                    })?;
                    server.device_id = poll.device_id;
                    self.save(&server, &token)?;
                    // The token is stored: a lost ack only delays the server's cleanup.
                    let _ = pairing.ack(request_id, secret).await;
                    self.connect().await;
                    return Ok(());
                }
            }
        }
    }

    /// Advanced pairing: existing token typed by the user, checked with `GET /v1/pair`.
    pub async fn pair_manual(
        &self,
        url: &str,
        token: &str,
        fp: Option<&str>,
    ) -> Result<(), ShellError> {
        let url = url.trim().trim_end_matches('/');
        let token = token.trim();
        let client = http_client_for_route(url, fp, &mesh_opts())?;
        let verified = PairingClient::new(client, url)?.verify(token).await?;
        let server = PairedServer {
            name: verified
                .name
                .unwrap_or_else(|| self.identity.display_name.to_string()),
            routes: vec![url.to_string()],
            fp: fp.map(str::to_string),
            device_id: verified.device_id,
        };
        self.save(&server, token)?;
        self.connect().await;
        Ok(())
    }

    fn save(&self, server: &PairedServer, token: &str) -> Result<(), ShellError> {
        self.vault.store(token)?;
        write_private_json(&self.config_path, server)?;
        let mut inner = self.write();
        inner.server = Some(server.clone());
        inner.token = Some(token.to_string());
        Ok(())
    }

    /// Removes the token and saved server, back to the pairing page.
    pub fn unpair(&self) -> Result<(), ShellError> {
        self.vault.clear()?;
        match std::fs::remove_file(&self.config_path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.into()),
            _ => {}
        }
        self.forget(None);
        Ok(())
    }

    fn forget(&self, error: Option<String>) {
        if error.is_some() {
            // Revoked: the stored token is useless; keep routes for a quick re-pair hint.
            let _ = self.vault.clear();
        }
        {
            let mut inner = self.write();
            inner.token = None;
            inner.upstream = None;
            inner.view = PairingView::Unpaired { error };
        }
        self.emit(ShellEvent::Unpaired);
    }
}

fn mesh_opts() -> RouteClassifyOptions {
    // DNS names are validated by the system trust store whatever the suffix is, so the
    // MagicDNS suffix only changes the route label, not the TLS policy.
    RouteClassifyOptions::default()
}

fn write_private_json(path: &std::path::Path, value: &impl Serialize) -> Result<(), ShellError> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(value)?)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600))?;
    }
    std::fs::rename(&tmp, path)?;
    Ok(())
}
