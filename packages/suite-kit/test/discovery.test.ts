import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import {
  buildServiceManifest,
  parseTailscaleNetworkInfo,
  parseTailscaleStatusJson,
  SUITE_MANIFEST_PATH,
  TailnetDiscoveryClient,
  validateServiceManifest,
} from "../discovery/index.ts";

test("buildServiceManifest creates a valid Barreto Suite manifest", () => {
  const manifest = buildServiceManifest({
    app: "fototeca",
    displayName: "Fototeca",
    version: "0.1.0",
    capabilities: ["sync", "streaming-preview", "google-photos-redundancy", "friend-sharing"],
    minClientVersion: "0.1.0",
    links: {
      repository: "https://github.com/BarretoDiego/fototeca",
    },
  });

  assert.equal(manifest.suite, "barreto-suite");
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.pairing.version, 2);
  assert.equal(manifest.pairing.scheme, "fototeca://pair");
  assert.equal(manifest.pairing.claimPath, "/v1/pair/claim");
  assert.equal(manifest.healthPath, "/healthz");
  assert.equal(manifest.license, "AGPL-3.0-or-later");

  const check = validateServiceManifest(manifest);
  assert.equal(check.valid, true, check.errors.join(", "));
});

test("validateServiceManifest rejects invalid schemas and secret leaks", () => {
  const missingFields = validateServiceManifest({ suite: "barreto-suite" });
  assert.equal(missingFields.valid, false);
  assert.ok(missingFields.errors.length > 0);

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

test("parseTailscaleStatusJson parses Self and online/offline Peers cleanly", () => {
  const raw = JSON.stringify({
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

  const peers = parseTailscaleStatusJson(raw);
  assert.equal(peers.length, 3);
  assert.equal(peers[0].dnsName, "my-mac.example.ts.net");
  assert.equal(peers[1].online, true);
  assert.equal(peers[2].online, false);
});

test("parseTailscaleNetworkInfo detects Headscale MagicDNSSuffix dynamically without *.ts.net", () => {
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
        // Testa fallback dinâmico com HostName + MagicDNSSuffix quando DNSName vem vazio
        DNSName: "",
        TailscaleIPs: ["100.64.0.2"],
        Online: true,
        OS: "linux",
      },
    },
  });

  const info = parseTailscaleNetworkInfo(headscaleRaw);
  assert.equal(info.mode, "headscale");
  assert.equal(info.magicDnsSuffix, "mesh.example.com");
  assert.equal(info.controlUrl, "https://headscale.example.com");
  assert.equal(info.peers.length, 2);
  assert.equal(info.peers[1].dnsName, "homelab.mesh.example.com");
});

test("TailnetDiscoveryClient discovers healthy services and filters invalid/unreachable targets", async () => {
  const validManifest = buildServiceManifest({
    app: "biblioteca",
    displayName: "Biblioteca",
    version: "1.0.0",
    capabilities: ["catalog", "epub", "audiobooks"],
  });

  const srv = http.createServer((req, res) => {
    if (req.url === SUITE_MANIFEST_PATH) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(validManifest));
      return;
    }
    if (req.url === "/healthz") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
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
    const discovered = await client.discoverBaseUrls([
      baseUrl,
      "http://127.0.0.1:1", // inacessível
    ]);

    assert.equal(discovered.length, 1);
    assert.equal(discovered[0].manifest.app, "biblioteca");
    assert.equal(discovered[0].healthy, true);

    const filteredOut = await client.discoverBaseUrls([baseUrl], { appFilter: "fototeca" });
    assert.equal(filteredOut.length, 0);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});
