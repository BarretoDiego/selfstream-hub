import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  formatConformanceReport,
  runConformanceSuite,
} from "../conformance/index.ts";
import {
  classifyRouteUrl,
  computeCertFingerprintSha256,
  computeVerificationCode,
  createSuiteHttpHandler,
  formatVerificationCode,
  normalizeFingerprint,
  PairingV2Server,
  parsePairingUri,
  parseTailscaleNetworkInfo,
  sha256Hex,
  validateServiceManifest,
} from "../src/index.ts";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KIT_ROOT = path.resolve(__dirname, "..");
const SUITE_ROOT = path.resolve(KIT_ROOT, "../..");
const CLI_PATH = path.join(KIT_ROOT, "bin", "suite-conformance.mjs");

test("Language-neutral pairing-vectors.json matches canonical TypeScript implementation", () => {
  const vectors = JSON.parse(
    readFileSync(path.join(KIT_ROOT, "conformance/fixtures/pairing-vectors.json"), "utf8"),
  );

  // 1. Verification codes (including mandatory 625877 and leading-zero padding)
  assert.ok(vectors.verificationCodes.length >= 4);
  for (const v of vectors.verificationCodes) {
    const code = computeVerificationCode(v.secret, v.nonce);
    assert.equal(code, v.expectedCode, `vector ${v.id}`);
    assert.equal(formatVerificationCode(code), v.expectedFormatted, `formatted ${v.id}`);
  }

  for (const bad of vectors.invalidVerificationInputs) {
    assert.throws(() => computeVerificationCode(bad.secret, bad.nonce), `invalid ${bad.id}`);
  }

  // 2. Token SHA-256 hashing
  assert.equal(sha256Hex(vectors.tokenHashing.token), vectors.tokenHashing.expectedSha256);

  // 3. Leaf certificate fingerprint
  const derFromHex = Buffer.from(vectors.certFingerprint.derHex, "hex");
  const derFromB64 = Buffer.from(vectors.certFingerprint.derBase64, "base64");
  assert.deepEqual(derFromHex, derFromB64);
  assert.equal(computeCertFingerprintSha256(derFromHex), vectors.certFingerprint.expectedSha256);
  assert.equal(
    normalizeFingerprint(vectors.certFingerprint.colonUpperInput),
    vectors.certFingerprint.expectedSha256,
  );

  // 4. QR URIs valid & invalid
  for (const item of vectors.qrUris.valid) {
    const parsed = parsePairingUri(item.uri);
    assert.equal(parsed.scheme, item.expected.scheme, item.id);
    assert.equal(parsed.version, item.expected.version, item.id);
    assert.equal(parsed.name, item.expected.name, item.id);
    assert.equal(parsed.pair, item.expected.pair, item.id);
    assert.deepEqual(parsed.urls, item.expected.urls, item.id);
    assert.equal(parsed.fp, item.expected.fp, item.id);
  }
  for (const item of vectors.qrUris.invalid) {
    assert.throws(() => parsePairingUri(item.uri), `should reject ${item.id}`);
  }

  // 5. TLS route classification table
  for (const route of vectors.tlsRoutes) {
    const classified = classifyRouteUrl(route.url, { meshDnsSuffix: route.meshDnsSuffix });
    assert.equal(classified.kind, route.expectedKind, route.url);
    assert.equal(classified.policy, route.expectedPolicy, route.url);
    assert.equal(classified.requiresFingerprint, route.requiresFingerprint, route.url);
    assert.equal(classified.priority, route.priority, route.url);
  }

  // 6. Tailscale & Headscale status JSON parsing
  for (const key of ["tailscaleEasy", "headscaleSelfHosted"] as const) {
    const tc = vectors.tailscaleStatus[key];
    const info = parseTailscaleNetworkInfo(JSON.stringify(tc.input));
    assert.equal(info.mode, tc.expected.mode, key);
    assert.equal(info.magicDnsSuffix, tc.expected.magicDnsSuffix, key);
    assert.deepEqual(
      info.peers.map((p) => p.dnsName),
      tc.expected.peerDnsNames,
      key,
    );
  }
});

