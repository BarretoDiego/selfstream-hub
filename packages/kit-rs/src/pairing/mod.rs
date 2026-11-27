#[cfg(feature = "client")]
pub mod client;
pub mod crypto;
pub mod ratelimit;
pub mod server;
pub mod store;
pub mod tls;

pub use crypto::{
    build_pairing_uri, compute_verification_code, constant_time_hex_equals,
    format_verification_code, generate_device_token, generate_nonce, generate_pair_secret,
    is_valid_device_token_hex, is_valid_nonce_hex, is_valid_secret_hex, parse_pairing_uri,
    sha256_hex, QrPayload, PAIRING_TEST_VECTOR_CODE, PAIRING_TEST_VECTOR_NONCE,
    PAIRING_TEST_VECTOR_SECRET,
};
pub use ratelimit::SlidingWindowRateLimiter;
pub use server::{
    ApproveOptions, ClaimInput, ClaimResponse, ClaimStatus, DeviceRole, PairedDevice,
    PairedUserInfo, PairingError, PairingServer, PairingServerOptions, PendingClaimView,
    PollResponse, SecretResponse, StoredDevice, DEFAULT_CLAIM_RATE_LIMIT, DEFAULT_POLL_RATE_LIMIT,
    MAX_CLAIMS_PER_SECRET, REQUEST_TTL_MS, SECRET_TTL_MS, TOKEN_REDELIVERY_MS,
};
pub use store::{DeviceStore, JsonFileStore, MemoryStore};
pub use tls::{
    classify_hostname, classify_route_url, compute_cert_fingerprint_sha256,
    is_valid_fingerprint_hex, normalize_fingerprint, sort_routes_by_preference,
    validate_routes_tls_policy, verify_lan_certificate_fingerprint, RouteClassifyOptions,
    RouteKind, RouteTlsClassification, TlsPolicy,
};

#[cfg(feature = "client")]
pub use client::{
    ensure_crypto_provider, http_client_for_route, ClientError, PairVerification, PairingClient,
    StartedClaim,
};
