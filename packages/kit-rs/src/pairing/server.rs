use std::collections::HashMap;
use std::fmt;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};

use crate::pairing::crypto::{
    compute_verification_code, constant_time_hex_equals, generate_device_token,
    generate_pair_secret, is_valid_nonce_hex, is_valid_secret_hex, random_hex, sha256_hex,
};
use crate::pairing::ratelimit::{system_now_ms, ClockFn};
use crate::pairing::store::{DeviceStore, JsonFileStore, MemoryStore};

pub const SECRET_TTL_MS: i64 = 10 * 60_000;
pub const REQUEST_TTL_MS: i64 = 2 * 60_000;
pub const MAX_CLAIMS_PER_SECRET: usize = 5;
pub const TOKEN_REDELIVERY_MS: i64 = 60_000;
pub const DEFAULT_CLAIM_RATE_LIMIT: usize = 10;
pub const DEFAULT_POLL_RATE_LIMIT: usize = 90;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ClaimStatus {
    Pending,
    Approved,
    Denied,
    Expired,
}

impl ClaimStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Approved => "approved",
            Self::Denied => "denied",
            Self::Expired => "expired",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DeviceRole {
    Owner,
    Friend,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairedUserInfo {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub username: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scopes: Option<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairedDevice {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub platform: Option<String>,
    pub role: DeviceRole,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub user: Option<PairedUserInfo>,
    pub created_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_seen_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tailnet_node_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredDevice {
    #[serde(flatten)]
    pub device: PairedDevice,
    pub token_hash: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingClaimView {
    pub request_id: String,
    pub device: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub platform: Option<String>,
    pub code: String,
    pub created_at: String,
    pub expires_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SecretResponse {
    pub secret: String,
    pub expires_at: String,
    pub expires_in_sec: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uri: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ClaimInput {
    pub secret: Option<String>,
    pub device: Option<String>,
    pub platform: Option<String>,
    pub nonce: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaimResponse {
    pub request_id: String,
    pub code: String,
    pub expires_in_sec: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PollResponse {
    pub status: ClaimStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub token: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub role: Option<DeviceRole>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub user: Option<PairedUserInfo>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ApproveOptions {
    pub role: Option<DeviceRole>,
    pub user: Option<PairedUserInfo>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PairingError {
    pub code: &'static str,
    pub message: String,
    pub status: u16,
}

impl PairingError {
    pub fn new(code: &'static str, message: impl Into<String>, status: u16) -> Self {
        Self {
            code,
            message: message.into(),
            status,
        }
    }
}

impl fmt::Display for PairingError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} ({}): {}", self.code, self.status, self.message)
    }
}

impl std::error::Error for PairingError {}

#[derive(Default)]
pub struct PairingServerOptions {
    pub store: Option<Arc<dyn DeviceStore>>,
    pub devices_file: Option<PathBuf>,
    pub now: Option<ClockFn>,
    pub secret_ttl_ms: Option<i64>,
    pub request_ttl_ms: Option<i64>,
    pub max_claims_per_secret: Option<usize>,
    pub token_redelivery_ms: Option<i64>,
}

struct ActiveSecret {
    hash: String,
    expires_at: i64,
    claims: usize,
    used: bool,
}

struct ClaimRecord {
    id: String,
    secret_hash: String,
    device: String,
    platform: Option<String>,
    code: String,
    created_at: i64,
    expires_at: i64,
    status: ClaimStatus,
    token: Option<String>,
    device_id: Option<String>,
    role: Option<DeviceRole>,
    user: Option<PairedUserInfo>,
    delivered_at: Option<i64>,
}

struct ServerState {
    secret: Option<ActiveSecret>,
    requests: HashMap<String, ClaimRecord>,
    req_order: Vec<String>,
    devices: Vec<StoredDevice>,
}

/// Thread-safe Pairing v2 stateful server.
pub struct PairingServer {
    store: Arc<dyn DeviceStore>,
    now: ClockFn,
    secret_ttl_ms: i64,
    request_ttl_ms: i64,
    max_claims: usize,
    redelivery_ms: i64,
    state: Mutex<ServerState>,
}

impl PairingServer {
    pub fn new(opts: PairingServerOptions) -> Result<Self, String> {
        let store: Arc<dyn DeviceStore> = match (opts.store, opts.devices_file) {
            (Some(s), _) => s,
            (None, Some(path)) => Arc::new(JsonFileStore::new(path)),
            (None, None) => Arc::new(MemoryStore::new()),
        };
        let devices = store.load()?;
        Ok(Self {
            store,
            now: opts.now.unwrap_or_else(|| Arc::new(system_now_ms)),
            secret_ttl_ms: opts.secret_ttl_ms.unwrap_or(SECRET_TTL_MS),
            request_ttl_ms: opts.request_ttl_ms.unwrap_or(REQUEST_TTL_MS),
            max_claims: opts.max_claims_per_secret.unwrap_or(MAX_CLAIMS_PER_SECRET),
            redelivery_ms: opts.token_redelivery_ms.unwrap_or(TOKEN_REDELIVERY_MS),
            state: Mutex::new(ServerState {
                secret: None,
                requests: HashMap::new(),
                req_order: Vec::new(),
                devices,
            }),
        })
    }

    fn lock_state(&self) -> std::sync::MutexGuard<'_, ServerState> {
        match self.state.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        }
    }

    pub fn create_secret(&self) -> SecretResponse {
        let secret = generate_pair_secret();
        let now = (self.now)();
        let mut st = self.lock_state();
        for rec in st.requests.values_mut() {
            if rec.status == ClaimStatus::Pending {
                rec.status = ClaimStatus::Expired;
            }
        }
        let expires_at = now + self.secret_ttl_ms;
        st.secret = Some(ActiveSecret {
            hash: sha256_hex(&secret),
            expires_at,
            claims: 0,
            used: false,
        });
        SecretResponse {
            secret,
            expires_at: format_iso_ms(expires_at),
            expires_in_sec: ((self.secret_ttl_ms as f64) / 1000.0).round() as u64,
            uri: None,
        }
    }

    pub fn pending(&self) -> Vec<PendingClaimView> {
        let mut st = self.lock_state();
        self.sweep_locked(&mut st);
        st.req_order
            .iter()
            .filter_map(|id| st.requests.get(id))
            .filter(|r| r.status == ClaimStatus::Pending)
            .map(|r| PendingClaimView {
                request_id: r.id.clone(),
                device: r.device.clone(),
                platform: r.platform.clone(),
                code: r.code.clone(),
                created_at: format_iso_ms(r.created_at),
                expires_at: format_iso_ms(r.expires_at),
            })
            .collect()
    }

    pub fn approve(
        &self,
        request_id: &str,
        opts: ApproveOptions,
    ) -> Result<PairedDevice, PairingError> {
        let mut st = self.lock_state();
        self.sweep_locked(&mut st);

        let (device_name, platform, secret_hash) = {
            let r = Self::pending_or_err(&st, request_id)?;
            (r.device.clone(), r.platform.clone(), r.secret_hash.clone())
        };

        let role = match opts.role {
            Some(DeviceRole::Friend) => DeviceRole::Friend,
            _ => DeviceRole::Owner,
        };
        let token = generate_device_token();
        let device = PairedDevice {
            id: random_hex(8),
            name: device_name,
            platform,
            role,
            user: opts.user.clone(),
            created_at: format_iso_ms((self.now)()),
            last_seen_at: None,
            tailnet_node_id: None,
        };
        let stored = StoredDevice {
            device: device.clone(),
            token_hash: sha256_hex(&token),
        };

        let mut next_devices = st.devices.clone();
        next_devices.push(stored);
        self.store
            .save(&next_devices)
            .map_err(|e| PairingError::new("storage_failed", format!("Failed to persist devices: {e}"), 500))?;
        st.devices = next_devices;

        if let Some(r) = st.requests.get_mut(request_id) {
            r.status = ClaimStatus::Approved;
            r.token = Some(token);
            r.device_id = Some(device.id.clone());
            r.role = Some(role);
            r.user = opts.user;
        }
        if let Some(sec) = st.secret.as_mut() {
            if sec.hash == secret_hash {
                sec.used = true;
            }
        }
        for (id, other) in st.requests.iter_mut() {
            if id != request_id
                && other.secret_hash == secret_hash
                && other.status == ClaimStatus::Pending
            {
                other.status = ClaimStatus::Denied;
            }
        }
        Ok(device)
    }

    pub fn deny(&self, request_id: &str) -> Result<(), PairingError> {
        let mut st = self.lock_state();
        self.sweep_locked(&mut st);
        let _ = Self::pending_or_err(&st, request_id)?;
        if let Some(r) = st.requests.get_mut(request_id) {
            r.status = ClaimStatus::Denied;
        }
        Ok(())
    }

    pub fn devices(&self) -> Vec<PairedDevice> {
        let st = self.lock_state();
        st.devices.iter().map(|d| d.device.clone()).collect()
    }

    pub fn revoke(&self, device_id: &str) -> Result<bool, PairingError> {
        let mut st = self.lock_state();
        let next: Vec<StoredDevice> = st
            .devices
            .iter()
            .filter(|d| d.device.id != device_id)
            .cloned()
            .collect();
        if next.len() == st.devices.len() {
            return Ok(false);
        }
        self.store
            .save(&next)
            .map_err(|e| PairingError::new("storage_failed", format!("Failed to persist devices: {e}"), 500))?;
        st.devices = next;
        Ok(true)
    }

    pub fn claim(&self, input: ClaimInput) -> Result<ClaimResponse, PairingError> {
        let mut st = self.lock_state();
        self.sweep_locked(&mut st);

        let secret = input
            .secret
            .as_deref()
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        let nonce = input
            .nonce
            .as_deref()
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();

        if !is_valid_secret_hex(&secret) {
            return Err(PairingError::new(
                "invalid_secret",
                "Invalid pairing secret (expected 32 hex chars).",
                400,
            ));
        }
        if !is_valid_nonce_hex(&nonce) {
            return Err(PairingError::new(
                "invalid_nonce",
                "Invalid nonce (expected 16 hex chars).",
                400,
            ));
        }

        let now = (self.now)();
        let (secret_hash, secret_expires_at) = {
            let active = match st.secret.as_mut() {
                Some(s) if constant_time_hex_equals(&s.hash, &sha256_hex(&secret)) => s,
                _ => {
                    return Err(PairingError::new(
                        "unknown_secret",
                        "Unknown pairing QR.",
                        404,
                    ));
                }
            };
            if active.used {
                return Err(PairingError::new(
                    "secret_used",
                    "This QR has already been used; generate a new one.",
                    410,
                ));
            }
            if now > active.expires_at {
                return Err(PairingError::new(
                    "secret_expired",
                    "This QR has expired; generate a new one.",
                    410,
                ));
            }
            if active.claims >= self.max_claims {
                return Err(PairingError::new(
                    "too_many_claims",
                    "Claim limit reached for this QR; generate a new one on the server.",
                    429,
                ));
            }
            active.claims += 1;
            (active.hash.clone(), active.expires_at)
        };

        let expires_at = (now + self.request_ttl_ms).min(secret_expires_at);
        let code = compute_verification_code(&secret, &nonce)
            .map_err(|e| PairingError::new("invalid_secret", e, 400))?;
        let id = random_hex(16);
        let platform = input
            .platform
            .as_deref()
            .map(|p| clean_text(p, "", 32))
            .filter(|p| !p.is_empty());

        let rec = ClaimRecord {
            id: id.clone(),
            secret_hash,
            device: clean_text(input.device.as_deref().unwrap_or(""), "Dispositivo", 64),
            platform,
            code: code.clone(),
            created_at: now,
            expires_at,
            status: ClaimStatus::Pending,
            token: None,
            device_id: None,
            role: None,
            user: None,
            delivered_at: None,
        };
        st.requests.insert(id.clone(), rec);
        st.req_order.push(id.clone());

        let remaining_ms = (expires_at - now).max(0);
        let expires_in_sec = (((remaining_ms as f64) / 1000.0).ceil() as u64).max(1);

        Ok(ClaimResponse {
            request_id: id,
            code,
            expires_in_sec,
        })
    }

    pub fn poll(&self, request_id: &str, secret: &str) -> Result<PollResponse, PairingError> {
        let mut st = self.lock_state();
        self.sweep_locked(&mut st);

        let sec_hash = sha256_hex(&secret.trim().to_ascii_lowercase());
        let r = match st.requests.get_mut(request_id) {
            Some(r) if constant_time_hex_equals(&r.secret_hash, &sec_hash) => r,
            _ => {
                return Err(PairingError::new(
                    "unknown_request",
                    "Pairing request not found.",
                    404,
                ));
            }
        };

        if r.status == ClaimStatus::Approved && r.token.is_some() {
            let now = (self.now)();
            let delivered = *r.delivered_at.get_or_insert(now);
            if now - delivered <= self.redelivery_ms {
                return Ok(PollResponse {
                    status: ClaimStatus::Approved,
                    token: r.token.clone(),
                    device_id: r.device_id.clone(),
                    role: r.role,
                    user: r.user.clone(),
                });
            }
            r.token = None;
        }

        let (device_id, role) = if r.status == ClaimStatus::Approved && r.device_id.is_some() {
            (r.device_id.clone(), r.role)
        } else {
            (None, None)
        };
        Ok(PollResponse {
            status: r.status,
            token: None,
            device_id,
            role,
            user: None,
        })
    }

    pub fn ack(&self, request_id: &str, secret: &str) -> Result<(), PairingError> {
        let mut st = self.lock_state();
        self.sweep_locked(&mut st);
        let sec_hash = sha256_hex(&secret.trim().to_ascii_lowercase());
        match st.requests.get_mut(request_id) {
            Some(r) if constant_time_hex_equals(&r.secret_hash, &sec_hash) => {
                r.token = None;
                Ok(())
            }
            _ => Err(PairingError::new(
                "unknown_request",
                "Pairing request not found.",
                404,
            )),
        }
    }

    pub fn authenticate_token(&self, token: &str) -> Option<PairedDevice> {
        if token.is_empty() {
            return None;
        }
        let mut st = self.lock_state();
        if st.devices.is_empty() {
            return None;
        }
        let hash = sha256_hex(token);
        let idx = st
            .devices
            .iter()
            .position(|d| constant_time_hex_equals(&d.token_hash, &hash))?;

        let now = (self.now)();
        let should_update = match st.devices[idx].device.last_seen_at.as_deref() {
            None => true,
            Some(prev) => parse_iso_ms(prev)
                .map(|prev_ms| now - prev_ms > 5 * 60_000)
                .unwrap_or(true),
        };
        if should_update {
            st.devices[idx].device.last_seen_at = Some(format_iso_ms(now));
            let _ = self.store.save(&st.devices);
        }
        Some(st.devices[idx].device.clone())
    }

    fn pending_or_err<'a>(
        st: &'a ServerState,
        request_id: &str,
    ) -> Result<&'a ClaimRecord, PairingError> {
        let Some(r) = st.requests.get(request_id) else {
            return Err(PairingError::new(
                "unknown_request",
                "Pairing request not found.",
                404,
            ));
        };
        if r.status != ClaimStatus::Pending {
            return Err(PairingError::new(
                "request_closed",
                format!("Request already closed with state '{}'.", r.status.as_str()),
                409,
            ));
        }
        Ok(r)
    }

    fn sweep_locked(&self, st: &mut ServerState) {
        let now = (self.now)();
        let ttl = self.request_ttl_ms;
        let mut to_remove = Vec::new();
        for (id, r) in st.requests.iter_mut() {
            if r.status == ClaimStatus::Pending && now > r.expires_at {
                r.status = ClaimStatus::Expired;
            }
            if now > r.expires_at + ttl {
                to_remove.push(id.clone());
            }
        }
        if !to_remove.is_empty() {
            for id in &to_remove {
                st.requests.remove(id);
            }
            st.req_order.retain(|id| st.requests.contains_key(id));
        }
    }
}

fn is_control_or_format(c: char) -> bool {
    c.is_control()
        || matches!(
            c as u32,
            0x00AD
                | 0x0600..=0x0605
                | 0x061C
                | 0x06DD
                | 0x070F
                | 0x0890..=0x0891
                | 0x08E2
                | 0x180E
                | 0x200B..=0x200F
                | 0x202A..=0x202E
                | 0x2060..=0x2064
                | 0x2066..=0x206F
                | 0xFEFF
                | 0xFFF9..=0xFFFB
        )
}

fn clean_text(raw: &str, fallback: &str, max_len: usize) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|&c| !is_control_or_format(c))
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.chars().take(max_len).collect()
    }
}

