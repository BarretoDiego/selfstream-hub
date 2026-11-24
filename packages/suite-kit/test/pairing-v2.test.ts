import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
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
  createPairingHttpHandler,
  extractClientIp,
  formatVerificationCode,
  generateNonce,
  generatePairSecret,
  normalizeFingerprint,
  PAIRING_TEST_VECTOR,
  PairingClientError,
  PairingError,
  PairingV2Client,
  PairingV2Server,
  parsePairingUri,
  SlidingWindowRateLimiter,
  sortRoutesByPreference,
  validateRoutesTlsPolicy,
  verifyLanCertificateFingerprint,
} from "../pairing-v2/index.ts";

const SAMPLE_DER = Buffer.from("suite-kit-sample-leaf-cert-der-bytes");
const SAMPLE_FP = computeCertFingerprintSha256(SAMPLE_DER);

test("Pairing v2 mandatory test vector produces 625877", () => {
  const code = computeVerificationCode(
    PAIRING_TEST_VECTOR.secret,
    PAIRING_TEST_VECTOR.nonce,
  );
  assert.equal(code, "625877");
  assert.equal(code, PAIRING_TEST_VECTOR.expectedCode);
  assert.equal(formatVerificationCode(code), "625 877");
});

test("buildPairingUri and parsePairingUri round-trip Tailscale + LAN with fp", () => {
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
});

