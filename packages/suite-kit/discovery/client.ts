import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  resolveSuiteAppId,
  SUITE_MANIFEST_PATH,
  validateServiceManifest,
  type AcceptedSuiteAppId,
  type SuiteAppId,
  type SuiteServiceManifest,
} from "./manifest.ts";

const execFileAsync = promisify(execFile);

/**
 * Portas canônicas de descoberta do SelfStream Hub na rede mesh (Tailscale ou Headscale + Caddy).
 * Apenas portas voltadas a clientes/descoberta (nunca portas administrativas).
 */
export const CANONICAL_SUITE_DISCOVERY_PORTS: ReadonlyArray<{
  app: SuiteAppId;
  port: number;
}> = [
  { app: "dita", port: 8460 },
  { app: "vitrola", port: 8475 },
  { app: "revela-photos", port: 8480 },
  { app: "matine", port: 8490 },
  { app: "lume-books", port: 8500 },
  { app: "lobby", port: 8510 },
  { app: "bau-drive", port: 8520 },
  { app: "nota-bene", port: 8530 },
  { app: "folio", port: 8540 },
  { app: "almanaque", port: 8550 },
  { app: "sarau", port: 8560 },
  { app: "muro", port: 8570 },
  { app: "esteira", port: 8580 },
  { app: "altspace", port: 8590 },
];

export type MeshNetworkMode = "tailscale" | "headscale" | "unknown";

export interface TailnetPeer {
  id: string;
  hostName: string;
  dnsName: string;
  tailscaleIps: string[];
  online: boolean;
  os?: string;
}

export interface TailnetNetworkInfo {
  mode: MeshNetworkMode;
  /** Sufixo MagicDNS lido dinamicamente (ex.: `tailxxxx.ts.net` ou `mesh.exemplo.com` no Headscale). */
  magicDnsSuffix?: string;
  controlUrl?: string;
  peers: TailnetPeer[];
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
  /** Lista de portas canônicas para sondar em cada peer da rede mesh. */
  ports?: readonly number[];
  /** Override injetável para testes determinísticos de `tailscale status --json`. */
  execTailscaleStatus?: () => Promise<string>;
}

function normalizeSuffix(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = raw.trim().toLowerCase().replace(/^\.+|\.+$/g, "");
  return cleaned || undefined;
}

function inferMeshMode(magicDnsSuffix?: string, controlUrl?: string): MeshNetworkMode {
  if (controlUrl) {
    try {
      const host = new URL(controlUrl).hostname.toLowerCase();
      if (host === "controlplane.tailscale.com" || host.endsWith(".tailscale.com")) {
        return "tailscale";
      }
      return "headscale";
    } catch {
      // ignora URL malformada e cai para magicDnsSuffix
    }
  }
  if (magicDnsSuffix) {
    return magicDnsSuffix.endsWith(".ts.net") || magicDnsSuffix === "ts.net"
      ? "tailscale"
      : "headscale";
  }
  return "unknown";
}

/**
 * Faz parse completo de `tailscale status --json`, extraindo dinamicamente
 * `MagicDNSSuffix` (nunca assumindo `*.ts.net`), modo (`tailscale` vs `headscale`)
 * e a lista de peers (Self + Peer).
 */
export function parseTailscaleNetworkInfo(rawJson: string): TailnetNetworkInfo {
  const parsed = JSON.parse(rawJson) as {
    MagicDNSSuffix?: unknown;
    CurrentTailnet?: {
      MagicDNSSuffix?: unknown;
      ControlURL?: unknown;
    };
    Self?: Record<string, unknown>;
    Peer?: Record<string, Record<string, unknown>>;
  };

  const magicDnsSuffix =
    normalizeSuffix(parsed.MagicDNSSuffix) ??
    normalizeSuffix(parsed.CurrentTailnet?.MagicDNSSuffix);
  const controlUrl =
    typeof parsed.CurrentTailnet?.ControlURL === "string" && parsed.CurrentTailnet.ControlURL.trim()
      ? parsed.CurrentTailnet.ControlURL.trim()
      : undefined;

  const nodes: Record<string, unknown>[] = [];
  if (parsed.Self) nodes.push(parsed.Self);
  if (parsed.Peer && typeof parsed.Peer === "object") {
    nodes.push(...Object.values(parsed.Peer));
  }

  const peers: TailnetPeer[] = [];
  const seen = new Set<string>();
  for (const node of nodes) {
    const hostNameRaw = typeof node.HostName === "string" ? node.HostName.trim() : "";
    let dnsName = typeof node.DNSName === "string" ? node.DNSName.trim().replace(/\.$/, "") : "";
    if (!dnsName && hostNameRaw && magicDnsSuffix) {
      dnsName = `${hostNameRaw.toLowerCase()}.${magicDnsSuffix}`;
    }
    if (!dnsName || seen.has(dnsName.toLowerCase())) continue;
    seen.add(dnsName.toLowerCase());

    const ips = Array.isArray(node.TailscaleIPs)
      ? node.TailscaleIPs.filter((ip): ip is string => typeof ip === "string")
      : [];
    peers.push({
      id: typeof node.ID === "string" ? node.ID : dnsName,
      hostName: hostNameRaw || dnsName.split(".")[0],
      dnsName,
      tailscaleIps: ips,
      online: node.Online === undefined ? true : Boolean(node.Online),
      os: typeof node.OS === "string" ? node.OS : undefined,
    });
  }

  return {
    mode: inferMeshMode(magicDnsSuffix, controlUrl),
    ...(magicDnsSuffix ? { magicDnsSuffix } : {}),
    ...(controlUrl ? { controlUrl } : {}),
    peers,
  };
}

