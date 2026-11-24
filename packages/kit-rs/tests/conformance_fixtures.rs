use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::Arc;

use selfstream_kit::discovery::{
    build_service_manifest, parse_service_manifest, parse_tailscale_network_info,
    parse_tailscale_status_json, validate_service_manifest, validate_service_manifest_json,
    BuildManifestInput, MeshNetworkMode, ServiceLinks, DEFAULT_LICENSE, SUITE_MANIFEST_PATH,
};
use selfstream_kit::pairing::{
    build_pairing_uri, classify_hostname, classify_route_url, compute_cert_fingerprint_sha256,
    compute_verification_code, constant_time_hex_equals, format_verification_code,
    generate_device_token, generate_nonce, generate_pair_secret, is_valid_device_token_hex,
    is_valid_nonce_hex, is_valid_secret_hex, normalize_fingerprint, parse_pairing_uri, sha256_hex,
    sort_routes_by_preference, verify_lan_certificate_fingerprint, ApproveOptions, ClaimInput,
    ClaimStatus, DeviceRole, PairedUserInfo, PairingServer, PairingServerOptions, QrPayload,
    RouteClassifyOptions, RouteKind, SlidingWindowRateLimiter, PAIRING_TEST_VECTOR_CODE,
    PAIRING_TEST_VECTOR_NONCE, PAIRING_TEST_VECTOR_SECRET,
};
use serde_json::Value;

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("suite-kit")
        .join("conformance")
        .join("fixtures")
}

fn hex_to_bytes(s: &str) -> Vec<u8> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect()
}

#[test]
fn pairing_vector_fixtures() {
    let raw = fs::read_to_string(fixtures_dir().join("pairing-vectors.json"))
        .expect("read pairing-vectors.json");
    let root: Value = serde_json::from_str(&raw).expect("parse pairing-vectors.json");

    // Mandatory vector
    assert_eq!(
        compute_verification_code(PAIRING_TEST_VECTOR_SECRET, PAIRING_TEST_VECTOR_NONCE).unwrap(),
        PAIRING_TEST_VECTOR_CODE
    );

    // verificationCodes
    for vc in root["verificationCodes"].as_array().unwrap() {
        let secret = vc["secret"].as_str().unwrap();
        let nonce = vc["nonce"].as_str().unwrap();
        let expected = vc["expectedCode"].as_str().unwrap();
        let expected_fmt = vc["expectedFormatted"].as_str().unwrap();
        let got = compute_verification_code(secret, nonce).unwrap();
        assert_eq!(got, expected, "case {}", vc["id"]);
        assert_eq!(format_verification_code(&got), expected_fmt);
    }
    assert_eq!(format_verification_code("abc"), "abc");

    // invalidVerificationInputs
    for inv in root["invalidVerificationInputs"].as_array().unwrap() {
        let secret = inv["secret"].as_str().unwrap();
        let nonce = inv["nonce"].as_str().unwrap();
        assert!(
            compute_verification_code(secret, nonce).is_err(),
            "expected error for {}",
            inv["id"]
        );
    }

    // tokenHashing
    let tok = root["tokenHashing"]["token"].as_str().unwrap();
    let expected_hash = root["tokenHashing"]["expectedSha256"].as_str().unwrap();
    assert_eq!(sha256_hex(tok), expected_hash);
    assert!(is_valid_device_token_hex(tok));

    // certFingerprint
    let der = hex_to_bytes(root["certFingerprint"]["derHex"].as_str().unwrap());
    let expected_fp = root["certFingerprint"]["expectedSha256"].as_str().unwrap();
    let colon_upper = root["certFingerprint"]["colonUpperInput"].as_str().unwrap();
    assert_eq!(compute_cert_fingerprint_sha256(&der), expected_fp);
    assert_eq!(normalize_fingerprint(colon_upper).as_deref(), Some(expected_fp));
    assert_eq!(normalize_fingerprint("not-valid"), None);
    assert!(verify_lan_certificate_fingerprint(expected_fp, &der));
    assert!(!verify_lan_certificate_fingerprint("deadbeef", &der));
    assert!(!verify_lan_certificate_fingerprint(expected_fp, b"wrong"));

    // qrUris.valid
    for v in root["qrUris"]["valid"].as_array().unwrap() {
        let uri = v["uri"].as_str().unwrap();
        let exp = &v["expected"];
        let parsed = parse_pairing_uri(uri).unwrap_or_else(|e| panic!("{}: {e}", v["id"]));
        assert_eq!(parsed.scheme, exp["scheme"].as_str().unwrap());
        assert_eq!(parsed.version as u64, exp["version"].as_u64().unwrap());
        assert_eq!(parsed.name, exp["name"].as_str().unwrap());
        assert_eq!(parsed.pair, exp["pair"].as_str().unwrap());
        let exp_urls: Vec<String> = exp["urls"]
            .as_array()
            .unwrap()
            .iter()
            .map(|u| u.as_str().unwrap().to_string())
            .collect();
        assert_eq!(parsed.urls, exp_urls);
        assert_eq!(parsed.fp.as_deref(), exp.get("fp").and_then(Value::as_str));

        // Round-trip
        let rebuilt = build_pairing_uri(&parsed).expect("build_pairing_uri round-trip");
        let reparsed = parse_pairing_uri(&rebuilt).expect("reparse");
        assert_eq!(reparsed, parsed);
    }

    // qrUris.invalid
    for inv in root["qrUris"]["invalid"].as_array().unwrap() {
        let uri = inv["uri"].as_str().unwrap();
        assert!(
            parse_pairing_uri(uri).is_err(),
            "expected invalid QR for {} ({})",
            inv["id"],
            inv["reason"]
        );
    }

    // tlsRoutes
    for tr in root["tlsRoutes"].as_array().unwrap() {
        let url = tr["url"].as_str().unwrap();
        let opts = RouteClassifyOptions {
            mesh_dns_suffix: tr
                .get("meshDnsSuffix")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
        };
        let got = classify_route_url(url, &opts).unwrap_or_else(|e| panic!("{url}: {e}"));
        assert_eq!(got.kind.as_str(), tr["expectedKind"].as_str().unwrap(), "{url}");
        assert_eq!(
            got.policy.as_str(),
            tr["expectedPolicy"].as_str().unwrap(),
            "{url}"
        );
        assert_eq!(
            got.requires_fingerprint,
            tr["requiresFingerprint"].as_bool().unwrap(),
            "{url}"
        );
        assert_eq!(
            got.priority as u64,
            tr["priority"].as_u64().unwrap(),
            "{url}"
        );
    }

    // tailscaleStatus
    for (name, tc) in root["tailscaleStatus"].as_object().unwrap() {
        let input_str = serde_json::to_string(&tc["input"]).unwrap();
        let info = parse_tailscale_network_info(&input_str).unwrap();
        assert_eq!(info.mode.as_str(), tc["expected"]["mode"].as_str().unwrap(), "{name}");
        assert_eq!(
            info.magic_dns_suffix.as_deref(),
            tc["expected"]["magicDnsSuffix"].as_str(),
            "{name}"
        );
        let got_dns: Vec<&str> = info.peers.iter().map(|p| p.dns_name.as_str()).collect();
        let exp_dns: Vec<&str> = tc["expected"]["peerDnsNames"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v.as_str().unwrap())
            .collect();
        assert_eq!(got_dns, exp_dns, "{name}");

        let peers_only = parse_tailscale_status_json(&input_str).unwrap();
        assert_eq!(peers_only.len(), exp_dns.len());
    }
}

