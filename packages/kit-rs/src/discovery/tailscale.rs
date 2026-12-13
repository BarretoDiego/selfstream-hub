use std::collections::HashSet;
use std::process::Command;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use url::Url;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CanonicalPort {
    pub app: &'static str,
    pub port: u16,
}

/// Canonical SelfStream Hub client/discovery ports on the mesh (never admin ports).
pub const CANONICAL_DISCOVERY_PORTS: &[CanonicalPort] = &[
    CanonicalPort { app: "dita", port: 8460 },
    CanonicalPort { app: "vitrola", port: 8475 },
    CanonicalPort { app: "revela-photos", port: 8480 },
    CanonicalPort { app: "matine", port: 8490 },
    CanonicalPort { app: "lume-books", port: 8500 },
    CanonicalPort { app: "lobby", port: 8510 },
    CanonicalPort { app: "bau-drive", port: 8520 },
    CanonicalPort { app: "nota-bene", port: 8530 },
    CanonicalPort { app: "folio", port: 8540 },
    CanonicalPort { app: "almanaque", port: 8550 },
    CanonicalPort { app: "sarau", port: 8560 },
    CanonicalPort { app: "muro", port: 8570 },
    CanonicalPort { app: "esteira", port: 8580 },
    CanonicalPort { app: "altspace", port: 8590 },
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MeshNetworkMode {
    Tailscale,
    Headscale,
    Unknown,
}

impl MeshNetworkMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Tailscale => "tailscale",
            Self::Headscale => "headscale",
            Self::Unknown => "unknown",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TailnetPeer {
    pub id: String,
    pub host_name: String,
    pub dns_name: String,
    pub tailscale_ips: Vec<String>,
    pub online: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub os: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TailnetNetworkInfo {
    pub mode: MeshNetworkMode,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub magic_dns_suffix: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub control_url: Option<String>,
    pub peers: Vec<TailnetPeer>,
}

fn normalize_suffix(raw: Option<&str>) -> Option<String> {
    let s = raw?.trim().to_ascii_lowercase();
    let trimmed = s.trim_matches('.');
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn infer_mesh_mode(magic_dns_suffix: Option<&str>, control_url: Option<&str>) -> MeshNetworkMode {
    if let Some(cu) = control_url {
        if let Ok(parsed) = Url::parse(cu) {
            if let Some(host) = parsed.host_str() {
                let lower = host.to_ascii_lowercase();
                if lower == "controlplane.tailscale.com" || lower.ends_with(".tailscale.com") {
                    return MeshNetworkMode::Tailscale;
                }
                return MeshNetworkMode::Headscale;
            }
        }
    }
    if let Some(suffix) = magic_dns_suffix {
        if suffix == "ts.net" || suffix.ends_with(".ts.net") {
            return MeshNetworkMode::Tailscale;
        }
        return MeshNetworkMode::Headscale;
    }
    MeshNetworkMode::Unknown
}

/// Parses `tailscale status --json`, reading `MagicDNSSuffix` dynamically
/// (never hardcoding `*.ts.net`), inferring Tailscale vs Headscale mode, and collecting Self + Peer.
pub fn parse_tailscale_network_info(raw_json: &str) -> Result<TailnetNetworkInfo, String> {
    let parsed: Value =
        serde_json::from_str(raw_json).map_err(|e| format!("parse tailscale status json: {e}"))?;
    let Some(root) = parsed.as_object() else {
        return Err("tailscale status json must be an object".to_string());
    };

    let current_tailnet = root.get("CurrentTailnet").and_then(Value::as_object);
    let magic_dns_suffix = normalize_suffix(root.get("MagicDNSSuffix").and_then(Value::as_str))
        .or_else(|| {
            normalize_suffix(
                current_tailnet
                    .and_then(|ct| ct.get("MagicDNSSuffix"))
                    .and_then(Value::as_str),
            )
        });
    let control_url = current_tailnet
        .and_then(|ct| ct.get("ControlURL"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);

    let mut nodes: Vec<&serde_json::Map<String, Value>> = Vec::new();
    if let Some(self_obj) = root.get("Self").and_then(Value::as_object) {
        nodes.push(self_obj);
    }
    if let Some(peer_map) = root.get("Peer").and_then(Value::as_object) {
        for v in peer_map.values() {
            if let Some(obj) = v.as_object() {
                nodes.push(obj);
            }
        }
    }

    let mut peers = Vec::new();
    let mut seen = HashSet::new();

    for node in nodes {
        let host_name_raw = node
            .get("HostName")
            .and_then(Value::as_str)
            .map(str::trim)
            .unwrap_or("");
        let mut dns_name = node
            .get("DNSName")
            .and_then(Value::as_str)
            .map(|s| s.trim().trim_end_matches('.'))
            .unwrap_or("")
            .to_string();

        if dns_name.is_empty() && !host_name_raw.is_empty() {
            if let Some(ref suffix) = magic_dns_suffix {
                dns_name = format!("{}.{}", host_name_raw.to_ascii_lowercase(), suffix);
            }
        }
        if dns_name.is_empty() {
            continue;
        }
        if !seen.insert(dns_name.to_ascii_lowercase()) {
            continue;
        }

        let ips: Vec<String> = node
            .get("TailscaleIPs")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(Value::as_str)
                    .map(ToOwned::to_owned)
                    .collect()
            })
            .unwrap_or_default();

        let id = node
            .get("ID")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .unwrap_or(&dns_name)
            .to_string();

        let host_name = if !host_name_raw.is_empty() {
            host_name_raw.to_string()
        } else {
            dns_name.split('.').next().unwrap_or(&dns_name).to_string()
        };

        let online = node
            .get("Online")
            .and_then(Value::as_bool)
            .unwrap_or(true);

        let os = node
            .get("OS")
            .and_then(Value::as_str)
            .map(ToOwned::to_owned);

        peers.push(TailnetPeer {
            id,
            host_name,
            dns_name,
            tailscale_ips: ips,
            online,
            os,
        });
    }

    let mode = infer_mesh_mode(magic_dns_suffix.as_deref(), control_url.as_deref());
    Ok(TailnetNetworkInfo {
        mode,
        magic_dns_suffix,
        control_url,
        peers,
    })
}

pub fn parse_tailscale_status_json(raw_json: &str) -> Result<Vec<TailnetPeer>, String> {
    Ok(parse_tailscale_network_info(raw_json)?.peers)
}

/// Synchronously reads `MagicDNSSuffix` from `tailscale status --json`.
/// Returns `None` if the CLI is unavailable or unconfigured.
pub fn detect_mesh_dns_suffix(tailscale_bin: Option<&str>) -> Option<String> {
    let bin = tailscale_bin
        .map(ToOwned::to_owned)
        .or_else(|| std::env::var("TAILSCALE_BIN").ok())
        .unwrap_or_else(|| "tailscale".to_string());
    let output = Command::new(bin).args(["status", "--json"]).output().ok()?;
    if !output.status.success() {
        return None;
    }
    let stdout = String::from_utf8(output.stdout).ok()?;
    parse_tailscale_network_info(&stdout)
        .ok()
        .and_then(|info| info.magic_dns_suffix)
}

/// Async version of [`detect_mesh_dns_suffix`] using `tokio::process::Command`.
#[cfg(feature = "tokio")]
pub async fn detect_mesh_dns_suffix_async(tailscale_bin: Option<&str>) -> Option<String> {
    let bin = tailscale_bin
        .map(ToOwned::to_owned)
        .or_else(|| std::env::var("TAILSCALE_BIN").ok())
        .unwrap_or_else(|| "tailscale".to_string());
    let output = tokio::process::Command::new(bin)
        .args(["status", "--json"])
        .output()
        .await
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let stdout = String::from_utf8(output.stdout).ok()?;
    parse_tailscale_network_info(&stdout)
        .ok()
        .and_then(|info| info.magic_dns_suffix)
}