/**
 * Compatibilidade direta: devolve a lista de peers (Self + Peer) a partir de
 * `tailscale status --json` (tanto Tailscale quanto Headscale).
 */
export function parseTailscaleStatusJson(rawJson: string): TailnetPeer[] {
  return parseTailscaleNetworkInfo(rawJson).peers;
}

export class TailnetDiscoveryClient {
  readonly #fetch: DiscoveryFetchLike;
  readonly #timeoutMs: number;
  readonly #tailscaleBin: string;
  readonly #ports: readonly number[];
  readonly #execTailscaleStatus?: () => Promise<string>;

  constructor(opts: DiscoveryClientOptions = {}) {
    this.#fetch = opts.fetch ?? (globalThis.fetch as unknown as DiscoveryFetchLike);
    this.#timeoutMs = opts.timeoutMs ?? 2500;
    this.#tailscaleBin = opts.tailscaleBin ?? process.env.TAILSCALE_BIN ?? "tailscale";
    this.#ports = opts.ports ?? CANONICAL_SUITE_DISCOVERY_PORTS.map((entry) => entry.port);
    this.#execTailscaleStatus = opts.execTailscaleStatus;
  }

  /** Consulta o CLI local do Tailscale e devolve modo (tailscale/headscale), MagicDNSSuffix e peers online. */
  async getNetworkInfo(): Promise<TailnetNetworkInfo> {
    const stdout = this.#execTailscaleStatus
      ? await this.#execTailscaleStatus()
      : (
          await execFileAsync(this.#tailscaleBin, ["status", "--json"], {
            timeout: this.#timeoutMs,
            maxBuffer: 2 * 1024 * 1024,
            windowsHide: true,
          })
        ).stdout;
    const info = parseTailscaleNetworkInfo(stdout);
    return { ...info, peers: info.peers.filter((peer) => peer.online) };
  }

  /** Consulta o CLI local do Tailscale para obter peers online na rede mesh. */
  async listTailnetPeers(): Promise<TailnetPeer[]> {
    return (await this.getNetworkInfo()).peers;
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

  /** Sonda uma lista explícita de URLs base em paralelo (inclui subdomínios Caddy customizados). */
  async discoverBaseUrls(
    baseUrls: readonly string[],
    opts: { appFilter?: AcceptedSuiteAppId; checkHealth?: boolean } = {},
  ): Promise<DiscoveredSuiteService[]> {
    const filterCanonical = opts.appFilter ? resolveSuiteAppId(opts.appFilter) : null;
    const results = await Promise.all(
      baseUrls.map((url) => this.probeBaseUrl(url, { checkHealth: opts.checkHealth })),
    );
    return results
      .filter((item): item is DiscoveredSuiteService => item !== null)
      .filter((item) => !filterCanonical || resolveSuiteAppId(item.manifest.app) === filterCanonical)
      .sort((a, b) => Number(b.healthy) - Number(a.healthy) || a.latencyMs - b.latencyMs);
  }

  /**
   * Descobre serviços da suite nos peers da rede mesh (Tailscale ou Headscale)
   * sondando as portas HTTPS canônicas e, opcionalmente, URLs extras de subdomínios Caddy.
   */
  async discoverTailnet(opts: {
    peers?: readonly TailnetPeer[];
    ports?: readonly number[];
    extraBaseUrls?: readonly string[];
    appFilter?: AcceptedSuiteAppId;
    checkHealth?: boolean;
  } = {}): Promise<DiscoveredSuiteService[]> {
    const filterCanonical = opts.appFilter ? resolveSuiteAppId(opts.appFilter) : null;
    const peers = opts.peers ?? (await this.listTailnetPeers());
    const ports = opts.ports ?? this.#ports;
    const targets: Array<{ url: string; dnsName?: string }> = [];

    for (const peer of peers) {
      if (!peer.online || !peer.dnsName) continue;
      for (const port of ports) {
        targets.push({ url: `https://${peer.dnsName}:${port}`, dnsName: peer.dnsName });
      }
    }
    for (const extra of opts.extraBaseUrls ?? []) {
      targets.push({ url: extra });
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
      .filter((item) => !filterCanonical || resolveSuiteAppId(item.manifest.app) === filterCanonical)
      .sort((a, b) => Number(b.healthy) - Number(a.healthy) || a.latencyMs - b.latencyMs);
  }
}

/**
 * Lê dinamicamente o `MagicDNSSuffix` a partir de `tailscale status --json`
 * (compatível com Modo Easy Tailscale e Modo Full Self-Hosted Headscale).
 * Retorna `undefined` caso o CLI não esteja disponível ou sem sufixo configurado.
 */
export async function detectMeshDnsSuffix(
  opts: Pick<DiscoveryClientOptions, "tailscaleBin" | "timeoutMs" | "execTailscaleStatus"> = {},
): Promise<string | undefined> {
  try {
    const client = new TailnetDiscoveryClient(opts);
    const info = await client.getNetworkInfo();
    return info.magicDnsSuffix;
  } catch {
    return undefined;
  }
}