#[test]
fn manifest_vector_fixtures() {
    let raw = fs::read_to_string(fixtures_dir().join("manifest-vectors.json"))
        .expect("read manifest-vectors.json");
    let root: Value = serde_json::from_str(&raw).expect("parse manifest-vectors.json");

    assert_eq!(root["manifestPath"].as_str().unwrap(), SUITE_MANIFEST_PATH);

    for tc in root["valid"].as_array().unwrap() {
        let res = validate_service_manifest(&tc["manifest"]);
        assert!(res.valid, "valid case {} failed: {:?}", tc["id"], res.errors);
        let s = serde_json::to_string(&tc["manifest"]).unwrap();
        assert!(validate_service_manifest_json(&s).valid);
        assert!(parse_service_manifest(&s).is_ok());
    }

    for tc in root["invalid"].as_array().unwrap() {
        let res = validate_service_manifest(&tc["manifest"]);
        assert!(
            !res.valid,
            "invalid case {} ({}) unexpectedly passed",
            tc["id"],
            tc["reason"]
        );
        let s = serde_json::to_string(&tc["manifest"]).unwrap();
        assert!(parse_service_manifest(&s).is_err());
    }
}

#[test]
fn pairing_and_discovery_edge_cases() {
    assert!(is_valid_secret_hex(&generate_pair_secret()));
    assert!(is_valid_nonce_hex(&generate_nonce()));
    assert!(is_valid_device_token_hex(&generate_device_token()));
    assert!(!constant_time_hex_equals("abc", "abcd"));

    let sec = generate_pair_secret();
    assert!(build_pairing_uri(&QrPayload {
        scheme: "123bad".into(),
        version: 2,
        name: "Lab".into(),
        pair: sec.clone(),
        urls: vec!["https://lab.ts.net".into()],
        fp: None,
    })
    .is_err());
    assert!(build_pairing_uri(&QrPayload {
        scheme: "fototeca".into(),
        version: 2,
        name: "Lab".into(),
        pair: sec.clone(),
        urls: vec!["https://user:pass@lab.ts.net".into()],
        fp: None,
    })
    .is_err());
    assert!(build_pairing_uri(&QrPayload {
        scheme: "fototeca".into(),
        version: 2,
        name: "Lab".into(),
        pair: sec.clone(),
        urls: vec!["https://lab.ts.net?token=leak".into()],
        fp: None,
    })
    .is_err());

    let sorted = sort_routes_by_preference(
        &[
            "https://public.example.org".into(),
            "https://192.168.1.50:8480".into(),
            "https://homelab.mesh.example.com:8480".into(),
            "https://homelab.example.ts.net:8480".into(),
        ],
        &RouteClassifyOptions {
            mesh_dns_suffix: Some(".mesh.example.com.".into()),
        },
    )
    .unwrap();
    assert_eq!(sorted[0].kind, RouteKind::MeshCustom);
    assert_eq!(sorted[1].kind, RouteKind::Tailscale);
    assert_eq!(sorted[2].kind, RouteKind::LanRfc1918);
    assert_eq!(sorted[3].kind, RouteKind::Public);

    assert_eq!(
        classify_hostname("[fe80::1%en0]", &RouteClassifyOptions::default()).unwrap(),
        RouteKind::LanLinkLocal
    );
    assert_eq!(
        classify_hostname("2001:db8::1", &RouteClassifyOptions::default()).unwrap(),
        RouteKind::Public
    );
    assert_eq!(
        classify_hostname("0.0.0.0", &RouteClassifyOptions::default()).unwrap(),
        RouteKind::Loopback
    );
    assert!(classify_hostname("   ", &RouteClassifyOptions::default()).is_err());

    // Build manifest defaults, alias resolution & deduplication
    let manifest = build_service_manifest(BuildManifestInput {
        app: "fototeca".into(),
        display_name: "Revela Photos".into(),
        version: "0.5.0".into(),
        capabilities: vec!["sync".into(), "sync".into(), " ".into()],
        min_client_version: Some("0.4.0".into()),
        links: Some(ServiceLinks {
            repository: Some("https://github.com/selfstream-hub/revela-photos".into()),
            ..Default::default()
        }),
        ..Default::default()
    })
    .unwrap();
    assert_eq!(manifest.suite, "selfstream");
    assert_eq!(manifest.app, "revela-photos");
    assert_eq!(manifest.pairing.scheme, "revela-photos://pair");
    assert_eq!(manifest.license, DEFAULT_LICENSE);
    assert_eq!(manifest.capabilities, vec!["sync"]);

    // Discontinued app rejected
    assert!(build_service_manifest(BuildManifestInput {
        app: "network-console".into(),
        display_name: "Network Console".into(),
        version: "0.5.0".into(),
        ..Default::default()
    })
    .is_err());

    let empty_ts = parse_tailscale_network_info("{}").unwrap();
    assert_eq!(empty_ts.mode, MeshNetworkMode::Unknown);
}

