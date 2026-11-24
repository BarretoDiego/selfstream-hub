import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  SUITE_MANIFEST_PATH,
  validateServiceManifest,
  type SuiteAppId,
  type SuiteServiceManifest,
} from "./manifest.ts";

const execFileAsync = promisify(execFile);

/**
 * Portas canônicas de descoberta da Suite na Tailnet (`docs/ports-and-routes.md`).
 * Apenas portas voltadas a clientes/descoberta (nunca portas administrativas).
 */
export const CANONICAL_SUITE_DISCOVERY_PORTS: ReadonlyArray<{
  app: SuiteAppId;
  port: number;
}> = [
  { app: "dita", port: 8460 },
  { app: "discoteca", port: 8475 },
  { app: "fototeca", port: 8480 },
  { app: "cinemateca", port: 8490 },
  { app: "biblioteca", port: 8500 },
  { app: "nucleo", port: 8510 },
  { app: "arquivoteca", port: 8520 },
  { app: "caderno", port: 8530 },
  { app: "hemeroteca", port: 8540 },
  { app: "agenda", port: 8550 },
];

export interface TailnetPeer {
  id: string;
  hostName: string;
  dnsName: string;
  tailscaleIps: string[];
  online: boolean;
  os?: string;
}

export interface DiscoveredSuiteService {
  baseUrl: string;
  peerDnsName?: string;
  manifest: SuiteServiceManifest;
  healthy: boolean;
  latencyMs: number;
}

