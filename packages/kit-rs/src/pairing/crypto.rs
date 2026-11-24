use hmac::{Hmac, Mac};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use url::{form_urlencoded, Url};

use crate::pairing::tls::{
    is_valid_fingerprint_hex, validate_routes_tls_policy, RouteClassifyOptions,
};

type HmacSha256 = Hmac<Sha256>;

/// Mandatory suite-wide HMAC-SHA256 test vector (`docs/pairing-protocol.md`).
pub const PAIRING_TEST_VECTOR_SECRET: &str = "00112233445566778899aabbccddeeff";
pub const PAIRING_TEST_VECTOR_NONCE: &str = "0123456789abcdef";
pub const PAIRING_TEST_VECTOR_CODE: &str = "625877";

const FORBIDDEN_QR_PARAMS: &[&str] = &[
    "token",
    "mastertoken",
    "master_token",
    "apikey",
    "api_key",
    "password",
    "passwd",
    "authorization",
    "auth",
    "secret",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct QrPayload {
    pub scheme: String,
    pub version: u8,
    pub name: String,
    pub pair: String,
    pub urls: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fp: Option<String>,
}

fn is_hex_of_len(s: &str, expected_len: usize) -> bool {
    s.len() == expected_len && s.bytes().all(|b| b.is_ascii_hexdigit())
}

pub fn is_valid_secret_hex(s: &str) -> bool {
    is_hex_of_len(s, 32)
}

pub fn is_valid_nonce_hex(s: &str) -> bool {
    is_hex_of_len(s, 16)
}

pub fn is_valid_device_token_hex(s: &str) -> bool {
    is_hex_of_len(s, 64)
}

pub(crate) fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

pub(crate) fn hex_decode(s: &str) -> Result<Vec<u8>, String> {
    if s.len() % 2 != 0 {
        return Err("odd hex length".to_string());
    }
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len() / 2);
    for pair in bytes.chunks_exact(2) {
        let hi = from_hex_digit(pair[0]).ok_or_else(|| "invalid hex character".to_string())?;
        let lo = from_hex_digit(pair[1]).ok_or_else(|| "invalid hex character".to_string())?;
        out.push((hi << 4) | lo);
    }
    Ok(out)
}

fn from_hex_digit(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

pub(crate) fn random_hex(num_bytes: usize) -> String {
    let mut buf = vec![0u8; num_bytes];
    rand::rngs::OsRng.fill_bytes(&mut buf);
    hex_encode(&buf)
}

/// Computes lowercase SHA-256 hex digest of a UTF-8 string.
pub fn sha256_hex(value: &str) -> String {
    let digest = Sha256::digest(value.as_bytes());
    hex_encode(&digest)
}

pub fn generate_pair_secret() -> String {
    random_hex(16)
}

pub fn generate_nonce() -> String {
    random_hex(8)
}

pub fn generate_device_token() -> String {
    random_hex(32)
}

/// Computes the 6-digit Pairing v2 confirmation code:
/// `uint32_be(HMAC_SHA256(key = hex_decode(secret), msg = utf8(nonce))[0..4]) % 1_000_000`
/// zero-padded to 6 digits.
pub fn compute_verification_code(secret_hex: &str, nonce: &str) -> Result<String, String> {
    if !is_valid_secret_hex(secret_hex) {
        return Err("Invalid pair secret: expected 32 hex chars".to_string());
    }
    if nonce.is_empty() {
        return Err("Invalid nonce: expected non-empty string".to_string());
    }
    let key = hex_decode(secret_hex)?;
    let mut mac = HmacSha256::new_from_slice(&key).map_err(|e| e.to_string())?;
    mac.update(nonce.as_bytes());
    let digest = mac.finalize().into_bytes();
    let num = u32::from_be_bytes([digest[0], digest[1], digest[2], digest[3]]) % 1_000_000;
    Ok(format!("{num:06}"))
}

/// Formats a 6-digit code for human readability (`"625877"` -> `"625 877"`).
pub fn format_verification_code(code: &str) -> String {
    if code.len() == 6 && code.bytes().all(|b| b.is_ascii_digit()) {
        format!("{} {}", &code[..3], &code[3..])
    } else {
        code.to_string()
    }
}

/// Constant-time comparison for equal-length hex strings.
pub fn constant_time_hex_equals(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    bool::from(ab.ct_eq(bb))
}

fn is_valid_uri_scheme(scheme: &str) -> bool {
    let mut bytes = scheme.bytes();
    match bytes.next() {
        Some(b) if b.is_ascii_alphabetic() => {}
        _ => return false,
    }
    bytes.all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'.' | b'-'))
}

fn is_forbidden_qr_param(key: &str) -> bool {
    let lower = key.to_ascii_lowercase();
    FORBIDDEN_QR_PARAMS.contains(&lower.as_str())
}

