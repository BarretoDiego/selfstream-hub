import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import {
  buildServiceManifest,
  CANONICAL_SUITE_DISCOVERY_PORTS,
  createExpressManifestHandler,
  createManifestHttpHandler,
  createManifestRouter,
  createSuiteHttpHandler,
  createSuiteRouter,
  detectMeshDnsSuffix,
  LEGACY_SUITE_APP_ALIASES,
  mountExpressSuiteRoutes,
  PairingV2Server,
  parseTailscaleNetworkInfo,
  parseTailscaleStatusJson,
  registerFastifyManifestRoute,
  registerFastifySuiteRoutes,
  resolveSuiteAppId,
  SUITE_APP_IDS,
  SUITE_MANIFEST_PATH,
  TailnetDiscoveryClient,
  validateServiceManifest,
  type ExpressLikeApp,
  type ExpressLikeRequest,
  type ExpressLikeResponse,
  type FastifyLikeInstance,
  type FastifyLikeReply,
  type FastifyLikeRequest,
  type ManifestFastifyLikeInstance,
  type ManifestFastifyLikeReply,
} from "../src/index.ts";

test("buildServiceManifest creates a valid SelfStream Hub manifest, resolves legacy aliases, and rejects invalid/discontinued inputs", () => {
  assert.equal(SUITE_APP_IDS.includes("network-console" as never), false);
  assert.equal(SUITE_APP_IDS.length, 12); // 11 apps + portal
  assert.equal(CANONICAL_SUITE_DISCOVERY_PORTS.length, 10);
  assert.equal(resolveSuiteAppId("fototeca"), "revela-photos");
  assert.equal(resolveSuiteAppId("revela-photos"), "revela-photos");
  assert.equal(resolveSuiteAppId("nucleo"), "lobby");
  assert.equal(resolveSuiteAppId("network-console"), null);
  assert.equal(LEGACY_SUITE_APP_ALIASES.discoteca, "vitrola");

  const manifest = buildServiceManifest({
    app: "revela-photos",
    displayName: "Revela Photos",
    version: "0.1.0",
    capabilities: ["sync", "streaming-preview", "google-photos-redundancy", "friend-sharing"],
    minClientVersion: "0.1.0",
    links: {
      repository: "https://github.com/BarretoDiego/fototeca",
    },
  });

  assert.equal(manifest.suite, "selfstream");
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.pairing.version, 2);
  assert.equal(manifest.pairing.scheme, "revela-photos://pair");
  assert.equal(manifest.pairing.claimPath, "/v1/pair/claim");
  assert.equal(manifest.healthPath, "/healthz");
  assert.equal(manifest.license, "AGPL-3.0-or-later");

  const check = validateServiceManifest(manifest);
  assert.equal(check.valid, true, check.errors.join(", "));

  // Legacy read compatibility: legacy suite name and legacy app slug are accepted when reading
  const legacyValid = validateServiceManifest({
    suite: "barreto-suite",
    schemaVersion: 1,
    app: "fototeca",
    displayName: "Revela Photos",
    version: "0.1.0",
    pairing: { version: 2, scheme: "fototeca://pair", claimPath: "/v1/pair/claim" },
    capabilities: ["sync"],
    healthPath: "/healthz",
    license: "AGPL-3.0-or-later",
  });
  assert.equal(legacyValid.valid, true, legacyValid.errors.join(", "));

  // Discontinued network-console is rejected
  const discontinued = validateServiceManifest({
    suite: "selfstream",
    schemaVersion: 1,
    app: "network-console",
    displayName: "Network Console",
    version: "0.5.0",
    pairing: { version: 2, scheme: "netconsole://pair", claimPath: "/v1/pair/claim" },
    capabilities: ["diagnostics"],
    healthPath: "/healthz",
    license: "AGPL-3.0-or-later",
  });
  assert.equal(discontinued.valid, false);

  assert.throws(
    () =>
      buildServiceManifest({
        app: "revela-photos",
        displayName: "",
        version: "0.1.0",
        capabilities: ["sync"],
      }),
    /Invalid suite service manifest/,
  );
});