export type DiscoveryFetchLike = (
  input: string,
  init?: { method?: string; signal?: AbortSignal },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export interface DiscoveryClientOptions {
  fetch?: DiscoveryFetchLike;
  timeoutMs?: number;
  tailscaleBin?: string;
  /** Lista de portas canônicas para sondar em cada peer da tailnet. */
  ports?: readonly number[];
}

/**
 * Faz parse do JSON retornado por `tailscale status --json`, devolvendo
 * o nó local e os peers online com DNSName válido (`*.ts.net`).
 */
export function parseTailscaleStatusJson(rawJson: string): TailnetPeer[] {
  const parsed = JSON.parse(rawJson) as {
    Self?: Record<string, unknown>;
    Peer?: Record<string, Record<string, unknown>>;
  };

  const nodes: Record<string, unknown>[] = [];
  if (parsed.Self) nodes.push(parsed.Self);
  if (parsed.Peer && typeof parsed.Peer === "object") {
    nodes.push(...Object.values(parsed.Peer));
  }

  const peers: TailnetPeer[] = [];
  const seen = new Set<string>();
  for (const node of nodes) {
    const rawDns = typeof node.DNSName === "string" ? node.DNSName.replace(/\.$/, "") : "";
    if (!rawDns || seen.has(rawDns)) continue;
    seen.add(rawDns);
    const ips = Array.isArray(node.TailscaleIPs)
      ? node.TailscaleIPs.filter((ip): ip is string => typeof ip === "string")
      : [];
    peers.push({
      id: typeof node.ID === "string" ? node.ID : rawDns,
      hostName: typeof node.HostName === "string" ? node.HostName : rawDns.split(".")[0],
      dnsName: rawDns,
      tailscaleIps: ips,
      online: node.Online === undefined ? true : Boolean(node.Online),
      os: typeof node.OS === "string" ? node.OS : undefined,
    });
  }
  return peers;
}

export class TailnetDiscoveryClient {
  readonly #fetch: DiscoveryFetchLike;
  readonly #timeoutMs: number;
  readonly #tailscaleBin: string;
  readonly #ports: readonly number[];

  constructor(opts: DiscoveryClientOptions = {}) {
    this.#fetch = opts.fetch ?? (globalThis.fetch as unknown as DiscoveryFetchLike);
    this.#timeoutMs = opts.timeoutMs ?? 2500;
    this.#tailscaleBin = opts.tailscaleBin ?? process.env.TAILSCALE_BIN ?? "tailscale";
    this.#ports = opts.ports ?? CANONICAL_SUITE_DISCOVERY_PORTS.map((entry) => entry.port);
  }

  /** Consulta o CLI local do Tailscale para obter peers online na tailnet. */
  async listTailnetPeers(): Promise<TailnetPeer[]> {
    const { stdout } = await execFileAsync(this.#tailscaleBin, ["status", "--json"], {
      timeout: this.#timeoutMs,
      maxBuffer: 2 * 1024 * 1024,
      windowsHide: true,
    });
    return parseTailscaleStatusJson(stdout).filter((peer) => peer.online);
  }

  /** Sonda uma URL base específica (`GET /.well-known/suite-service.json` + healthPath). */
  async probeBaseUrl(
    rawBaseUrl: string,
    opts: { peerDnsName?: string; checkHealth?: boolean } = {},
  ): Promise<DiscoveredSuiteService | null> {
    const baseUrl = rawBaseUrl.replace(/\/$/, "");
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.#timeoutMs);

    try {
      const res = await this.#fetch(`${baseUrl}${SUITE_MANIFEST_PATH}`, {
        method: "GET",
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const body = await res.json();
      const validation = validateServiceManifest(body);
      if (!validation.valid) return null;

      const manifest = body as SuiteServiceManifest;
      let healthy = true;
      if (opts.checkHealth !== false) {
        try {
          const healthRes = await this.#fetch(`${baseUrl}${manifest.healthPath}`, {
            method: "GET",
            signal: controller.signal,
          });
          healthy = healthRes.ok;
        } catch {
          healthy = false;
        }
      }

      return {
        baseUrl,
        ...(opts.peerDnsName ? { peerDnsName: opts.peerDnsName } : {}),
        manifest,
        healthy,
        latencyMs: Date.now() - started,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Sonda uma lista explícita de URLs base em paralelo. */
  async discoverBaseUrls(
    baseUrls: readonly string[],
    opts: { appFilter?: SuiteAppId; checkHealth?: boolean } = {},
  ): Promise<DiscoveredSuiteService[]> {
    const results = await Promise.all(
      baseUrls.map((url) => this.probeBaseUrl(url, { checkHealth: opts.checkHealth })),
    );
    return results
      .filter((item): item is DiscoveredSuiteService => item !== null)
      .filter((item) => !opts.appFilter || item.manifest.app === opts.appFilter)
      .sort((a, b) => Number(b.healthy) - Number(a.healthy) || a.latencyMs - b.latencyMs);
  }

  /**
   * Descobre serviços da suite nos peers da tailnet (obtidos via `tailscale status --json`
   * ou fornecidos manualmente) sondando as portas HTTPS canônicas da suite.
   */
  async discoverTailnet(opts: {
    peers?: readonly TailnetPeer[];
    ports?: readonly number[];
    appFilter?: SuiteAppId;
    checkHealth?: boolean;
  } = {}): Promise<DiscoveredSuiteService[]> {
    const peers = opts.peers ?? (await this.listTailnetPeers());
    const ports = opts.ports ?? this.#ports;
    const targets: Array<{ url: string; dnsName: string }> = [];

    for (const peer of peers) {
      if (!peer.online || !peer.dnsName) continue;
      for (const port of ports) {
        targets.push({ url: `https://${peer.dnsName}:${port}`, dnsName: peer.dnsName });
      }
    }

    const found = await Promise.all(
      targets.map((target) =>
        this.probeBaseUrl(target.url, {
          peerDnsName: target.dnsName,
          checkHealth: opts.checkHealth,
        }),
      ),
    );

    return found
      .filter((item): item is DiscoveredSuiteService => item !== null)
      .filter((item) => !opts.appFilter || item.manifest.app === opts.appFilter)
      .sort((a, b) => Number(b.healthy) - Number(a.healthy) || a.latencyMs - b.latencyMs);
  }
}