fn assert_url_contains_no_secrets(raw_url: &str) -> Result<(), String> {
    let parsed = Url::parse(raw_url).map_err(|_| format!("Invalid pairing route URL: {raw_url}"))?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Pairing route URL must not contain embedded credentials".to_string());
    }
    for (k, _) in parsed.query_pairs() {
        if is_forbidden_qr_param(&k) {
            return Err(format!(
                "Forbidden secret parameter '{k}' in pairing route URL"
            ));
        }
    }
    Ok(())
}

/// Builds a canonical Pairing v2 QR URI without any master tokens or secrets.
pub fn build_pairing_uri(payload: &QrPayload) -> Result<String, String> {
    if !is_valid_uri_scheme(&payload.scheme) {
        return Err(format!("Invalid pairing URI scheme: {}", payload.scheme));
    }
    let name = payload.name.trim();
    if name.is_empty() {
        return Err("Pairing payload requires a non-empty server name".to_string());
    }
    if !is_valid_secret_hex(&payload.pair) {
        return Err("Pairing payload requires a 32-hex ephemeral secret".to_string());
    }
    let normalized_fp = payload
        .fp
        .as_deref()
        .map(|f| f.trim().to_ascii_lowercase())
        .filter(|f| !f.is_empty());

    validate_routes_tls_policy(
        &payload.urls,
        normalized_fp.as_deref(),
        &RouteClassifyOptions::default(),
    )?;
    for u in &payload.urls {
        assert_url_contains_no_secrets(u)?;
    }

    let mut serializer = form_urlencoded::Serializer::new(String::new());
    serializer.append_pair("v", "2");
    serializer.append_pair("name", name);
    serializer.append_pair("pair", &payload.pair.to_ascii_lowercase());
    for u in &payload.urls {
        serializer.append_pair("url", u);
    }
    if let Some(fp) = &normalized_fp {
        serializer.append_pair("fp", fp);
    }
    let query = serializer.finish();
    Ok(format!(
        "{}://pair?{query}",
        payload.scheme.to_ascii_lowercase()
    ))
}

/// Parses and validates a Pairing v2 QR URI, rejecting embedded secrets and invalid TLS policy.
pub fn parse_pairing_uri(raw_uri: &str) -> Result<QrPayload, String> {
    let parsed = Url::parse(raw_uri).map_err(|_| "Malformed pairing URI".to_string())?;
    if parsed.host_str().map(|h| h.to_ascii_lowercase()).as_deref() != Some("pair") {
        return Err("Invalid pairing URI host".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Forbidden credentials in pairing URI".to_string());
    }

    let mut version: Option<String> = None;
    let mut name: Option<String> = None;
    let mut pair: Option<String> = None;
    let mut raw_urls: Vec<String> = Vec::new();
    let mut fp: Option<String> = None;

    for (k, v) in parsed.query_pairs() {
        if is_forbidden_qr_param(&k) {
            return Err(format!(
                "Forbidden secret parameter '{k}' in pairing URI (never embed master tokens in QR)"
            ));
        }
        match k.as_ref() {
            "v" if version.is_none() => version = Some(v.into_owned()),
            "name" if name.is_none() => name = Some(v.into_owned()),
            "pair" if pair.is_none() => pair = Some(v.into_owned()),
            "url" => raw_urls.push(v.into_owned()),
            "fp" if fp.is_none() => fp = Some(v.into_owned()),
            _ => {}
        }
    }

    if version.as_deref() != Some("2") {
        return Err(format!("Unsupported pairing version: {:?}", version));
    }

    let name = name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let pair = pair
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_ascii_lowercase());
    let urls: Vec<String> = raw_urls
        .iter()
        .filter(|u| u.starts_with("https://"))
        .cloned()
        .collect();
    let fp = fp
        .as_deref()
        .map(|f| f.trim().to_ascii_lowercase())
        .filter(|f| !f.is_empty());

    let (Some(name), Some(pair)) = (name, pair) else {
        return Err("Incomplete or malformed pairing URI".to_string());
    };
    if !is_valid_secret_hex(&pair) || urls.is_empty() || urls.len() != raw_urls.len() {
        return Err("Incomplete or malformed pairing URI".to_string());
    }
    if let Some(ref fp_val) = fp {
        if !is_valid_fingerprint_hex(fp_val) {
            return Err("Invalid TLS fingerprint (fp) in pairing URI".to_string());
        }
    }

    validate_routes_tls_policy(&urls, fp.as_deref(), &RouteClassifyOptions::default())?;
    for u in &urls {
        assert_url_contains_no_secrets(u)?;
    }

    Ok(QrPayload {
        scheme: parsed.scheme().to_ascii_lowercase(),
        version: 2,
        name,
        pair,
        urls,
        fp,
    })
}
