pub mod manifest;
pub mod tailscale;

pub use manifest::{
    build_service_manifest, default_scheme_for_app, is_known_app_id, parse_service_manifest,
    resolve_suite_app_id, validate_service_manifest, validate_service_manifest_json,
    BuildManifestInput, ManifestValidationResult, PairingManifestInfo, ServiceLinks,
    ServiceManifest, DEFAULT_CLAIM_PATH, DEFAULT_HEALTH_PATH, DEFAULT_LICENSE, LEGACY_SUITE_NAME,
    SCHEMA_VERSION, SUITE_APP_IDS, SUITE_MANIFEST_PATH, SUITE_NAME,
};
pub use tailscale::{
    detect_mesh_dns_suffix, parse_tailscale_network_info, parse_tailscale_status_json,
    CanonicalPort, MeshNetworkMode, TailnetNetworkInfo, TailnetPeer, CANONICAL_DISCOVERY_PORTS,
};

#[cfg(feature = "tokio")]
pub use tailscale::detect_mesh_dns_suffix_async;
