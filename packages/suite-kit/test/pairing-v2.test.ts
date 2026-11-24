import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  buildPairingUri,
  classifyHostname,
  classifyRouteUrl,
  computeCertFingerprintSha256,
  computeVerificationCode,
  constantTimeHexEquals,
  createExpressPairingMiddleware,
  createPairingHttpHandler,
  createPairingRouter,
  extractBearerFromHeaders,
  extractClientIp,
  extractClientIpFromHeaders,
  formatVerificationCode,
  generateDeviceToken,
  generateNonce,
  generatePairSecret,
  isLoopbackAddress,
  isValidFingerprintHex,
  mountExpressPairingRoutes,
  normalizeFingerprint,
  PAIRING_TEST_VECTOR,
  PairingClientError,
  PairingError,
  PairingV2Client,
  PairingV2Server,
  parsePairingUri,
  registerFastifyPairingRoutes,
  sha256Hex,
  SlidingWindowRateLimiter,
  sortRoutesByPreference,
  validateRoutesTlsPolicy,
  verifyLanCertificateFingerprint,
  type ExpressLikeApp,
  type ExpressLikeRequest,
  type ExpressLikeResponse,
  type FastifyLikeInstance,
  type FastifyLikeReply,
  type FastifyLikeRequest,
} from "../pairing-v2/index.ts";

const SAMPLE_DER = Buffer.from("suite-kit-sample-leaf-cert-der-bytes");
const SAMPLE_FP = computeCertFingerprintSha256(SAMPLE_DER);

test("Pairing v2 mandatory test vector, generators, hashing, and error validation", () => {
  const code = computeVerificationCode(
    PAIRING_TEST_VECTOR.secret,
    PAIRING_TEST_VECTOR.nonce,
  );
  assert.equal(code, "625877");
  assert.equal(code, PAIRING_TEST_VECTOR.expectedCode);
  assert.equal(formatVerificationCode(code), "625 877");
  assert.equal(formatVerificationCode("abc"), "abc");

  assert.match(generatePairSecret(), /^[0-9a-f]{32}$/);
  assert.match(generateNonce(), /^[0-9a-f]{16}$/);
  assert.match(generateDeviceToken(), /^[0-9a-f]{64}$/);
  assert.equal(sha256Hex("hello").length, 64);

  assert.equal(constantTimeHexEquals("abc", "abc"), true);
  assert.equal(constantTimeHexEquals("abc", "abd"), false);
  assert.equal(constantTimeHexEquals("abc", "abcd"), false);

  assert.throws(() => computeVerificationCode("short", "0123456789abcdef"), /Invalid pair secret/);
  assert.throws(() => computeVerificationCode(PAIRING_TEST_VECTOR.secret, ""), /Invalid nonce/);
});

test("buildPairingUri and parsePairingUri round-trip and reject invalid/secret-leaking URIs", () => {
  const secret = PAIRING_TEST_VECTOR.secret;
  const uri = buildPairingUri({
    scheme: "fototeca",
    version: 2,
    name: "My HomeLab",
    pair: secret,
    urls: [
      "https://homelab.example.ts.net:8480",
      "https://192.168.1.50:8480",
    ],
    fp: SAMPLE_FP,
  });

  assert.ok(uri.startsWith("fototeca://pair?"));
  const parsed = parsePairingUri(uri);
  assert.deepEqual(parsed, {
    scheme: "fototeca",
    version: 2,
    name: "My HomeLab",
    pair: secret,
    urls: [
      "https://homelab.example.ts.net:8480",
      "https://192.168.1.50:8480",
    ],
    fp: SAMPLE_FP,
  });

  // buildPairingUri validation branches
  assert.throws(
    () =>
      buildPairingUri({
        scheme: "123bad",
        version: 2,
        name: "Lab",
        pair: secret,
        urls: ["https://homelab.example.ts.net:8480"],
      }),
    /Invalid pairing URI scheme/,
  );
  assert.throws(
    () =>
      buildPairingUri({
        scheme: "fototeca",
        version: 2,
        name: "   ",
        pair: secret,
        urls: ["https://homelab.example.ts.net:8480"],
      }),
    /non-empty server name/,
  );
  assert.throws(
    () =>
      buildPairingUri({
        scheme: "fototeca",
        version: 2,
        name: "Lab",
        pair: "bad",
        urls: ["https://homelab.example.ts.net:8480"],
      }),
    /32-hex/,
  );
  assert.throws(
    () =>
      buildPairingUri({
        scheme: "fototeca",
        version: 2,
        name: "Lab",
        pair: secret,
        urls: ["https://192.168.1.50:8480"],
      }),
    /fp/i,
  );
  assert.throws(
    () =>
      buildPairingUri({
        scheme: "fototeca",
        version: 2,
        name: "Lab",
        pair: secret,
        urls: ["https://user:pass@homelab.example.ts.net:8480"],
      }),
    /embedded credentials/i,
  );
  assert.throws(
    () =>
      buildPairingUri({
        scheme: "fototeca",
        version: 2,
        name: "Lab",
        pair: secret,
        urls: ["https://homelab.example.ts.net:8480/?token=abc"],
      }),
    /Forbidden secret parameter/i,
  );

  // parsePairingUri rejection branches
  assert.throws(() => parsePairingUri("not-a-uri"), /Malformed pairing URI/);
  assert.throws(
    () =>
      parsePairingUri(
        `fototeca://wronghost?v=2&name=Lab&pair=${secret}&url=${encodeURIComponent("https://homelab.example.ts.net:8480")}`,
      ),
    /Invalid pairing URI host/,
  );
  assert.throws(
    () =>
      parsePairingUri(
        `fototeca://user:pass@pair?v=2&name=Lab&pair=${secret}&url=${encodeURIComponent("https://homelab.example.ts.net:8480")}`,
      ),
    /Forbidden credentials/,
  );
  assert.throws(
    () =>
      parsePairingUri(
        `fototeca://pair?v=2&name=Lab&pair=${secret}&token=deadbeef&url=${encodeURIComponent("https://homelab.example.ts.net:8480")}`,
      ),
    /Forbidden secret parameter/,
  );
  assert.throws(
    () =>
      parsePairingUri(
        `fototeca://pair?v=1&name=Lab&pair=${secret}&url=${encodeURIComponent("https://homelab.example.ts.net:8480")}`,
      ),
    /Unsupported pairing version/,
  );
  assert.throws(
    () =>
      parsePairingUri(
        `fototeca://pair?v=2&name=Lab&pair=${secret}&url=${encodeURIComponent("https://192.168.0.10:8480")}`,
      ),
    /fp/i,
  );
  assert.throws(
    () =>
      parsePairingUri(
        `fototeca://pair?v=2&name=Lab&pair=${secret}&fp=short&url=${encodeURIComponent("https://192.168.0.10:8480")}`,
      ),
    /Invalid TLS fingerprint/,
  );
  assert.throws(
    () =>
      parsePairingUri(
        `fototeca://pair?v=2&name=Lab&pair=${secret}&url=${encodeURIComponent("http://homelab.example.ts.net:8480")}`,
      ),
    /malformed/i,
  );
  assert.throws(
    () =>
      parsePairingUri(
        `fototeca://pair?v=2&name=Lab&pair=tooshort&url=${encodeURIComponent("https://homelab.example.ts.net:8480")}`,
      ),
    /malformed/i,
  );
});