test("validateServiceManifest rejects every invalid schema branch and secret leak", () => {
  assert.equal(validateServiceManifest(null).valid, false);
  assert.equal(validateServiceManifest([]).valid, false);

  const missingFields = validateServiceManifest({ suite: "barreto-suite" });
  assert.equal(missingFields.valid, false);
  assert.ok(missingFields.errors.length >= 6);

  const badAll = validateServiceManifest({
    suite: "wrong",
    schemaVersion: 2,
    app: "nonexistent",
    displayName: "",
    version: "",
    pairing: { version: 1, scheme: "https://bad", claimPath: "relative", extra: true },
    capabilities: ["Bad Cap!"],
    healthPath: "relative",
    license: "",
    minClientVersion: "   ",
    links: {
      badKey: "https://example.com",
      web: 123,
      docs: "ftp://example.com",
      repository: "not-a-url",
    },
    extraTop: 1,
  });
  assert.equal(badAll.valid, false);
  assert.ok(badAll.errors.length >= 10);

  const nonObjectLinks = validateServiceManifest({
    suite: "barreto-suite",
    schemaVersion: 1,
    app: "dita",
    displayName: "Dita",
    version: "1.0.0",
    pairing: "bad",
    capabilities: "bad",
    healthPath: "/healthz",
    license: "AGPL-3.0-or-later",
    links: [],
  });
  assert.equal(nonObjectLinks.valid, false);

  const leakedSecretField = validateServiceManifest({
    suite: "barreto-suite",
    schemaVersion: 1,
    app: "biblioteca",
    displayName: "Biblioteca",
    version: "1.0.0",
    pairing: { version: 2, scheme: "biblioteca://pair", claimPath: "/v1/pair/claim" },
    capabilities: ["catalog"],
    healthPath: "/healthz",
    license: "AGPL-3.0-or-later",
    apiToken: "should-never-be-here",
  });
  assert.equal(leakedSecretField.valid, false);
  assert.ok(leakedSecretField.errors.some((e) => /sensível|desconhecido/i.test(e)));

  const leakedTokenInValue = validateServiceManifest({
    suite: "barreto-suite",
    schemaVersion: 1,
    app: "biblioteca",
    displayName: "Biblioteca",
    version: "1.0.0",
    pairing: { version: 2, scheme: "biblioteca://pair", claimPath: "/v1/pair/claim" },
    capabilities: ["catalog"],
    healthPath: "/healthz",
    license: "tskey-auth-k1234567890",
  });
  assert.equal(leakedTokenInValue.valid, false);
  assert.ok(leakedTokenInValue.errors.some((e) => /segredo|token/i.test(e)));
});