/// Formats Unix epoch milliseconds as RFC3339/ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.mmmZ`).
pub(crate) fn format_iso_ms(ms: i64) -> String {
    let secs = ms.div_euclid(1000);
    let millis = ms.rem_euclid(1000);
    let days = secs.div_euclid(86_400);
    let sec_of_day = secs.rem_euclid(86_400);
    let hour = sec_of_day / 3600;
    let minute = (sec_of_day % 3600) / 60;
    let second = sec_of_day % 60;

    // Howard Hinnant's civil_from_days algorithm
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };

    format!("{year:04}-{m:02}-{d:02}T{hour:02}:{minute:02}:{second:02}.{millis:03}Z")
}

fn parse_iso_ms(iso: &str) -> Option<i64> {
    // Expects YYYY-MM-DDTHH:MM:SS.mmmZ
    let b = iso.as_bytes();
    if b.len() < 20 || b[4] != b'-' || b[7] != b'-' || b[10] != b'T' || b[13] != b':' || b[16] != b':'
    {
        return None;
    }
    let y: i64 = iso[0..4].parse().ok()?;
    let m: i64 = iso[5..7].parse().ok()?;
    let d: i64 = iso[8..10].parse().ok()?;
    let hh: i64 = iso[11..13].parse().ok()?;
    let mm: i64 = iso[14..16].parse().ok()?;
    let ss: i64 = iso[17..19].parse().ok()?;
    let ms: i64 = if b.len() >= 24 && b[19] == b'.' {
        iso[20..23].parse().ok()?
    } else {
        0
    };

    // Howard Hinnant's days_from_civil algorithm
    let y_adj = y - if m <= 2 { 1 } else { 0 };
    let era = y_adj.div_euclid(400);
    let yoe = y_adj - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;

    Some((days * 86_400 + hh * 3600 + mm * 60 + ss) * 1000 + ms)
}