test("parsePairingUri rejects LAN URL without fp, non-HTTPS URLs, and invalid secrets", () => {
  assert.throws(
    () =>
      parsePairingUri(
        `fototeca://pair?v=2&name=Lab&pair=${PAIRING_TEST_VECTOR.secret}&url=${encodeURIComponent("https://192.168.0.10:8480")}`,
      ),
    /fp/i,
  );

  assert.throws(
    () =>
      parsePairingUri(
        `fototeca://pair?v=2&name=Lab&pair=${PAIRING_TEST_VECTOR.secret}&url=${encodeURIComponent("http://homelab.example.ts.net:8480")}`,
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

test("TLS route classification covers Tailscale, public, RFC1918, mDNS, link-local, CGNAT, ULA, and IPv4-mapped IPv6", () => {
  assert.equal(classifyHostname("node.tailnet.ts.net"), "tailscale");
  assert.equal(classifyHostname("books.example.dev"), "public");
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
  assert.equal(classifyHostname("[::ffff:192.168.1.5]"), "lan-rfc1918");
  assert.equal(classifyHostname("[::ffff:c0a8:0105]"), "lan-rfc1918");
  assert.equal(classifyHostname("127.0.0.1"), "loopback");
  assert.equal(classifyHostname("::1"), "loopback");

  const tsRoute = classifyRouteUrl("https://node.tailnet.ts.net:8480");
  assert.equal(tsRoute.policy, "system-tls");
  assert.equal(tsRoute.requiresFingerprint, false);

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

  // Headscale + Caddy com MagicDNSSuffix customizado (sem hardcode de *.ts.net)
  const hsRoute = classifyRouteUrl("https://homelab.mesh.example.com:8480", {
    meshDnsSuffix: "mesh.example.com",
  });
  assert.equal(hsRoute.kind, "mesh-custom");
  assert.equal(hsRoute.policy, "system-tls");
  assert.equal(hsRoute.requiresFingerprint, false);
  assert.equal(hsRoute.priority, 1);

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

  // Mesmo sem meshDnsSuffix informado, domínio Caddy HTTPS válido usa system-tls sem exigir fp
  assert.equal(
    validateRoutesTlsPolicy(["https://fototeca.mesh.example.com"]).ok,
    true,
  );

  assert.equal(
    validateRoutesTlsPolicy(["https://node.tailnet.ts.net:8480"]).ok,
    true,
  );
  assert.equal(
    validateRoutesTlsPolicy(["https://100.100.10.2:8480"]).ok,
    false,
  );
  assert.equal(
    validateRoutesTlsPolicy(["https://100.100.10.2:8480"], SAMPLE_FP).ok,
    true,
  );

  const colonFp = SAMPLE_FP.match(/.{2}/g)!.join(":").toUpperCase();
  assert.equal(normalizeFingerprint(colonFp), SAMPLE_FP);
  assert.equal(verifyLanCertificateFingerprint(SAMPLE_FP, SAMPLE_DER), true);
  assert.equal(
    verifyLanCertificateFingerprint(SAMPLE_FP, Buffer.from("wrong-cert")),
    false,
  );
});

test("PairingV2Server enforces single-use secret, max 5 claims, 60s redelivery, ack, roles, and 0600 hash-only persistence", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "suite-kit-pair-"));
  try {
    const devicesFile = path.join(dir, "devices.json");
    let nowMs = 1_700_000_000_000;
    const server = new PairingV2Server({ devicesFile, now: () => nowMs });

    const { secret } = server.createSecret();
    assert.match(secret, /^[0-9a-f]{32}$/);

    // 5 claims permitidos, 6o bloqueado com 429
    const claims = Array.from({ length: 5 }, (_, idx) =>
      server.claim({
        secret,
        device: `Device ${idx + 1}`,
        platform: "android",
        nonce: generateNonce(),
      }),
    );
    assert.throws(
      () =>
        server.claim({
          secret,
          device: "Device 6",
          nonce: generateNonce(),
        }),
      (err: unknown) => err instanceof PairingError && err.status === 429 && err.code === "too_many_claims",
    );

    // Aprovar o primeiro como friend com escopo de álbum -> nega os outros 4 e invalida o segredo
    const approvedDevice = server.approve(claims[0].requestId, {
      role: "friend",
      user: { id: "u-friend", displayName: "Amigo", scopes: ["album:viagem"] },
    });
    assert.equal(approvedDevice.role, "friend");
    assert.equal(approvedDevice.user?.displayName, "Amigo");

    assert.equal(server.poll(claims[1].requestId, secret).status, "denied");
    assert.throws(
      () => server.claim({ secret, device: "Late", nonce: generateNonce() }),
      (err: unknown) => err instanceof PairingError && err.status === 410 && err.code === "secret_used",
    );

    // Reentrega por 60s
    const firstPoll = server.poll(claims[0].requestId, secret);
    assert.equal(firstPoll.status, "approved");
    const issuedToken = firstPoll.token ?? "";
    assert.match(issuedToken, /^[0-9a-f]{64}$/);
    assert.equal(firstPoll.deviceId, approvedDevice.id);
    assert.equal(firstPoll.role, "friend");

    nowMs += 30_000;
    const secondPoll = server.poll(claims[0].requestId, secret);
    assert.equal(secondPoll.token, issuedToken);

    // Ack apaga cópia em memória
    server.ack(claims[0].requestId, secret);
    const afterAck = server.poll(claims[0].requestId, secret);
    assert.equal(afterAck.status, "approved");
    assert.equal(afterAck.token, undefined);

    // Verifica arquivo 0600 contendo apenas hash SHA-256 (nunca o token em claro)
    const rawFile = readFileSync(devicesFile, "utf8");
    assert.equal(rawFile.includes(issuedToken), false);
    assert.equal(statSync(devicesFile).mode & 0o777, 0o600);

    // Nova instância recarrega do disco e autentica corretamente
    const reloaded = new PairingV2Server({ devicesFile, now: () => nowMs });
    const authed = reloaded.authenticateToken(issuedToken);
    assert.equal(authed?.id, approvedDevice.id);
    assert.equal(authed?.role, "friend");

    // Revogação remove e invalida token
    assert.equal(reloaded.revoke(approvedDevice.id), true);
    assert.equal(reloaded.authenticateToken(issuedToken), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("End-to-end PairingV2Client + createPairingHttpHandler over local HTTP + code mismatch protection", async () => {
  const pairing = new PairingV2Server();
  const handler = createPairingHttpHandler({
    pairing,
    serverInfo: {
      name: "TestHomeLab",
      app: "fototeca",
      version: "0.1.0",
      capabilities: ["sync", "friend-sharing"],
    },
  });

  const httpServer = http.createServer(async (req, res) => {
    const handled = await handler(req, res);
    if (!handled) {
      res.writeHead(404);
      res.end();
    }
  });

  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const address = httpServer.address();
  assert.ok(address && typeof address === "object");
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Admin cria segredo
    const secretRes = await fetch(`${baseUrl}/v1/admin/pair/secret`, { method: "POST" });
    assert.equal(secretRes.status, 201);
    const { secret } = (await secretRes.json()) as { secret: string };

    // 2. Cliente inicia claim e verifica código localmente
    const client = new PairingV2Client({ pollIntervalMs: 10, timeoutMs: 2000 });
    const started = await client.startClaim({
      baseUrl,
      secret,
      device: "Galaxy S24+",
      platform: "android",
    });
    assert.equal(started.code, computeVerificationCode(secret, started.nonce));

    // 3. Admin lista pendentes e aprova
    const pendingRes = await fetch(`${baseUrl}/v1/admin/pair/pending`);
    const { pending } = (await pendingRes.json()) as { pending: Array<{ requestId: string; code: string }> };
    assert.equal(pending.length, 1);
    assert.equal(pending[0].code, started.code);

    const approveRes = await fetch(`${baseUrl}/v1/admin/pair/approve/${started.requestId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "owner" }),
    });
    assert.equal(approveRes.status, 200);

    // 4. Cliente faz polling, persiste token, chama ack e verifica GET /v1/pair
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

    // 5. Proteção MITM: cliente aborta imediatamente se servidor devolver código divergente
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
          baseUrl,
          secret: PAIRING_TEST_VECTOR.secret,
          device: "Galaxy S24+",
        }),
      (err: unknown) => err instanceof PairingClientError && err.code === "code_mismatch",
    );

    // 6. Segurança admin: X-Forwarded-For sem Bearer owner deve receber 403
    const spoofedAdmin = await fetch(`${baseUrl}/v1/admin/devices`, {
      headers: { "X-Forwarded-For": "100.64.0.99" },
    });
    assert.equal(spoofedAdmin.status, 403);

    // Mas com Bearer de owner deve passar (200)
    const ownerAdmin = await fetch(`${baseUrl}/v1/admin/devices`, {
      headers: {
        "X-Forwarded-For": "100.64.0.99",
        Authorization: `Bearer ${completed.token}`,
      },
    });
    assert.equal(ownerAdmin.status, 200);
  } finally {
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  }
});

test("SlidingWindowRateLimiter and extractClientIp respect last X-Forwarded-For hop", () => {
  let nowMs = 1_000_000;
  const limiter = new SlidingWindowRateLimiter(2, 60_000, () => nowMs);
  assert.equal(limiter.allow("100.64.0.2"), true);
  assert.equal(limiter.allow("100.64.0.2"), true);
  assert.equal(limiter.allow("100.64.0.2"), false);
  nowMs += 60_001;
  assert.equal(limiter.allow("100.64.0.2"), true);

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
});

test("QR pairing requires a pinned transport before sending the secret to LAN", async () => {
  const uri = buildPairingUri({
    scheme: "fototeca",
    version: 2,
    name: "HomeLab",
    pair: PAIRING_TEST_VECTOR.secret,
    urls: ["https://192.168.1.50:8480"],
    fp: SAMPLE_FP,
  });
  const fetch = async () => assert.fail("LAN pairing used the system transport");
  await assert.rejects(new PairingV2Client({ fetch }).pairFromQr({ uri, device: "test" }), {
    code: "pinning_unavailable",
  });

  const pinMismatch = new Error("certificate mismatch");
  const client = new PairingV2Client({
    fetch,
    pinnedFetch(route, fingerprint) {
      assert.equal(route.hostname, "192.168.1.50");
      assert.equal(fingerprint, SAMPLE_FP);
      return async (_url, init) => {
        assert.equal(init?.redirect, "error");
        throw pinMismatch;
      };
    },
  });
  await assert.rejects(client.pairFromQr({ uri, device: "test" }), pinMismatch);
});