test("parseTailscaleNetworkInfo & parseTailscaleStatusJson cover Tailscale, Headscale, unknown, and edge cases", () => {
  const tsRaw = JSON.stringify({
    MagicDNSSuffix: "example.ts.net",
    CurrentTailnet: {
      ControlURL: "https://controlplane.tailscale.com",
    },
    Self: {
      ID: "self-1",
      HostName: "my-mac",
      DNSName: "my-mac.example.ts.net.",
      TailscaleIPs: ["100.64.0.10"],
      OS: "macOS",
    },
    Peer: {
      peerA: {
        ID: "peer-1",
        HostName: "my-homelab",
        DNSName: "my-homelab.example.ts.net.",
        TailscaleIPs: ["100.64.0.20"],
        Online: true,
        OS: "linux",
      },
      peerDup: {
        ID: "peer-1-dup",
        HostName: "my-homelab",
        DNSName: "MY-HOMELAB.example.ts.net.",
        Online: true,
      },
      peerB: {
        ID: "peer-2",
        HostName: "offline-box",
        DNSName: "offline-box.example.ts.net.",
        TailscaleIPs: ["100.64.0.30"],
        Online: false,
        OS: "linux",
      },
    },
  });

  const tsInfo = parseTailscaleNetworkInfo(tsRaw);
  assert.equal(tsInfo.mode, "tailscale");
  assert.equal(tsInfo.magicDnsSuffix, "example.ts.net");
  const peers = parseTailscaleStatusJson(tsRaw);
  assert.equal(peers.length, 3);
  assert.equal(peers[0].dnsName, "my-mac.example.ts.net");
  assert.equal(peers[1].online, true);
  assert.equal(peers[2].online, false);

  // Headscale with ControlURL + dynamic DNSName fallback
  const headscaleRaw = JSON.stringify({
    MagicDNSSuffix: "mesh.example.com",
    CurrentTailnet: {
      MagicDNSSuffix: "mesh.example.com",
      ControlURL: "https://headscale.example.com",
    },
    Self: {
      ID: "hs-self",
      HostName: "macbook",
      DNSName: "macbook.mesh.example.com.",
      TailscaleIPs: ["100.64.0.1"],
    },
    Peer: {
      homelab: {
        ID: "hs-lab",
        HostName: "homelab",
        DNSName: "",
        TailscaleIPs: ["100.64.0.2"],
        Online: true,
        OS: "linux",
      },
      nameless: {
        ID: "hs-empty",
        HostName: "",
        DNSName: "",
      },
    },
  });

  const hsInfo = parseTailscaleNetworkInfo(headscaleRaw);
  assert.equal(hsInfo.mode, "headscale");
  assert.equal(hsInfo.magicDnsSuffix, "mesh.example.com");
  assert.equal(hsInfo.controlUrl, "https://headscale.example.com");
  assert.equal(hsInfo.peers.length, 2);
  assert.equal(hsInfo.peers[1].dnsName, "homelab.mesh.example.com");

  // Malformed ControlURL falls back to MagicDNSSuffix inference; empty JSON -> unknown
  const malformedCtrl = parseTailscaleNetworkInfo(
    JSON.stringify({
      MagicDNSSuffix: "foo.ts.net",
      CurrentTailnet: { ControlURL: "not-a-url" },
    }),
  );
  assert.equal(malformedCtrl.mode, "tailscale");

  const hsSuffixOnly = parseTailscaleNetworkInfo(
    JSON.stringify({
      CurrentTailnet: { MagicDNSSuffix: "mesh.internal" },
    }),
  );
  assert.equal(hsSuffixOnly.mode, "headscale");

  const unknownInfo = parseTailscaleNetworkInfo(JSON.stringify({}));
  assert.equal(unknownInfo.mode, "unknown");
  assert.equal(unknownInfo.peers.length, 0);
});