test("Language-neutral manifest-vectors.json matches validateServiceManifest", () => {
  const vectors = JSON.parse(
    readFileSync(path.join(KIT_ROOT, "conformance/fixtures/manifest-vectors.json"), "utf8"),
  );

  for (const item of vectors.valid) {
    const res = validateServiceManifest(item.manifest);
    assert.equal(res.valid, true, `${item.id}: ${res.errors.join("; ")}`);
  }
  for (const item of vectors.invalid) {
    const res = validateServiceManifest(item.manifest);
    assert.equal(res.valid, false, `expected invalid for ${item.id}`);
    assert.ok(res.errors.length > 0, item.id);
  }
});

test("runConformanceSuite and CLI pass against compliant server (basic & --demo, human & --json)", async () => {
  const pairing = new PairingV2Server();
  const handler = createSuiteHttpHandler({
    pairing,
    serverName: "ConformanceLab",
    manifest: {
      app: "revela-photos",
      displayName: "Revela Photos",
      version: "0.2.0",
      capabilities: ["sync", "friend-sharing"],
    },
    qr: {
      urls: ["https://homelab.mesh.example.com:8480"],
    },
  });

  const server = http.createServer(async (req, res) => {
    if (!(await handler(req, res))) {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // Programmatic basic check
    const basic = await runConformanceSuite({ url: baseUrl, expectedApp: "revela-photos" });
    assert.equal(basic.ok, true, JSON.stringify(basic.checks, null, 2));
    assert.equal(basic.summary.total, 4);

    // Programmatic DEMO_MODE check
    const demoReport = await runConformanceSuite({
      url: baseUrl,
      demo: true,
      expectedApp: "revela-photos",
    });
    assert.equal(demoReport.ok, true, JSON.stringify(demoReport.checks, null, 2));
    assert.equal(demoReport.summary.total, 13);
    const formatted = formatConformanceReport(demoReport);
    assert.match(formatted, /Result: PASS/);
    assert.match(formatted, /Revela Photos/);

    // CLI execution: human output + --demo
    const cliHuman = await execFileAsync(process.execPath, [CLI_PATH, "--url", baseUrl, "--demo"]);
    assert.match(cliHuman.stdout, /Result: PASS \(13\/13 checks passed/);

    // CLI execution: --json + --demo
    const cliJson = await execFileAsync(process.execPath, [
      CLI_PATH,
      "--url",
      baseUrl,
      "--demo",
      "--json",
    ]);
    const parsedCli = JSON.parse(cliJson.stdout);
    assert.equal(parsedCli.ok, true);
    assert.equal(parsedCli.summary.passed, 13);
    assert.equal(parsedCli.manifest.app, "revela-photos");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("runConformanceSuite and CLI fail with non-zero exit code on non-compliant server or bad args", async () => {
  // Server with broken manifest (leaked secret), unhealthy /healthz, and missing 401 on /v1/pair
  const badServer = http.createServer((req, res) => {
    if (req.url === "/.well-known/suite-service.json") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          suite: "barreto-suite",
          schemaVersion: 1,
          app: "dita",
          displayName: "Dita",
          version: "0.1.0",
          pairing: { version: 2, scheme: "dita://pair", claimPath: "/v1/pair/claim" },
          capabilities: ["dictation"],
          healthPath: "/healthz",
          license: "AGPL-3.0-or-later",
          apiToken: "leaked!",
        }),
      );
      return;
    }
    if (req.url === "/healthz") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false }));
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ leaked: true }));
  });
  await new Promise<void>((resolve) => badServer.listen(0, "127.0.0.1", resolve));
  const addr = badServer.address();
  assert.ok(addr && typeof addr === "object");
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const report = await runConformanceSuite({ url: baseUrl, demo: true });
    assert.equal(report.ok, false);
    assert.ok(report.summary.failed >= 3);
    assert.match(formatConformanceReport(report), /Result: FAIL/);

    // CLI returns exit code 1 on failure
    await assert.rejects(
      () => execFileAsync(process.execPath, [CLI_PATH, "--url", baseUrl, "--json"]),
      (err: unknown) => {
        const e = err as { code?: number; stdout?: string };
        assert.equal(e.code, 1);
        const parsed = JSON.parse(e.stdout ?? "{}");
        assert.equal(parsed.ok, false);
        return true;
      },
    );

    // CLI returns exit code 2 when --url is missing
    await assert.rejects(
      () => execFileAsync(process.execPath, [CLI_PATH]),
      (err: unknown) => (err as { code?: number }).code === 2,
    );

    // CLI --help returns exit code 0
    const helpOut = await execFileAsync(process.execPath, [CLI_PATH, "--help"]);
    assert.match(helpOut.stdout, /--demo/);
  } finally {
    await new Promise<void>((resolve) => badServer.close(() => resolve()));
  }
});