test("TLS route classification covers Tailscale, Headscale, public, RFC1918, mDNS, link-local, CGNAT, ULA, loopback, and IPv6 edge cases", () => {
  assert.equal(classifyHostname("node.tailnet.ts.net"), "tailscale");
  assert.equal(classifyHostname("books.example.dev"), "public");
  assert.equal(classifyHostname("0.0.0.0"), "loopback");
  assert.equal(classifyHostname("10.0.0.5"), "lan-rfc1918");
  assert.equal(classifyHostname("172.16.4.2"), "lan-rfc1918");
  assert.equal(classifyHostname("172.31.255.1"), "lan-rfc1918");
  assert.equal(classifyHostname("172.32.0.1"), "public");
  assert.equal(classifyHostname("192.168.10.20"), "lan-rfc1918");
  assert.equal(classifyHostname("169.254.1.2"), "lan-link-local");
  assert.equal(classifyHostname("100.64.0.1"), "lan-cgnat");
  assert.equal(classifyHostname("100.127.255.254"), "lan-cgnat");
  assert.equal(classifyHostname("100.128.0.1"), "public");
  assert.equal(classifyHostname("homelab.local"), "lan-mdns");
  assert.equal(classifyHostname("[fe80::1]"), "lan-link-local");
  assert.equal(classifyHostname("[fd12:3456:789a::1]"), "lan-ula");
  assert.equal(classifyHostname("[2001:db8::1]"), "public");
  assert.equal(classifyHostname("[::2]"), "public");
  assert.equal(classifyHostname("[::ffff:192.168.1.5]"), "lan-rfc1918");
  assert.equal(classifyHostname("[::ffff:c0a8:0105]"), "lan-rfc1918");
  assert.equal(classifyHostname("127.0.0.1"), "loopback");
  assert.equal(classifyHostname("::1"), "loopback");
  assert.equal(classifyHostname("::"), "loopback");
  assert.equal(classifyHostname("localhost"), "loopback");
  assert.equal(classifyHostname("app.localhost"), "loopback");
  assert.throws(() => classifyHostname("   "), /Hostname vazio/);

  const tsRoute = classifyRouteUrl("https://node.tailnet.ts.net:8480");
  assert.equal(tsRoute.policy, "system-tls");
  assert.equal(tsRoute.requiresFingerprint, false);
  assert.equal(tsRoute.port, 8480);

  const defaultPortRoute = classifyRouteUrl("https://books.example.dev/");
  assert.equal(defaultPortRoute.port, 443);
  assert.equal(defaultPortRoute.url, "https://books.example.dev");

  assert.throws(() => classifyRouteUrl("not a url"), /inválida/);
  assert.throws(() => classifyRouteUrl("http://books.example.dev"), /exige HTTPS/);

  const lanRoute = classifyRouteUrl("https://192.168.1.20:8480");
  assert.equal(lanRoute.policy, "pinned-lan-fingerprint");
  assert.equal(lanRoute.requiresFingerprint, true);

  const sorted = sortRoutesByPreference([
    "https://public.example.dev",
    "https://192.168.1.20:8480",
    "https://node.tailnet.ts.net:8480",
  ]);
  assert.deepEqual(
    sorted.map((r) => r.kind),
    ["tailscale", "lan-rfc1918", "public"],
  );

  // Headscale + Caddy com MagicDNSSuffix customizado
  const hsRoute = classifyRouteUrl("https://homelab.mesh.example.com:8480", {
    meshDnsSuffix: ".mesh.example.com.",
  });
  assert.equal(hsRoute.kind, "mesh-custom");
  assert.equal(hsRoute.policy, "system-tls");
  assert.equal(hsRoute.requiresFingerprint, false);
  assert.equal(hsRoute.priority, 1);

  assert.equal(
    classifyHostname("mesh.example.com", { meshDnsSuffix: "mesh.example.com" }),
    "mesh-custom",
  );
  assert.equal(classifyHostname("other.org", { meshDnsSuffix: "  " }), "public");

  const hsSorted = sortRoutesByPreference(
    [
      "https://192.168.1.20:8480",
      "https://homelab.mesh.example.com:8480",
      "https://fototeca.public.example.org",
    ],
    { meshDnsSuffix: "mesh.example.com" },
  );
  assert.deepEqual(
    hsSorted.map((r) => r.kind),
    ["mesh-custom", "lan-rfc1918", "public"],
  );

  assert.equal(validateRoutesTlsPolicy([]).ok, false);
  assert.equal(validateRoutesTlsPolicy(["not-a-url"]).ok, false);
  assert.equal(validateRoutesTlsPolicy(["https://fototeca.mesh.example.com"], "bad-fp").ok, false);
  assert.equal(validateRoutesTlsPolicy(["https://fototeca.mesh.example.com"]).ok, true);
  assert.equal(validateRoutesTlsPolicy(["https://node.tailnet.ts.net:8480"]).ok, true);
  assert.equal(validateRoutesTlsPolicy(["https://100.100.10.2:8480"]).ok, false);
  assert.equal(validateRoutesTlsPolicy(["https://100.100.10.2:8480"], SAMPLE_FP).ok, true);

  assert.equal(isValidFingerprintHex(SAMPLE_FP), true);
  assert.equal(isValidFingerprintHex(null), false);
  const colonFp = SAMPLE_FP.match(/.{2}/g)!.join(":").toUpperCase();
  assert.equal(normalizeFingerprint(colonFp), SAMPLE_FP);
  assert.equal(normalizeFingerprint("invalid"), null);
  assert.equal(verifyLanCertificateFingerprint(SAMPLE_FP, SAMPLE_DER), true);
  assert.equal(verifyLanCertificateFingerprint("invalid", SAMPLE_DER), false);
  assert.equal(verifyLanCertificateFingerprint(SAMPLE_FP, Buffer.from("wrong-cert")), false);
});

