use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use url::Url;

pub const SUITE_MANIFEST_PATH: &str = "/.well-known/suite-service.json";
pub const SUITE_NAME: &str = "selfstream";
pub const LEGACY_SUITE_NAME: &str = "barreto-suite";
pub const SCHEMA_VERSION: u32 = 1;
pub const DEFAULT_CLAIM_PATH: &str = "/v1/pair/claim";
pub const DEFAULT_HEALTH_PATH: &str = "/healthz";
pub const DEFAULT_LICENSE: &str = "AGPL-3.0-or-later";

pub const SUITE_APP_IDS: &[&str] = &[
    "almanaque",
    "altspace",
    "bau-drive",
    "dita",
    "engine-room",
    "enxame",
    "esteira",
    "muro",
    "folio",
    "lobby",
    "lume-books",
    "matine",
    "nota-bene",
    "obtura",
    "portal",
    "revela-photos",
    "sarau",
    "vitrola",
];

const ALLOWED_TOP_KEYS: &[&str] = &[
    "suite",
    "schemaVersion",
    "app",
    "displayName",
    "version",
    "pairing",
    "capabilities",
    "healthPath",
    "license",
    "minClientVersion",
    "links",
];

const ALLOWED_PAIRING_KEYS: &[&str] = &["version", "scheme", "claimPath"];
const ALLOWED_LINK_KEYS: &[&str] = &["repository", "privacyPolicy", "web", "docs"];

const FORBIDDEN_SECRET_KEY_TOKENS: &[&str] = &[
    "secret",
    "token",
    "password",
    "passwd",
    "apikey",
    "api_key",
    "private_key",
    "cookie",
];

/// Resolves a canonical or legacy app slug to its canonical SelfStream Hub app ID.
pub fn resolve_suite_app_id(id: &str) -> Option<&'static str> {
    match id {
        "almanaque" | "agenda" => Some("almanaque"),
        "altspace" => Some("altspace"),
        "bau-drive" | "arquivoteca" => Some("bau-drive"),
        "dita" => Some("dita"),
        "engine-room" | "homelab" => Some("engine-room"),
        "enxame" => Some("enxame"),
        "esteira" => Some("esteira"),
        "muro" => Some("muro"),
        "folio" | "hemeroteca" => Some("folio"),
        "lobby" | "nucleo" | "suite-hub" => Some("lobby"),
        "lume-books" | "biblioteca" => Some("lume-books"),
        "matine" | "cinemateca" => Some("matine"),
        "nota-bene" | "caderno" => Some("nota-bene"),
        "obtura" => Some("obtura"),
        "portal" => Some("portal"),
        "revela-photos" | "fototeca" => Some("revela-photos"),
        "sarau" => Some("sarau"),
        "vitrola" | "discoteca" => Some("vitrola"),
        _ => None,
    }
}

pub fn is_known_app_id(app: &str) -> bool {
    resolve_suite_app_id(app).is_some()
}