test("runConformanceSuite handles fallback QR (server without uri), expectedApp mismatch, and demo failure branches", async () => {
  // 1. Server that works in demo mode WITHOUT emitting `uri` in /v1/admin/pair/secret
  const pairing = new PairingV2Server();
  const handler = createSuiteHttpHandler({
    pairing,
    manifest: {
      app: "almanaque",
      displayName: "Almanaque",
      version: "0.1.0",
      capabilities: ["caldav"],
    },
  });
  const srv = http.createServer(async (req, res) => {
    if (!(await handler(req, res))) {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
  const addr = srv.address();
  assert.ok(addr && typeof addr === "object");
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const okNoUri = await runConformanceSuite({ url: baseUrl, demo: true, adminToken: "unused" });
    assert.equal(okNoUri.ok, true, JSON.stringify(okNoUri.checks, null, 2));

    const wrongApp = await runConformanceSuite({ url: baseUrl, expectedApp: "revela-photos" });
    assert.equal(wrongApp.ok, false);
    assert.ok(wrongApp.checks.some((c) => c.id === "manifest.contract" && !c.passed));
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }

  // 2. Invalid URL scheme rejected
  await assert.rejects(
    () => runConformanceSuite({ url: "ftp://example.com" }),
    /esperado http:\/\/ ou https:\/\//,
  );

  // 3. Mocked demo failures: wrong 6-digit code + secret replay accepted + token not cleared after ack
  const mockReport = await runConformanceSuite({
    url: "https://mock.example.com",
    demo: true,
    fetch: async (input, init) => {
      const url = new URL(input);
      if (url.pathname === "/.well-known/suite-service.json") {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              suite: "barreto-suite",
              schemaVersion: 1,
              app: "dita",
              displayName: "Dita",
              version: "0.1.0",
              pairing: { version: 2, scheme: "dita://pair", claimPath: "/v1/pair/claim" },
              capabilities: ["dictation"],
              healthPath: "/healthz",
              license: "AGPL-3.0-or-later",
            }),
        };
      }
      if (url.pathname === "/healthz") {
        return { ok: true, status: 200, text: async () => JSON.stringify({ status: "ok" }) };
      }
      if (url.pathname === "/v1/pair" && !init?.headers?.Authorization) {
        return { ok: false, status: 401, text: async () => "{}" };
      }
      if (url.pathname === "/v1/admin/pair/secret") {
        return {
          ok: true,
          status: 201,
          text: async () =>
            JSON.stringify({
              secret: "00112233445566778899aabbccddeeff",
              uri: "fototeca://pair?v=2&name=Wrong&pair=ffffffffffffffffffffffffffffffff&url=https%3A%2F%2Fmock.example.com",
            }),
        };
      }
      if (url.pathname === "/v1/pair/claim") {
        return {
          ok: true,
          status: 202,
          text: async () => JSON.stringify({ requestId: "r1", code: "000000" }),
        };
      }
      return { ok: false, status: 404, text: async () => "{}" };
    },
  });
  assert.equal(mockReport.ok, false);
  assert.ok(mockReport.checks.some((c) => c.id === "demo.qr.payload" && !c.passed));
  assert.ok(mockReport.checks.some((c) => c.id === "demo.claim.code" && !c.passed));
});