#[test]
fn pairing_server_lifecycle_and_json_persistence() {
    let clock_ms = Arc::new(AtomicI64::new(1_795_532_400_000));
    let clock_clone = Arc::clone(&clock_ms);
    let clock = Arc::new(move || clock_clone.load(Ordering::SeqCst));

    let tmp_dir = std::env::temp_dir().join(format!(
        "selfstream-kit-rs-test-{}",
        generate_nonce()
    ));
    let devices_file = tmp_dir.join("nested").join("devices.json");

    let srv = PairingServer::new(PairingServerOptions {
        devices_file: Some(devices_file.clone()),
        now: Some(clock.clone()),
        secret_ttl_ms: Some(10 * 60_000),
        request_ttl_ms: Some(2 * 60_000),
        max_claims_per_secret: Some(2),
        token_redelivery_ms: Some(60_000),
        ..Default::default()
    })
    .unwrap();

    // Claim before secret -> 404
    let err = srv
        .claim(ClaimInput {
            secret: Some(PAIRING_TEST_VECTOR_SECRET.into()),
            nonce: Some(PAIRING_TEST_VECTOR_NONCE.into()),
            ..Default::default()
        })
        .unwrap_err();
    assert_eq!(err.status, 404);
    assert_eq!(err.code, "unknown_secret");

    // Create secret, make 2 claims, 3rd returns 429
    let sec = srv.create_secret();
    let c1 = srv
        .claim(ClaimInput {
            secret: Some(sec.secret.clone()),
            device: Some("Galaxy\u{0000} S24+".into()),
            platform: Some("android".into()),
            nonce: Some("0123456789abcdef".into()),
        })
        .unwrap();
    let c2 = srv
        .claim(ClaimInput {
            secret: Some(sec.secret.clone()),
            device: Some("iPad".into()),
            platform: None,
            nonce: Some("fedcba9876543210".into()),
        })
        .unwrap();
    let err_max = srv
        .claim(ClaimInput {
            secret: Some(sec.secret.clone()),
            nonce: Some("1111222233334444".into()),
            ..Default::default()
        })
        .unwrap_err();
    assert_eq!(err_max.status, 429);
    assert_eq!(err_max.code, "too_many_claims");

    let pending = srv.pending();
    assert_eq!(pending.len(), 2);
    assert_eq!(pending[0].device, "Galaxy S24+");

    // Approve c1 -> owner; auto-denies c2 & marks secret used
    let dev = srv
        .approve(
            &c1.request_id,
            ApproveOptions {
                role: Some(DeviceRole::Owner),
                user: Some(PairedUserInfo {
                    id: Some("u1".into()),
                    username: Some("diego".into()),
                    display_name: None,
                    scopes: Some(vec!["all".into()]),
                }),
            },
        )
        .unwrap();
    assert_eq!(dev.role, DeviceRole::Owner);

    assert_eq!(
        srv.poll(&c2.request_id, &sec.secret).unwrap().status,
        ClaimStatus::Denied
    );

    // Reusing secret -> 410 secret_used
    let err_used = srv
        .claim(ClaimInput {
            secret: Some(sec.secret.clone()),
            nonce: Some("1111222233334444".into()),
            ..Default::default()
        })
        .unwrap_err();
    assert_eq!(err_used.status, 410);
    assert_eq!(err_used.code, "secret_used");

    // Poll returns token & supports redelivery within 60s
    let p1 = srv.poll(&c1.request_id, &sec.secret).unwrap();
    assert_eq!(p1.status, ClaimStatus::Approved);
    let token = p1.token.clone().expect("token delivered");
    assert!(is_valid_device_token_hex(&token));

    clock_ms.fetch_add(30_000, Ordering::SeqCst);
    let p2 = srv.poll(&c1.request_id, &sec.secret).unwrap();
    assert_eq!(p2.token.as_deref(), Some(token.as_str()));

    // Ack wipes token
    srv.ack(&c1.request_id, &sec.secret).unwrap();
    let p3 = srv.poll(&c1.request_id, &sec.secret).unwrap();
    assert!(p3.token.is_none());
    assert_eq!(p3.device_id.as_deref(), Some(dev.id.as_str()));

    // Verify 0600 file permissions and zero plaintext token leakage
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = fs::metadata(&devices_file).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
    }
    let raw_file = fs::read_to_string(&devices_file).unwrap();
    assert!(!raw_file.contains(&token));
    assert!(raw_file.contains(&sha256_hex(&token)));

    // Reload from disk
    let srv2 = PairingServer::new(PairingServerOptions {
        devices_file: Some(devices_file.clone()),
        now: Some(clock),
        ..Default::default()
    })
    .unwrap();
    assert_eq!(srv2.devices().len(), 1);
    let authed = srv2.authenticate_token(&token).expect("auth after reload");
    assert_eq!(authed.id, dev.id);
    assert!(srv2.authenticate_token("wrong").is_none());

    // Advance clock > 5m to refresh lastSeenAt
    clock_ms.fetch_add(6 * 60_000, Ordering::SeqCst);
    let authed2 = srv2.authenticate_token(&token).unwrap();
    assert!(authed2.last_seen_at.is_some());

    // Revoke
    assert!(!srv2.revoke("missing").unwrap());
    assert!(srv2.revoke(&dev.id).unwrap());
    assert!(srv2.authenticate_token(&token).is_none());

    let _ = fs::remove_dir_all(&tmp_dir);
}

#[test]
fn rate_limiter_window() {
    let clock_ms = Arc::new(AtomicI64::new(1_000_000));
    let c = Arc::clone(&clock_ms);
    let lim = SlidingWindowRateLimiter::new(2, 60_000, Some(Arc::new(move || c.load(Ordering::SeqCst))));
    assert!(lim.allow("10.0.0.1"));
    assert!(lim.allow("10.0.0.1"));
    assert!(!lim.allow("10.0.0.1"));
    assert!(lim.allow("10.0.0.2"));
    clock_ms.fetch_add(61_000, Ordering::SeqCst);
    assert!(lim.allow("10.0.0.1"));
}