test("TailnetDiscoveryClient & detectMeshDnsSuffix discover healthy/unhealthy services and tailnet peers", async () => {
  const validManifest = buildServiceManifest({
    app: "lume-books",
    displayName: "Lume Books",
    version: "1.0.0",
    capabilities: ["catalog", "epub", "audiobooks"],
  });

  let healthyFlag = true;
  const srv = http.createServer((req, res) => {
    if (req.url === SUITE_MANIFEST_PATH) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(validManifest));
      return;
    }
    if (req.url === "/healthz") {
      res.writeHead(healthyFlag ? 200 : 503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: healthyFlag }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
  const address = srv.address();
  assert.ok(address && typeof address === "object");
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const client = new TailnetDiscoveryClient({ timeoutMs: 1000 });
    const discovered = await client.discoverBaseUrls([baseUrl, "http://127.0.0.1:1"]);
    assert.equal(discovered.length, 1);
    assert.equal(discovered[0].manifest.app, "lume-books");
    assert.equal(discovered[0].healthy, true);

    // Filter accepts both canonical and legacy alias
    const byLegacyFilter = await client.discoverBaseUrls([baseUrl], { appFilter: "biblioteca" });
    assert.equal(byLegacyFilter.length, 1);

    const noHealthCheck = await client.probeBaseUrl(baseUrl, { checkHealth: false });
    assert.equal(noHealthCheck?.healthy, true);

    healthyFlag = false;
    const unhealthy = await client.probeBaseUrl(baseUrl);
    assert.equal(unhealthy?.healthy, false);
    healthyFlag = true;

    const filteredOut = await client.discoverBaseUrls([baseUrl], { appFilter: "revela-photos" });
    assert.equal(filteredOut.length, 0);

    // Mocked execTailscaleStatus + discoverTailnet with Headscale peers + extraBaseUrls
    const headscaleJson = JSON.stringify({
      MagicDNSSuffix: "mesh.example.com",
      CurrentTailnet: { ControlURL: "https://headscale.example.com" },
      Self: { ID: "s1", HostName: "lab", DNSName: "lab.mesh.example.com.", Online: true },
      Peer: { p2: { ID: "p2", HostName: "off", DNSName: "off.mesh.example.com.", Online: false } },
    });

    const mockClient = new TailnetDiscoveryClient({
      ports: [8500],
      execTailscaleStatus: async () => headscaleJson,
      fetch: async (url) => {
        if (url === "https://lab.mesh.example.com:8500/.well-known/suite-service.json") {
          return { ok: true, status: 200, json: async () => validManifest };
        }
        if (url === "https://lab.mesh.example.com:8500/healthz") {
          return { ok: true, status: 200, json: async () => ({ ok: true }) };
        }
        if (url === "https://extra.mesh.example.com/.well-known/suite-service.json") {
          return { ok: true, status: 200, json: async () => ({ invalid: true }) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      },
    });

    const peers = await mockClient.listTailnetPeers();
    assert.equal(peers.length, 1);
    const tailnetFound = await mockClient.discoverTailnet({
      extraBaseUrls: ["https://extra.mesh.example.com"],
    });
    assert.equal(tailnetFound.length, 1);
    assert.equal(tailnetFound[0].peerDnsName, "lab.mesh.example.com");

    // detectMeshDnsSuffix success and failure fallback
    assert.equal(
      await detectMeshDnsSuffix({ execTailscaleStatus: async () => headscaleJson }),
      "mesh.example.com",
    );
    assert.equal(
      await detectMeshDnsSuffix({
        execTailscaleStatus: async () => {
          throw new Error("no tailscale");
        },
      }),
      undefined,
    );
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});

test("Manifest and unified Suite HTTP helpers work across neutral, Node, Express, and Fastify adapters", async () => {
  const manifestInput = {
    app: "folio" as const,
    displayName: "Folio",
    version: "0.3.0",
    capabilities: ["read-it-later", "rss"],
  };
  const built = buildServiceManifest(manifestInput);

  // Manifest neutral router & invalid manifest rejection
  const mRouter = createManifestRouter(built);
  assert.equal(mRouter({ method: "POST", url: SUITE_MANIFEST_PATH }), null);
  const mRes = mRouter({ method: "GET", url: SUITE_MANIFEST_PATH });
  assert.equal(mRes?.status, 200);
  assert.equal(mRes?.body.app, "folio");
  assert.throws(
    () =>
      createManifestRouter({
        ...built,
        license: "",
      }),
    /Invalid suite service manifest/,
  );

  // Express manifest handler (both res.set and res.setHeader)
  const expManifest = createExpressManifestHandler(manifestInput);
  let status1 = 0;
  let body1: unknown;
  expManifest(
    {},
    {
      status(c) {
        status1 = c;
        return this;
      },
      set() {},
      json(b) {
        body1 = b;
      },
    },
  );
  assert.equal(status1, 200);
  assert.equal((body1 as { app: string }).app, "folio");

  let setHeaderCalled = false;
  expManifest(
    {},
    {
      status() {
        return this;
      },
      setHeader() {
        setHeaderCalled = true;
      },
      json() {},
    },
  );
  assert.equal(setHeaderCalled, true);

  // Fastify manifest route
  let registeredPath = "";
  let fastifyManifestHandler: ((req: unknown, reply: ManifestFastifyLikeReply) => unknown) | undefined;
  const fakeFastifyM: ManifestFastifyLikeInstance = {
    get(u, h) {
      registeredPath = u;
      fastifyManifestHandler = h;
    },
  };
  registerFastifyManifestRoute(fakeFastifyM, manifestInput);
  assert.equal(registeredPath, SUITE_MANIFEST_PATH);
  let fmBody: unknown;
  fastifyManifestHandler?.({}, {
    code() {
      return this;
    },
    headers() {
      return this;
    },
    send(p) {
      fmBody = p;
      return p;
    },
  });
  assert.equal((fmBody as { app: string }).app, "folio");

  // Combined Suite router + healthCheck false -> 503
  const pairing = new PairingV2Server();
  let healthy = true;
  const suiteRouter = createSuiteRouter({
    manifest: manifestInput,
    pairing,
    serverName: "MyLab",
    qr: { urls: ["https://lab.mesh.example.com:8540"] },
    healthCheck: () => healthy,
  });
  assert.equal((await suiteRouter({ method: "GET", url: SUITE_MANIFEST_PATH, headers: {} }))?.status, 200);
  assert.equal((await suiteRouter({ method: "GET", url: "/healthz", headers: {} }))?.status, 200);
  healthy = false;
  assert.equal((await suiteRouter({ method: "GET", url: "/healthz", headers: {} }))?.status, 503);
  assert.equal((await suiteRouter({ method: "GET", url: "/unknown", headers: {} })), null);

  // Combined Node HTTP handler (createManifestHttpHandler + createSuiteHttpHandler)
  healthy = true;
  const nodeSuiteHandler = createSuiteHttpHandler({
    manifest: built,
    pairing,
    qr: { urls: ["https://lab.mesh.example.com:8540"] },
    healthCheck: () => healthy,
  });
  const srv = http.createServer(async (req, res) => {
    if (!(await nodeSuiteHandler(req, res))) {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
  const addr = srv.address();
  assert.ok(addr && typeof addr === "object");
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    const rM = await fetch(`${baseUrl}${SUITE_MANIFEST_PATH}`);
    assert.equal(rM.status, 200);
    const rH = await fetch(`${baseUrl}/healthz`);
    assert.equal(rH.status, 200);
    assert.deepEqual(await rH.json(), { ok: true });
    const rU = await fetch(`${baseUrl}/unmatched`);
    assert.equal(rU.status, 404);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }

  // Standalone createManifestHttpHandler returning false for non-manifest
  const mHttp = createManifestHttpHandler(manifestInput);
  assert.equal(
    mHttp({ method: "GET", url: "/other" } as http.IncomingMessage, {} as http.ServerResponse),
    false,
  );

  // Combined Express & Fastify mount helpers
  const expressMap = new Map<
    string,
    (req: ExpressLikeRequest, res: ExpressLikeResponse, next: (err?: unknown) => void) => unknown
  >();
  const fakeExpress: ExpressLikeApp = {
    get: (p, h) => expressMap.set(`GET ${p}`, h),
    post: (p, h) => expressMap.set(`POST ${p}`, h),
    delete: (p, h) => expressMap.set(`DELETE ${p}`, h),
  };
  mountExpressSuiteRoutes(fakeExpress, {
    manifest: manifestInput,
    pairing,
    qr: { urls: ["https://lab.mesh.example.com:8540"] },
  });
  assert.ok(expressMap.has(`GET ${SUITE_MANIFEST_PATH}`));
  assert.ok(expressMap.has("GET /healthz"));
  assert.ok(expressMap.has("POST /v1/pair/claim"));

  let expHealthCode = 0;
  await expressMap.get("GET /healthz")!(
    { method: "GET", url: "/healthz", headers: {} },
    {
      status(c) {
        expHealthCode = c;
        return this;
      },
      json() {},
    },
    () => {},
  );
  assert.equal(expHealthCode, 200);

  const fastifyMap = new Map<
    string,
    (req: FastifyLikeRequest, reply: FastifyLikeReply) => unknown
  >();
  const fakeFastify: FastifyLikeInstance & ManifestFastifyLikeInstance = {
    get(u, h) {
      fastifyMap.set(`GET ${u}`, h as (req: FastifyLikeRequest, reply: FastifyLikeReply) => unknown);
    },
    route(def) {
      fastifyMap.set(`${def.method} ${def.url}`, def.handler);
    },
  };
  registerFastifySuiteRoutes(fakeFastify, {
    manifest: manifestInput,
    pairing,
    qr: { urls: ["https://lab.mesh.example.com:8540"] },
  });
  assert.ok(fastifyMap.has(`GET ${SUITE_MANIFEST_PATH}`));
  assert.ok(fastifyMap.has("GET /healthz"));
  assert.ok(fastifyMap.has("POST /v1/pair/claim"));

  let fHealthCode = 0;
  await fastifyMap.get("GET /healthz")!(
    { method: "GET", url: "/healthz", headers: {} },
    {
      code(c) {
        fHealthCode = c;
        return this;
      },
      headers() {
        return this;
      },
      send(p) {
        return p;
      },
    },
  );
  assert.equal(fHealthCode, 200);
});