pub fn default_scheme_for_app(app: &str) -> Option<&'static str> {
    match resolve_suite_app_id(app)? {
        "almanaque" => Some("almanaque://pair"),
        "altspace" => Some("altspace://pair"),
        "bau-drive" => Some("bau-drive://pair"),
        "dita" => Some("dita://pair"),
        "engine-room" => Some("engine-room://pair"),
        "enxame" => Some("enxame://pair"),
        "esteira" => Some("esteira://pair"),
        "muro" => Some("muro://pair"),
        "folio" => Some("folio://pair"),
        "lobby" => Some("lobby://pair"),
        "lume-books" => Some("lume-books://pair"),
        "matine" => Some("matine://pair"),
        "nota-bene" => Some("nota-bene://pair"),
        "obtura" => Some("obtura://pair"),
        "portal" => Some("portal://pair"),
        "revela-photos" => Some("revela-photos://pair"),
        "sarau" => Some("sarau://pair"),
        "vitrola" => Some("vitrola://pair"),
        _ => None,
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceLinks {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repository: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub privacy_policy: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub web: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub docs: Option<String>,
}

impl ServiceLinks {
    pub fn is_empty(&self) -> bool {
        self.repository.is_none()
            && self.privacy_policy.is_none()
            && self.web.is_none()
            && self.docs.is_none()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingManifestInfo {
    pub version: u32,
    pub scheme: String,
    pub claim_path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceManifest {
    pub suite: String,
    pub schema_version: u32,
    pub app: String,
    pub display_name: String,
    pub version: String,
    pub pairing: PairingManifestInfo,
    pub capabilities: Vec<String>,
    pub health_path: String,
    pub license: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min_client_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub links: Option<ServiceLinks>,
}

#[derive(Debug, Clone, Default)]
pub struct BuildManifestInput {
    pub app: String,
    pub display_name: String,
    pub version: String,
    pub scheme: Option<String>,
    pub claim_path: Option<String>,
    pub capabilities: Vec<String>,
    pub health_path: Option<String>,
    pub license: Option<String>,
    pub min_client_version: Option<String>,
    pub links: Option<ServiceLinks>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ManifestValidationResult {
    pub valid: bool,
    pub errors: Vec<String>,
}

/// Builds and validates a canonical `/.well-known/suite-service.json` manifest.
pub fn build_service_manifest(input: BuildManifestInput) -> Result<ServiceManifest, String> {
    let canonical_app = resolve_suite_app_id(&input.app);
    let app_id = canonical_app
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| input.app.clone());

    let scheme = input
        .scheme
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .or_else(|| default_scheme_for_app(&app_id).map(ToOwned::to_owned))
        .unwrap_or_else(|| format!("{}://pair", input.app));

    let claim_path = input
        .claim_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_CLAIM_PATH)
        .to_string();

    let health_path = input
        .health_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_HEALTH_PATH)
        .to_string();

    let license = input
        .license
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_LICENSE)
        .to_string();

    let mut seen = HashSet::new();
    let mut capabilities = Vec::new();
    for raw in input.capabilities {
        let c = raw.trim().to_string();
        if !c.is_empty() && seen.insert(c.clone()) {
            capabilities.push(c);
        }
    }

    let min_client_version = input
        .min_client_version
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);

    let links = input.links.filter(|l| !l.is_empty());

    let manifest = ServiceManifest {
        suite: SUITE_NAME.to_string(),
        schema_version: SCHEMA_VERSION,
        app: app_id,
        display_name: input.display_name.trim().to_string(),
        version: input.version.trim().to_string(),
        pairing: PairingManifestInfo {
            version: 2,
            scheme,
            claim_path,
        },
        capabilities,
        health_path,
        license,
        min_client_version,
        links,
    };

    let val = serde_json::to_value(&manifest).map_err(|e| e.to_string())?;
    let res = validate_service_manifest(&val);
    if !res.valid {
        return Err(format!(
            "Invalid suite service manifest: {}",
            res.errors.join("; ")
        ));
    }
    Ok(manifest)
}

pub fn validate_service_manifest_json(raw: &str) -> ManifestValidationResult {
    match serde_json::from_str::<Value>(raw) {
        Ok(v) => validate_service_manifest(&v),
        Err(e) => ManifestValidationResult {
            valid: false,
            errors: vec![format!("Invalid JSON: {e}")],
        },
    }
}

pub fn parse_service_manifest(raw: &str) -> Result<ServiceManifest, String> {
    let val: Value = serde_json::from_str(raw).map_err(|e| format!("Invalid JSON: {e}"))?;
    let res = validate_service_manifest(&val);
    if !res.valid {
        return Err(res.errors.join("; "));
    }
    serde_json::from_value(val).map_err(|e| e.to_string())
}