test("scripts/suite-audit.mjs detects personal/literal *.ts.net leaks, lists missing manifests, and fails with exit code 1", async () => {
  const auditMod = await import(path.join(SUITE_ROOT, "scripts", "suite-audit.mjs"));

  // Unit checks for personal tailnet detector
  assert.ok(auditMod.findPersonalTailnetMatches("https://homelab.sua-tailnet.ts.net:8480").length > 0);
  assert.ok(auditMod.findPersonalTailnetMatches("const host = 'box.tail9f8b2c.ts.net';").length > 0);
  assert.ok(auditMod.findPersonalTailnetMatches("const id = 'sua-tailnet';").length > 0);
  assert.equal(auditMod.findPersonalTailnetMatches("https://homelab.example.ts.net:8480").length, 0);
  assert.equal(auditMod.findPersonalTailnetMatches("https://homelab.sua-tailnet.ts.net").length, 0);
  assert.equal(
    auditMod.findPersonalTailnetMatches("const x = 'homelab.sua-tailnet.ts.net'; // suite-allow-personal").length,
    0,
  );

  // Fixture apps directory: one clean app with manifest, one dirty app without manifest
  const tmpApps = mkdtempSync(path.join(tmpdir(), "suite-audit-test-"));
  try {
    mkdirSync(path.join(tmpApps, "fototeca", "src"), { recursive: true });
    writeFileSync(
      path.join(tmpApps, "fototeca", "LICENSE"),
      "GNU AFFERO GENERAL PUBLIC LICENSE\nCopyright Diego Barreto\n",
    );
    writeFileSync(
      path.join(tmpApps, "fototeca", "src", "server.ts"),
      'export const p = "/.well-known/suite-service.json"; export const c = "/v1/pair/claim"; export const h = "X-Pair-Secret";\n',
    );

    // Discontinued network-console must be ignored even if present on disk
    mkdirSync(path.join(tmpApps, "network-console", "src"), { recursive: true });
    writeFileSync(
      path.join(tmpApps, "network-console", "src", "leak.ts"),
      'export const HOST = "homelab.sua-tailnet.ts.net";\n',
    );

    mkdirSync(path.join(tmpApps, "leaky-app", "src"), { recursive: true });
    writeFileSync(
      path.join(tmpApps, "leaky-app", "LICENSE"),
      "GNU AFFERO GENERAL PUBLIC LICENSE\nCopyright Diego Barreto\n",
    );
    writeFileSync(
      path.join(tmpApps, "leaky-app", "src", "config.ts"),
      'export const DEFAULT_HOST = "mybox.tail9f8b2c.ts.net";\n',
    );

    const report = auditMod.auditAllApps(tmpApps);
    assert.equal(report.canonicalAppsExpected, 11);
    assert.ok(report.apps.some((a: { app: string; dirName: string }) => a.app === "revela-photos" && a.dirName === "fototeca"));
    assert.equal(report.apps.some((a: { app: string }) => a.app === "network-console"), false);
    assert.deepEqual(report.missingManifestApps, ["leaky-app"]);
    assert.equal(report.appsWithPublicTailnetLeaks.length, 1);
    assert.equal(report.appsWithPublicTailnetLeaks[0].app, "leaky-app");
    assert.equal(auditMod.evaluateAuditExitCode(report), 1);
    assert.equal(auditMod.evaluateAuditExitCode(report, { noFail: true }), 0);

    const md = auditMod.renderMarkdown(report);
    assert.match(md, /Apps sem Manifesto/);
    assert.match(md, /`leaky-app`/);
    assert.match(md, /FALHA DE HIGIENE/);
  } finally {
    rmSync(tmpApps, { recursive: true, force: true });
  }
});