test("PairingV2Server covers full lifecycle, expiry, deny, redelivery window, 0600 persistence, and error cases", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "suite-kit-pair-"));
  try {
    const devicesFile = path.join(dir, "devices.json");
    let nowMs = 1_700_000_000_000;
    const server = new PairingV2Server({ devicesFile, now: () => nowMs });

    // No active secret yet -> 404
    assert.throws(
      () => server.claim({ secret: PAIRING_TEST_VECTOR.secret, device: "A", nonce: generateNonce() }),
      (e: unknown) => e instanceof PairingError && e.status === 404 && e.code === "unknown_secret",
    );
    // Invalid secret / invalid nonce -> 400
    assert.throws(
      () => server.claim({ secret: "short", nonce: generateNonce() }),
      (e: unknown) => e instanceof PairingError && e.status === 400 && e.code === "invalid_secret",
    );
    assert.throws(
      () => server.claim({ secret: PAIRING_TEST_VECTOR.secret, nonce: "short" }),
      (e: unknown) => e instanceof PairingError && e.status === 400 && e.code === "invalid_nonce",
    );

    // Expired secret -> 410
    const { secret: expSecret } = server.createSecret();
    const expClaim = server.claim({ secret: expSecret, device: "\x00  ", nonce: generateNonce() });
    assert.equal(server.pending()[0].device, "Dispositivo");
    nowMs += 11 * 60_000;
    assert.throws(
      () => server.claim({ secret: expSecret, device: "Late", nonce: generateNonce() }),
      (e: unknown) => e instanceof PairingError && e.status === 410 && e.code === "secret_expired",
    );
    // Old expired request was swept away
    assert.throws(
      () => server.poll(expClaim.requestId, expSecret),
      (e: unknown) => e instanceof PairingError && e.status === 404,
    );

    // Creating a new secret expires any pending claims from previous secret
    const { secret: sPrev } = server.createSecret();
    const prevClaim = server.claim({ secret: sPrev, device: "Old", nonce: generateNonce() });
    const { secret } = server.createSecret();
    assert.equal(server.poll(prevClaim.requestId, sPrev).status, "expired");
    assert.match(secret, /^[0-9a-f]{32}$/);

    // 5 claims allowed, 6th blocked with 429
    const claims = Array.from({ length: 5 }, (_, idx) =>
      server.claim({
        secret,
        device: `Device ${idx + 1}`,
        platform: idx === 0 ? "android" : undefined,
        nonce: generateNonce(),
      }),
    );
    assert.throws(
      () => server.claim({ secret, device: "Device 6", nonce: generateNonce() }),
      (err: unknown) => err instanceof PairingError && err.status === 429 && err.code === "too_many_claims",
    );

    // Deny one claim explicitly; denying again throws 409; unknown throws 404
    server.deny(claims[4].requestId);
    assert.equal(server.poll(claims[4].requestId, secret).status, "denied");
    assert.throws(
      () => server.deny(claims[4].requestId),
      (e: unknown) => e instanceof PairingError && e.status === 409 && e.code === "request_closed",
    );
    assert.throws(
      () => server.deny("0".repeat(32)),
      (e: unknown) => e instanceof PairingError && e.status === 404 && e.code === "unknown_request",
    );

    // Approve first as friend -> denies siblings & marks secret used
    const approvedDevice = server.approve(claims[0].requestId, {
      role: "friend",
      user: { id: "u-friend", displayName: "Amigo", scopes: ["album:viagem"] },
    });
    assert.equal(approvedDevice.role, "friend");
    assert.equal(approvedDevice.user?.displayName, "Amigo");
    assert.equal(server.devices().length, 1);

    assert.equal(server.poll(claims[1].requestId, secret).status, "denied");
    assert.throws(
      () => server.claim({ secret, device: "Late", nonce: generateNonce() }),
      (err: unknown) => err instanceof PairingError && err.status === 410 && err.code === "secret_used",
    );

    // Poll wrong secret / ack wrong secret -> 404
    assert.throws(
      () => server.poll(claims[0].requestId, "f".repeat(32)),
      (e: unknown) => e instanceof PairingError && e.status === 404,
    );
    assert.throws(
      () => server.ack(claims[0].requestId, "f".repeat(32)),
      (e: unknown) => e instanceof PairingError && e.status === 404,
    );

    // Redelivery window 60s
    const firstPoll = server.poll(claims[0].requestId, secret);
    assert.equal(firstPoll.status, "approved");
    const issuedToken = firstPoll.token ?? "";
    assert.match(issuedToken, /^[0-9a-f]{64}$/);
    nowMs += 30_000;
    assert.equal(server.poll(claims[0].requestId, secret).token, issuedToken);

    // Test redelivery expiry on a second secret/device
    const { secret: s2 } = server.createSecret();
    const c2 = server.claim({ secret: s2, device: "ExpireRedeliv", nonce: generateNonce() });
    const d2 = server.approve(c2.requestId);
    assert.equal(d2.role, "owner");
    const p2a = server.poll(c2.requestId, s2);
    assert.ok(p2a.token);
    nowMs += 61_000;
    const p2b = server.poll(c2.requestId, s2);
    assert.equal(p2b.status, "approved");
    assert.equal(p2b.token, undefined);

    // Ack clears in-memory copy
    server.ack(claims[0].requestId, secret);
    const afterAck = server.poll(claims[0].requestId, secret);
    assert.equal(afterAck.status, "approved");
    assert.equal(afterAck.token, undefined);

    // Verify 0600 file has hash only
    const rawFile = readFileSync(devicesFile, "utf8");
    assert.equal(rawFile.includes(issuedToken), false);
    assert.equal(statSync(devicesFile).mode & 0o777, 0o600);

    // Reload from disk and authenticate (also updates lastSeenAt after >5 min)
    const reloaded = new PairingV2Server({ devicesFile, now: () => nowMs });
    assert.equal(reloaded.authenticateToken(""), null);
    assert.equal(reloaded.authenticateToken("0".repeat(64)), null);
    const authed = reloaded.authenticateToken(issuedToken);
    assert.equal(authed?.id, approvedDevice.id);
    assert.equal(authed?.role, "friend");
    nowMs += 6 * 60_000;
    const authedLater = reloaded.authenticateToken(issuedToken);
    assert.ok(authedLater?.lastSeenAt);

    // Revoke returns true then false
    assert.equal(reloaded.revoke("nonexistent"), false);
    assert.equal(reloaded.revoke(approvedDevice.id), true);
    assert.equal(reloaded.authenticateToken(issuedToken), null);

    // Storage failure throws PairingError 500
    const badPath = path.join(dir, "existing-file-as-dir");
    writeFileSync(badPath, "x");
    const brokenServer = new PairingV2Server({
      devicesFile: path.join(badPath, "nested", "devices.json"),
      now: () => nowMs,
    });
    const { secret: s3 } = brokenServer.createSecret();
    const c3 = brokenServer.claim({ secret: s3, device: "FailPersist", nonce: generateNonce() });
    assert.throws(
      () => brokenServer.approve(c3.requestId),
      (e: unknown) => e instanceof PairingError && e.status === 500 && e.code === "storage_failed",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("End-to-end PairingV2Client + createPairingHttpHandler (incl. QR URI, deny, revoke, rate limit, errors)", async () => {
  let nowMs = 1_700_000_000_000;
  const pairing = new PairingV2Server({ now: () => nowMs });
  const claimLimiter = new SlidingWindowRateLimiter(3, 60_000, () => nowMs);
  const pollLimiter = new SlidingWindowRateLimiter(20, 60_000, () => nowMs);
  const handler = createPairingHttpHandler({
    pairing,
    now: () => nowMs,
    claimRateLimiter: claimLimiter,
    pollRateLimiter: pollLimiter,
    serverInfo: {
      name: "TestHomeLab",
      app: "fototeca",
      version: "0.1.0",
      capabilities: ["sync", "friend-sharing"],
    },
    qr: {
      urls: () => ["https://homelab.mesh.example.com:8480"],
    },
    isExtraAdmin: (req) => req.headers["x-extra-admin"] === "yes",
  });

  const httpServer = http.createServer(async (req, res) => {
    const handled = await handler(req, res);
    if (!handled) {
      res.writeHead(404);
      res.end("not-handled");
    }
  });

  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const address = httpServer.address();
  assert.ok(address && typeof address === "object");
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // Non-pairing route returns false -> 404 not-handled
    const otherRes = await fetch(`${baseUrl}/other`);
    assert.equal(otherRes.status, 404);
    assert.equal(await otherRes.text(), "not-handled");

    // Unknown pairing subpath -> 404 JSON
    const unknownPair = await fetch(`${baseUrl}/v1/pair/nope`);
    assert.equal(unknownPair.status, 404);

    // Invalid JSON -> 400
    const badJson = await fetch(`${baseUrl}/v1/pair/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "100.64.0.11" },
      body: "{bad",
    });
    assert.equal(badJson.status, 400);

    // Payload too large -> 413
    const tooBig = await fetch(`${baseUrl}/v1/pair/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "100.64.0.12" },
      body: "a".repeat(17 * 1024),
    });
    assert.equal(tooBig.status, 413);

    // 1. Admin creates secret + QR URI
    const secretRes = await fetch(`${baseUrl}/v1/admin/pair/secret`, { method: "POST" });
    assert.equal(secretRes.status, 201);
    const secretBody = (await secretRes.json()) as { secret: string; uri: string };
    assert.ok(secretBody.uri.startsWith("fototeca://pair?"));
    const parsedQr = parsePairingUri(secretBody.uri);
    assert.equal(parsedQr.pair, secretBody.secret);

    // 2. Client starts claim and verifies 6-digit code
    const client = new PairingV2Client({ pollIntervalMs: 5, timeoutMs: 2000 });
    const started = await client.startClaim({
      baseUrl,
      secret: secretBody.secret,
      device: "Galaxy S24+",
      platform: "android",
    });
    assert.equal(started.code, computeVerificationCode(secretBody.secret, started.nonce));

    // Second claim -> deny via HTTP
    const startedDeny = await client.startClaim({
      baseUrl,
      secret: secretBody.secret,
      device: "DeniedBox",
    });
    const denyRes = await fetch(`${baseUrl}/v1/admin/pair/deny/${startedDeny.requestId}`, {
      method: "POST",
    });
    assert.equal(denyRes.status, 200);
    await assert.rejects(
      () => client.pollUntilResolved(startedDeny),
      (e: unknown) => e instanceof PairingClientError && e.code === "denied",
    );

    // 3. Admin approves first claim
    const pendingRes = await fetch(`${baseUrl}/v1/admin/pair/pending`);
    const { pending } = (await pendingRes.json()) as { pending: Array<{ requestId: string; code: string }> };
    assert.equal(pending.length, 1);
    assert.equal(pending[0].code, started.code);

    const approveRes = await fetch(`${baseUrl}/v1/admin/pair/approve/${started.requestId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "owner", user: { id: "u1", displayName: "Owner" } }),
    });
    assert.equal(approveRes.status, 200);

    // 4. Client polls, persists token, acks, verifies GET /v1/pair
    let persistedToken = "";
    const completed = await client.pollUntilResolved(started, {
      persistToken: (tok) => {
        persistedToken = tok;
      },
    });
    assert.equal(completed.token, persistedToken);
    assert.equal(completed.role, "owner");

    const verified = await client.verify(baseUrl, completed.token);
    assert.equal(verified.app, "fototeca");
    assert.equal(verified.name, "TestHomeLab");
    assert.equal(verified.deviceId, completed.deviceId);
    assert.deepEqual(verified.capabilities, ["sync", "friend-sharing"]);

    // 5. Admin security: XFF without Bearer -> 403; with isExtraAdmin -> 200; with owner Bearer -> 200
    const spoofedAdmin = await fetch(`${baseUrl}/v1/admin/devices`, {
      headers: { "X-Forwarded-For": "100.64.0.99" },
    });
    assert.equal(spoofedAdmin.status, 403);

    const extraAdmin = await fetch(`${baseUrl}/v1/admin/devices`, {
      headers: { "X-Forwarded-For": "100.64.0.99", "x-extra-admin": "yes" },
    });
    assert.equal(extraAdmin.status, 200);

    const ownerAdmin = await fetch(`${baseUrl}/v1/admin/devices`, {
      headers: { "X-Forwarded-For": "100.64.0.99", Authorization: `Bearer ${completed.token}` },
    });
    assert.equal(ownerAdmin.status, 200);

    // 6. Revoke device -> 200, second revoke -> 404, verify with revoked token -> 401
    const revokeRes = await fetch(`${baseUrl}/v1/admin/devices/${completed.deviceId}`, {
      method: "DELETE",
    });
    assert.equal(revokeRes.status, 200);
    const revokeAgain = await fetch(`${baseUrl}/v1/admin/devices/${completed.deviceId}`, {
      method: "DELETE",
    });
    assert.equal(revokeAgain.status, 404);
    await assert.rejects(
      () => client.verify(baseUrl, completed.token),
      (e: unknown) => e instanceof PairingClientError && e.status === 401,
    );

    // 7. Rate limit on /v1/pair/claim (429 after 3 hits from same IP)
    for (let i = 0; i < 3; i += 1) {
      await fetch(`${baseUrl}/v1/pair/claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forwarded-For": "100.64.0.77" },
        body: JSON.stringify({ secret: "bad" }),
      });
    }
    const rlRes = await fetch(`${baseUrl}/v1/pair/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "100.64.0.77" },
      body: JSON.stringify({ secret: "bad" }),
    });
    assert.equal(rlRes.status, 429);
  } finally {
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  }
});

test("Framework-neutral router, Express middleware/mount, and Fastify registration adapters", async () => {
  const pairing = new PairingV2Server();
  const serverInfo = {
    name: "AdapterLab",
    app: "cinemateca",
    version: "0.2.0",
    capabilities: ["hls"],
  };

  // 1. Neutral router with poll rate limiter & internal error handling
  const zeroPollLimiter = new SlidingWindowRateLimiter(0, 60_000);
  const router = createPairingRouter({
    pairing,
    serverInfo,
    pollRateLimiter: zeroPollLimiter,
  });
  const rlPoll = await router({
    method: "GET",
    url: `/v1/pair/claim/${"a".repeat(32)}`,
    headers: {},
    remoteAddress: "127.0.0.1",
  });
  assert.equal(rlPoll?.status, 429);
  const rlAck = await router({
    method: "POST",
    url: `/v1/pair/claim/${"a".repeat(32)}/ack`,
    headers: {},
    remoteAddress: "127.0.0.1",
  });
  assert.equal(rlAck?.status, 429);

  // Buffer & string body handling + non-object JSON
  const bufRes = await router({
    method: "POST",
    url: "/v1/pair/claim",
    headers: {},
    remoteAddress: "127.0.0.1",
    body: Buffer.from(JSON.stringify([1, 2, 3])),
  });
  assert.equal(bufRes?.status, 400);

  // Unexpected internal error -> 500
  const throwingRouter = createPairingRouter({
    pairing,
    serverInfo,
    isExtraAdmin: () => {
      throw new Error("boom");
    },
  });
  const err500 = await throwingRouter({
    method: "GET",
    url: "/v1/admin/devices",
    headers: { "x-forwarded-for": "100.64.0.5" },
    remoteAddress: "127.0.0.1",
  });
  assert.equal(err500?.status, 500);
  assert.equal((err500?.body as { error: string }).error, "internal_error");

  // 2. Express middleware & mountExpressPairingRoutes
  const mw = createExpressPairingMiddleware({ pairing, serverInfo });
  let nextCalled = false;
  await mw(
    { method: "GET", url: "/unrelated", headers: {} },
    { status: () => ({ status: () => ({} as ExpressLikeResponse), json: () => {} }) as ExpressLikeResponse, json: () => {} },
    () => {
      nextCalled = true;
    },
  );
  assert.equal(nextCalled, true);

  const expressRoutes = new Map<
    string,
    (req: ExpressLikeRequest, res: ExpressLikeResponse, next: (err?: unknown) => void) => unknown
  >();
  const fakeExpress: ExpressLikeApp = {
    get: (p, h) => expressRoutes.set(`GET ${p}`, h),
    post: (p, h) => expressRoutes.set(`POST ${p}`, h),
    delete: (p, h) => expressRoutes.set(`DELETE ${p}`, h),
  };
  mountExpressPairingRoutes(fakeExpress, { pairing, serverInfo });
  assert.equal(expressRoutes.size, 10);

  let expStatus = 0;
  let expBody: unknown;
  const expHeaders: Record<string, string> = {};
  const expRes: ExpressLikeResponse = {
    status(c) {
      expStatus = c;
      return this;
    },
    setHeader(k, v) {
      expHeaders[k] = v;
    },
    json(b) {
      expBody = b;
    },
  };
  await expressRoutes.get("POST /v1/admin/pair/secret")!(
    { method: "POST", originalUrl: "/v1/admin/pair/secret", headers: {}, socket: { remoteAddress: "127.0.0.1" } },
    expRes,
    () => {},
  );
  assert.equal(expStatus, 201);
  assert.equal(expHeaders["Cache-Control"], "no-store");
  assert.match((expBody as { secret: string }).secret, /^[0-9a-f]{32}$/);

  // 3. Fastify registration adapter
  const fastifyRoutes = new Map<
    string,
    (req: FastifyLikeRequest, reply: FastifyLikeReply) => Promise<unknown> | unknown
  >();
  const fakeFastify: FastifyLikeInstance = {
    route(def) {
      fastifyRoutes.set(`${def.method} ${def.url}`, def.handler);
    },
  };
  registerFastifyPairingRoutes(fakeFastify, { pairing, serverInfo });
  assert.equal(fastifyRoutes.size, 10);

  let fStatus = 0;
  let fBody: unknown;
  const fakeReply: FastifyLikeReply = {
    code(c) {
      fStatus = c;
      return this;
    },
    headers() {
      return this;
    },
    send(payload) {
      fBody = payload;
      return payload;
    },
  };
  await fastifyRoutes.get("GET /v1/admin/devices")!(
    { method: "GET", url: "/v1/admin/devices", headers: {}, raw: { socket: { remoteAddress: "127.0.0.1" } } },
    fakeReply,
  );
  assert.equal(fStatus, 200);
  assert.deepEqual(fBody, { devices: [] });
});

test("PairingV2Client covers MITM, poll outcomes, abort, timeout, LAN pinning, and route fallback", async () => {
  // 1. MITM code mismatch
  const maliciousClient = new PairingV2Client({
    fetch: async () => ({
      ok: true,
      status: 202,
      json: async () => ({ requestId: "a".repeat(32), code: "000000", expiresInSec: 120 }),
    }),
    generateNonce: () => PAIRING_TEST_VECTOR.nonce,
  });
  await assert.rejects(
    () =>
      maliciousClient.startClaim({
        baseUrl: "https://homelab.example.ts.net:8480",
        secret: PAIRING_TEST_VECTOR.secret,
        device: "Galaxy S24+",
      }),
    (err: unknown) => err instanceof PairingClientError && err.code === "code_mismatch",
  );

  // 2. Malformed claim response & HTTP claim failure
  const badRespClient = new PairingV2Client({
    fetch: async () => ({ ok: true, status: 202, json: async () => ({ requestId: "" }) }),
  });
  await assert.rejects(
    () => badRespClient.startClaim({ baseUrl: "https://a.example", secret: PAIRING_TEST_VECTOR.secret, device: "D" }),
    (e: unknown) => e instanceof PairingClientError && e.code === "malformed_response",
  );
  const failClaimClient = new PairingV2Client({
    fetch: async () => ({ ok: false, status: 410, json: async () => ({ error: "secret_used", message: "Used" }) }),
  });
  await assert.rejects(
    () => failClaimClient.startClaim({ baseUrl: "https://a.example", secret: PAIRING_TEST_VECTOR.secret, device: "D" }),
    (e: unknown) => e instanceof PairingClientError && e.code === "secret_used" && e.status === 410,
  );

  // 3. Poll expired, token_unavailable, HTTP error, abort, timeout, ack failure
  const expiredClient = new PairingV2Client({
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ status: "expired" }) }),
  });
  await assert.rejects(
    () => expiredClient.pollUntilResolved({ baseUrl: "https://a.example", secret: PAIRING_TEST_VECTOR.secret, requestId: "r1" }),
    (e: unknown) => e instanceof PairingClientError && e.code === "expired",
  );

  const noTokClient = new PairingV2Client({
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ status: "approved" }) }),
  });
  await assert.rejects(
    () => noTokClient.pollUntilResolved({ baseUrl: "https://a.example", secret: PAIRING_TEST_VECTOR.secret, requestId: "r1" }),
    (e: unknown) => e instanceof PairingClientError && e.code === "token_unavailable",
  );

  const pollErrClient = new PairingV2Client({
    fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }),
  });
  await assert.rejects(
    () => pollErrClient.pollUntilResolved({ baseUrl: "https://a.example", secret: PAIRING_TEST_VECTOR.secret, requestId: "r1" }),
    (e: unknown) => e instanceof PairingClientError && e.code === "poll_failed",
  );

  const ackErrClient = new PairingV2Client({
    fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }),
  });
  await assert.rejects(
    () => ackErrClient.ack("https://a.example", "r1", PAIRING_TEST_VECTOR.secret),
    (e: unknown) => e instanceof PairingClientError && e.code === "ack_failed",
  );

  // Default sleep abort & timeout
  const ac = new AbortController();
  ac.abort();
  const abortClient = new PairingV2Client({
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ status: "pending" }) }),
  });
  await assert.rejects(
    () => abortClient.pollUntilResolved({ baseUrl: "https://a.example", secret: PAIRING_TEST_VECTOR.secret, requestId: "r1" }, { signal: ac.signal }),
    (e: unknown) => e instanceof PairingClientError && e.code === "aborted",
  );

  // Abort mid-sleep
  const ac2 = new AbortController();
  const midSleepClient = new PairingV2Client({
    pollIntervalMs: 500,
    timeoutMs: 2000,
    fetch: async () => {
      setTimeout(() => ac2.abort(), 10);
      return { ok: true, status: 200, json: async () => ({ status: "pending" }) };
    },
  });
  await assert.rejects(
    () => midSleepClient.pollUntilResolved({ baseUrl: "https://a.example", secret: PAIRING_TEST_VECTOR.secret, requestId: "r1" }, { signal: ac2.signal }),
    (e: unknown) => e instanceof PairingClientError && e.code === "aborted",
  );

  // Timeout
  const timeoutClient = new PairingV2Client({
    pollIntervalMs: 5,
    timeoutMs: 15,
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ status: "pending" }) }),
  });
  await assert.rejects(
    () => timeoutClient.pollUntilResolved({ baseUrl: "https://a.example", secret: PAIRING_TEST_VECTOR.secret, requestId: "r1" }),
    (e: unknown) => e instanceof PairingClientError && e.code === "timeout",
  );

  // 4. QR pairing LAN pinning requirement + multi-route fallback to pinned LAN
  const lanOnlyUri = buildPairingUri({
    scheme: "fototeca",
    version: 2,
    name: "HomeLab",
    pair: PAIRING_TEST_VECTOR.secret,
    urls: ["https://192.168.1.50:8480"],
    fp: SAMPLE_FP,
  });
  const neverFetch = async () => assert.fail("LAN pairing used the system transport");
  await assert.rejects(new PairingV2Client({ fetch: neverFetch }).pairFromQr({ uri: lanOnlyUri, device: "test" }), {
    code: "pinning_unavailable",
  });

  // Multi-route fallback: mesh unreachable -> falls back to pinned LAN and succeeds!
  const multiUri = buildPairingUri({
    scheme: "fototeca",
    version: 2,
    name: "HomeLab",
    pair: PAIRING_TEST_VECTOR.secret,
    urls: ["https://homelab.mesh.example.com:8480", "https://192.168.1.50:8480"],
    fp: SAMPLE_FP,
  });
  const token = generateDeviceToken();
  let codeSeen = "";
  let persisted = "";
  const multiClient = new PairingV2Client({
    pollIntervalMs: 1,
    sleep: async () => {},
    generateNonce: () => PAIRING_TEST_VECTOR.nonce,
    fetch: async () => {
      throw new Error("mesh unreachable");
    },
    pinnedFetch(route, fp) {
      assert.equal(route.hostname, "192.168.1.50");
      assert.equal(fp, SAMPLE_FP);
      let pollCount = 0;
      return async (url, init) => {
        assert.equal(init?.redirect, "error");
        if (url.endsWith("/v1/pair/claim")) {
          return {
            ok: true,
            status: 202,
            json: async () => ({
              requestId: "b".repeat(32),
              code: PAIRING_TEST_VECTOR.expectedCode,
              expiresInSec: 120,
            }),
          };
        }
        if (url.endsWith("/ack")) {
          return { ok: true, status: 200, json: async () => ({ ok: true }) };
        }
        if (url.includes("/v1/pair/claim/")) {
          pollCount += 1;
          if (pollCount === 1) return { ok: true, status: 200, json: async () => ({ status: "pending" }) };
          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: "approved",
              token,
              deviceId: "dev-lan-1",
              role: "owner",
              user: { id: "u1" },
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            name: "HomeLab",
            app: "fototeca",
            version: "0.1.0",
            deviceId: "dev-lan-1",
            role: "owner",
            capabilities: ["sync"],
          }),
        };
      };
    },
  });
  const done = await multiClient.pairFromQr({
    uri: multiUri,
    meshDnsSuffix: "mesh.example.com",
    device: "Phone",
    onCode: (c) => {
      codeSeen = c.code;
    },
    persistToken: (t) => {
      persisted = t;
    },
  });
  assert.equal(codeSeen, "625877");
  assert.equal(persisted, token);
  assert.equal(done.server?.app, "fototeca");

  // Fatal error on first route aborts immediately without trying second route
  const fatalClient = new PairingV2Client({
    generateNonce: () => PAIRING_TEST_VECTOR.nonce,
    fetch: async () => ({
      ok: false,
      status: 410,
      json: async () => ({ error: "secret_used", message: "Used" }),
    }),
    pinnedFetch: () => assert.fail("should not fall back after secret_used"),
  });
  await assert.rejects(
    () => fatalClient.pairFromQr({ uri: multiUri, device: "Phone" }),
    (e: unknown) => e instanceof PairingClientError && e.code === "secret_used",
  );
});

test("SlidingWindowRateLimiter, extractClientIp, extractBearerFromHeaders, and isLoopbackAddress", () => {
  let nowMs = 1_000_000;
  const limiter = new SlidingWindowRateLimiter(2, 60_000, () => nowMs);
  assert.equal(limiter.allow("100.64.0.2"), true);
  assert.equal(limiter.allow("100.64.0.2"), true);
  assert.equal(limiter.allow("100.64.0.2"), false);
  nowMs += 60_001;
  assert.equal(limiter.allow("100.64.0.2"), true);

  assert.equal(isLoopbackAddress(undefined), false);
  assert.equal(isLoopbackAddress("127.0.0.1"), true);
  assert.equal(isLoopbackAddress("::1"), true);
  assert.equal(isLoopbackAddress("::ffff:127.0.0.1"), true);
  assert.equal(isLoopbackAddress("100.64.0.1"), false);

  const fakeReq = {
    socket: { remoteAddress: "127.0.0.1" },
    headers: { "x-forwarded-for": "203.0.113.10, 100.64.0.42" },
  } as unknown as http.IncomingMessage;
  assert.equal(extractClientIp(fakeReq), "100.64.0.42");

  const directReq = {
    socket: { remoteAddress: "192.168.1.50" },
    headers: { "x-forwarded-for": "1.2.3.4" },
  } as unknown as http.IncomingMessage;
  assert.equal(extractClientIp(directReq), "192.168.1.50");

  assert.equal(
    extractClientIpFromHeaders(undefined, { "X-Forwarded-For": ["10.0.0.1", "100.64.0.5"] }),
    "100.64.0.5",
  );
  assert.equal(extractBearerFromHeaders({ Authorization: "Bearer mytok123" }), "mytok123");
  assert.equal(extractBearerFromHeaders({ authorization: "Basic abc" }), null);
  assert.equal(extractBearerFromHeaders({}), null);
});