fn is_valid_pairing_scheme(s: &str) -> bool {
    let Some(prefix) = s.strip_suffix("://pair") else {
        return false;
    };
    let mut bytes = prefix.bytes();
    match bytes.next() {
        Some(b) if b.is_ascii_lowercase() => {}
        _ => return false,
    }
    bytes.all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'+' | b'.' | b'-'))
}

fn is_valid_capability(s: &str) -> bool {
    let mut bytes = s.bytes();
    match bytes.next() {
        Some(b) if b.is_ascii_lowercase() || b.is_ascii_digit() => {}
        _ => return false,
    }
    bytes.all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'_' | b'-'))
}

fn has_forbidden_secret_key(key: &str) -> bool {
    let lower = key.to_ascii_lowercase();
    FORBIDDEN_SECRET_KEY_TOKENS
        .iter()
        .any(|tok| lower.contains(tok))
}

fn contains_forbidden_secret_value(s: &str) -> bool {
    let bytes = s.as_bytes();
    for i in 0..bytes.len() {
        let prev_is_word = i > 0 && is_word_byte(bytes[i - 1]);
        if prev_is_word {
            continue;
        }
        let rest = &s[i..];
        if let Some(after) = rest.strip_prefix("tskey-") {
            let len = after
                .bytes()
                .take_while(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
                .count();
            if len >= 1 && !next_is_word(after, len) {
                return true;
            }
        }
        if let Some(after) = rest.strip_prefix("ghp_") {
            let len = after.bytes().take_while(|b| b.is_ascii_alphanumeric()).count();
            if len >= 20 && !next_is_word(after, len) {
                return true;
            }
        }
        if let Some(after) = rest.strip_prefix("sk-") {
            let len = after.bytes().take_while(|b| b.is_ascii_alphanumeric()).count();
            if len >= 20 && !next_is_word(after, len) {
                return true;
            }
        }
        if let Some(after) = rest.strip_prefix("Bearer") {
            let ws_len = after.bytes().take_while(|b| b.is_ascii_whitespace()).count();
            if ws_len >= 1 {
                let tok = &after[ws_len..];
                let tok_len = tok
                    .bytes()
                    .take_while(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
                    .count();
                if tok_len >= 16 && !next_is_word(tok, tok_len) {
                    return true;
                }
            }
        }
    }
    false
}

fn is_word_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

fn next_is_word(s: &str, idx: usize) -> bool {
    s.as_bytes()
        .get(idx)
        .copied()
        .map(is_word_byte)
        .unwrap_or(false)
}

fn scan_for_secret_leaks(value: &Value, path: &str, errors: &mut Vec<String>) {
    match value {
        Value::String(s) => {
            if contains_forbidden_secret_value(s) {
                errors.push(format!(
                    "{path}: possible secret/token detected in public manifest"
                ));
            }
        }
        Value::Array(arr) => {
            for (i, item) in arr.iter().enumerate() {
                scan_for_secret_leaks(item, &format!("{path}[{i}]"), errors);
            }
        }
        Value::Object(map) => {
            for (k, v) in map {
                if has_forbidden_secret_key(k) {
                    errors.push(format!(
                        "{path}.{k}: sensitive key forbidden in public manifest"
                    ));
                }
                scan_for_secret_leaks(v, &format!("{path}.{k}"), errors);
            }
        }
        _ => {}
    }
}

/// Validates any JSON [`Value`] against the SelfStream Hub discovery manifest contract.
pub fn validate_service_manifest(input: &Value) -> ManifestValidationResult {
    let Some(obj) = input.as_object() else {
        return ManifestValidationResult {
            valid: false,
            errors: vec!["manifest must be a JSON object".to_string()],
        };
    };

    let mut errors = Vec::new();
    scan_for_secret_leaks(input, "$", &mut errors);

    for k in obj.keys() {
        if !ALLOWED_TOP_KEYS.contains(&k.as_str()) {
            errors.push(format!("unknown field not allowed: {k}"));
        }
    }

    match obj.get("suite").and_then(Value::as_str) {
        Some(SUITE_NAME) | Some(LEGACY_SUITE_NAME) => {}
        _ => errors.push(format!("suite must be \"{SUITE_NAME}\"")),
    }
    if obj.get("schemaVersion").and_then(Value::as_u64) != Some(SCHEMA_VERSION as u64) {
        errors.push("schemaVersion must be 1".to_string());
    }
    match obj.get("app").and_then(Value::as_str) {
        Some(a) if is_known_app_id(a) => {}
        _ => errors.push(format!("app must be one of: {}", SUITE_APP_IDS.join(", "))),
    }
    match obj.get("displayName").and_then(Value::as_str) {
        Some(s) if !s.trim().is_empty() && s.chars().count() <= 64 => {}
        _ => errors.push("displayName must be a non-empty string (max 64 chars)".to_string()),
    }
    match obj.get("version").and_then(Value::as_str) {
        Some(s) if !s.trim().is_empty() && s.chars().count() <= 64 => {}
        _ => errors.push("version must be a non-empty string (max 64 chars)".to_string()),
    }

    match obj.get("pairing").and_then(Value::as_object) {
        None => errors.push("pairing must be an object".to_string()),
        Some(p) => {
            for k in p.keys() {
                if !ALLOWED_PAIRING_KEYS.contains(&k.as_str()) {
                    errors.push(format!("pairing.{k}: unknown field"));
                }
            }
            if p.get("version").and_then(Value::as_u64) != Some(2) {
                errors.push("pairing.version must be 2".to_string());
            }
            match p.get("scheme").and_then(Value::as_str) {
                Some(s) if is_valid_pairing_scheme(s) => {}
                _ => errors.push("pairing.scheme must match \"<app>://pair\"".to_string()),
            }
            match p.get("claimPath").and_then(Value::as_str) {
                Some(s) if s.starts_with('/') => {}
                _ => errors.push("pairing.claimPath must start with \"/\"".to_string()),
            }
        }
    }

    match obj.get("capabilities").and_then(Value::as_array) {
        None => errors.push("capabilities must be an array of strings".to_string()),
        Some(arr) => {
            for item in arr {
                match item.as_str() {
                    Some(c) if is_valid_capability(c) => {}
                    _ => errors.push(format!("invalid capability: {item}")),
                }
            }
        }
    }

    match obj.get("healthPath").and_then(Value::as_str) {
        Some(s) if s.starts_with('/') => {}
        _ => errors.push("healthPath must start with \"/\"".to_string()),
    }

    match obj.get("license").and_then(Value::as_str) {
        Some(s) if !s.trim().is_empty() => {}
        _ => errors.push("license must be a non-empty string".to_string()),
    }

    if let Some(mcv) = obj.get("minClientVersion") {
        match mcv.as_str() {
            Some(s) if !s.trim().is_empty() => {}
            _ => errors.push("minClientVersion must be a non-empty string when present".to_string()),
        }
    }

    if let Some(links_val) = obj.get("links") {
        match links_val.as_object() {
            None => errors.push("links must be an object".to_string()),
            Some(links_obj) => {
                for (k, v) in links_obj {
                    if !ALLOWED_LINK_KEYS.contains(&k.as_str()) {
                        errors.push(format!("links.{k}: unsupported key"));
                        continue;
                    }
                    let Some(u_str) = v.as_str() else {
                        errors.push(format!("links.{k} must be a URL string"));
                        continue;
                    };
                    match Url::parse(u_str) {
                        Ok(parsed)
                            if matches!(parsed.scheme(), "https" | "http") && parsed.has_host() => {}
                        Ok(_) => errors.push(format!("links.{k} must use http(s)")),
                        Err(_) => errors.push(format!("links.{k} is not a valid URL")),
                    }
                }
            }
        }
    }

    ManifestValidationResult {
        valid: errors.is_empty(),
        errors,
    }
}
