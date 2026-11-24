use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use url::Url;

use crate::pairing::crypto::{constant_time_hex_equals, hex_encode};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RouteKind {
    Tailscale,
    MeshCustom,
    Public,
    #[serde(rename = "lan-rfc1918")]
    LanRfc1918,
    LanMdns,
    LanLinkLocal,
    LanCgnat,
    LanUla,
    Loopback,
}

impl RouteKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Tailscale => "tailscale",
            Self::MeshCustom => "mesh-custom",
            Self::Public => "public",
            Self::LanRfc1918 => "lan-rfc1918",
            Self::LanMdns => "lan-mdns",
            Self::LanLinkLocal => "lan-link-local",
            Self::LanCgnat => "lan-cgnat",
            Self::LanUla => "lan-ula",
            Self::Loopback => "loopback",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TlsPolicy {
    SystemTls,
    PinnedLanFingerprint,
}

impl TlsPolicy {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::SystemTls => "system-tls",
            Self::PinnedLanFingerprint => "pinned-lan-fingerprint",
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct RouteClassifyOptions {
    pub mesh_dns_suffix: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteTlsClassification {
    pub url: String,
    pub hostname: String,
    pub port: u16,
    pub kind: RouteKind,
    pub policy: TlsPolicy,
    pub requires_fingerprint: bool,
    pub priority: u8,
}

/// Checks whether `fp` is exactly 64 lowercase hexadecimal characters.
pub fn is_valid_fingerprint_hex(fp: &str) -> bool {
    fp.len() == 64 && fp.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// Strips `:`, `-`, and whitespace, lowercases, and validates 64-char hex SHA-256 fingerprint.
pub fn normalize_fingerprint(fp: &str) -> Option<String> {
    let cleaned: String = fp
        .chars()
        .filter(|c| !matches!(c, ':' | '-' | ' ' | '\t' | '\n' | '\r'))
        .map(|c| c.to_ascii_lowercase())
        .collect();
    if is_valid_fingerprint_hex(&cleaned) {
        Some(cleaned)
    } else {
        None
    }
}

/// Computes lowercase 64-hex SHA-256 fingerprint of a leaf certificate DER.
pub fn compute_cert_fingerprint_sha256(cert_der: &[u8]) -> String {
    let digest = Sha256::digest(cert_der);
    hex_encode(&digest)
}

/// Verifies a leaf certificate DER against the expected QR fingerprint in constant time.
pub fn verify_lan_certificate_fingerprint(expected_fp: &str, cert_der: &[u8]) -> bool {
    let lower = expected_fp.to_ascii_lowercase();
    if !is_valid_fingerprint_hex(&lower) {
        return false;
    }
    let actual = compute_cert_fingerprint_sha256(cert_der);
    constant_time_hex_equals(&lower, &actual)
}

fn strip_brackets(host: &str) -> &str {
    host.strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
        .unwrap_or(host)
}

fn normalize_dns_suffix(raw: Option<&str>) -> Option<String> {
    let cleaned = raw?.trim().to_ascii_lowercase();
    let trimmed = cleaned.trim_matches('.');
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn classify_ipv4(ip: Ipv4Addr) -> RouteKind {
    let [a, b, _, _] = ip.octets();
    if a == 127 || a == 0 {
        return RouteKind::Loopback;
    }
    if a == 10 {
        return RouteKind::LanRfc1918;
    }
    if a == 172 && (16..=31).contains(&b) {
        return RouteKind::LanRfc1918;
    }
    if a == 192 && b == 168 {
        return RouteKind::LanRfc1918;
    }
    if a == 169 && b == 254 {
        return RouteKind::LanLinkLocal;
    }
    if a == 100 && (64..=127).contains(&b) {
        return RouteKind::LanCgnat;
    }
    RouteKind::Public
}

fn classify_ipv6(ip: Ipv6Addr) -> RouteKind {
    if ip.is_loopback() || ip.is_unspecified() {
        return RouteKind::Loopback;
    }
    if let Some(mapped) = ip.to_ipv4_mapped() {
        return classify_ipv4(mapped);
    }
    let first = ip.segments()[0];
    // fe80::/10 => 0xfe80..=0xfebf
    if (0xfe80..=0xfebf).contains(&first) {
        return RouteKind::LanLinkLocal;
    }
    // fc00::/7 => 0xfc00..=0xfdff (ULA)
    if (0xfc00..=0xfdff).contains(&first) {
        return RouteKind::LanUla;
    }
    RouteKind::Public
}

pub fn classify_hostname(
    raw_hostname: &str,
    opts: &RouteClassifyOptions,
) -> Result<RouteKind, String> {
    let lowered = raw_hostname.trim().to_ascii_lowercase();
    let cleaned = strip_brackets(&lowered).trim_end_matches('.');
    if cleaned.is_empty() {
        return Err("Empty hostname in pairing URL".to_string());
    }
    if cleaned == "localhost" || cleaned.ends_with(".localhost") {
        return Ok(RouteKind::Loopback);
    }
    if cleaned.ends_with(".local") {
        return Ok(RouteKind::LanMdns);
    }

    let ip_candidate = cleaned.split('%').next().unwrap_or(cleaned);
    if let Ok(ip) = ip_candidate.parse::<IpAddr>() {
        return Ok(match ip {
            IpAddr::V4(v4) => classify_ipv4(v4),
            IpAddr::V6(v6) => classify_ipv6(v6),
        });
    }

    if cleaned.ends_with(".ts.net") {
        return Ok(RouteKind::Tailscale);
    }
    if let Some(suffix) = normalize_dns_suffix(opts.mesh_dns_suffix.as_deref()) {
        if cleaned == suffix || cleaned.ends_with(&format!(".{suffix}")) {
            return Ok(RouteKind::MeshCustom);
        }
    }
    Ok(RouteKind::Public)
}

fn priority_for_kind(kind: RouteKind) -> u8 {
    match kind {
        RouteKind::Tailscale | RouteKind::MeshCustom => 1,
        RouteKind::LanRfc1918
        | RouteKind::LanMdns
        | RouteKind::LanLinkLocal
        | RouteKind::LanCgnat
        | RouteKind::LanUla
        | RouteKind::Loopback => 2,
        RouteKind::Public => 3,
    }
}

pub fn classify_route_url(
    raw_url: &str,
    opts: &RouteClassifyOptions,
) -> Result<RouteTlsClassification, String> {
    let parsed = Url::parse(raw_url).map_err(|_| format!("Invalid pairing URL: {raw_url}"))?;
    if parsed.scheme() != "https" {
        return Err(format!(
            "Pairing v2 requires HTTPS (got {}: in {raw_url})",
            parsed.scheme()
        ));
    }
    let host_raw = parsed
        .host_str()
        .ok_or_else(|| format!("Missing hostname in pairing URL: {raw_url}"))?;
    let kind = classify_hostname(host_raw, opts)?;
    let requires_fingerprint = !matches!(
        kind,
        RouteKind::Tailscale | RouteKind::MeshCustom | RouteKind::Public
    );
    let policy = if requires_fingerprint {
        TlsPolicy::PinnedLanFingerprint
    } else {
        TlsPolicy::SystemTls
    };
    let port = parsed.port().unwrap_or(443);

    Ok(RouteTlsClassification {
        url: parsed.as_str().trim_end_matches('/').to_string(),
        hostname: strip_brackets(&host_raw.to_ascii_lowercase()).to_string(),
        port,
        kind,
        policy,
        requires_fingerprint,
        priority: priority_for_kind(kind),
    })
}

pub fn sort_routes_by_preference(
    urls: &[String],
    opts: &RouteClassifyOptions,
) -> Result<Vec<RouteTlsClassification>, String> {
    let mut routes = Vec::with_capacity(urls.len());
    for u in urls {
        routes.push(classify_route_url(u, opts)?);
    }
    routes.sort_by_key(|r| r.priority);
    Ok(routes)
}

pub fn validate_routes_tls_policy(
    urls: &[String],
    fp: Option<&str>,
    opts: &RouteClassifyOptions,
) -> Result<Vec<RouteTlsClassification>, String> {
    if urls.is_empty() {
        return Err("At least one HTTPS URL is required".to_string());
    }
    let mut routes = Vec::with_capacity(urls.len());
    let mut needs_fp = false;
    for u in urls {
        let c = classify_route_url(u, opts)?;
        if c.requires_fingerprint {
            needs_fp = true;
        }
        routes.push(c);
    }
    if let Some(fp_val) = fp {
        if !is_valid_fingerprint_hex(fp_val) {
            return Err(
                "TLS fingerprint (fp) must be exactly 64 lowercase hex chars without ':'".to_string(),
            );
        }
    }
    if needs_fp && fp.is_none() {
        return Err(
            "LAN/raw IP route requires fp parameter (leaf certificate SHA-256)".to_string(),
        );
    }
    Ok(routes)
}
