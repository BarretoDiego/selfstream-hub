import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

/**
 * Classificação de rota e validação TLS para o Pareamento v2 da Suite.
 *
 * Regras (docs/pairing-protocol.md):
 * - Tailscale (`*.ts.net`) e domínios públicos: validação padrão do sistema operacional.
 * - Rede local (RFC1918, `*.local`, link-local `169.254/16`, `fe80::/10`,
 *   CGNAT `100.64/10`, IPv6 ULA `fc00::/7`, loopback): exige correspondência
 *   exata com o fingerprint SHA-256 (`fp`) do DER do certificado folha.
 */

export type RouteKind =
  | "tailscale"
  | "public"
  | "lan-rfc1918"
  | "lan-mdns"
  | "lan-link-local"
  | "lan-cgnat"
  | "lan-ula"
  | "loopback";

export type TlsPolicy = "system-tls" | "pinned-lan-fingerprint";

export interface RouteTlsClassification {
  url: string;
  hostname: string;
  port: number;
  kind: RouteKind;
  policy: TlsPolicy;
  requiresFingerprint: boolean;
  /** Prioridade menor = mais preferida (Tailscale > LAN > domínio público). */
  priority: number;
}

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

export function isValidFingerprintHex(fp: string | undefined | null): fp is string {
  return typeof fp === "string" && SHA256_HEX_RE.test(fp);
}

/**
 * Normaliza um fingerprint SHA-256 (remove `:` / espaços e converte para minúsculo).
 * Retorna `null` se não resultar em exatamente 64 caracteres hex.
 */
export function normalizeFingerprint(fp: string): string | null {
  const cleaned = fp.replace(/[:\s-]/g, "").toLowerCase();
  return SHA256_HEX_RE.test(cleaned) ? cleaned : null;
}

/** Calcula o SHA-256 em hex minúsculo (sem `:`) do DER de um certificado folha. */
export function computeCertFingerprintSha256(certDer: Uint8Array): string {
  return createHash("sha256").update(certDer).digest("hex");
}

/** Valida em tempo constante se o DER apresentado bate com o `fp` esperado no QR. */
export function verifyLanCertificateFingerprint(
  expectedFp: string,
  certDer: Uint8Array,
): boolean {
  if (!isValidFingerprintHex(expectedFp.toLowerCase())) return false;
  const actual = computeCertFingerprintSha256(certDer);
  const a = Buffer.from(expectedFp.toLowerCase(), "utf8");
  const b = Buffer.from(actual, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

function stripBrackets(hostname: string): string {
  return hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname;
}

function classifyIPv4(ip: string): RouteKind {
  const parts = ip.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return "public";
  }
  const [a, b] = parts;
  if (a === 127) return "loopback";
  if (a === 10) return "lan-rfc1918";
  if (a === 172 && b >= 16 && b <= 31) return "lan-rfc1918";
  if (a === 192 && b === 168) return "lan-rfc1918";
  if (a === 169 && b === 254) return "lan-link-local";
  if (a === 100 && b >= 64 && b <= 127) return "lan-cgnat";
  return "public";
}

function extractMappedIPv4(ipv6: string): string | null {
  const lower = ipv6.toLowerCase();
  const dotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(lower);
  if (dotted && isIP(dotted[1]) === 4) return dotted[1];

  const hexMapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower);
  if (hexMapped) {
    const hi = parseInt(hexMapped[1], 16);
    const lo = parseInt(hexMapped[2], 16);
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }
  return null;
}

function expandFirstIPv6Hextet(ipv6: string): number | null {
  const withoutZone = ipv6.split("%")[0].toLowerCase();
  if (withoutZone === "::1") return -1; // marcador especial para loopback
  if (withoutZone.startsWith("::")) return 0;
  const first = withoutZone.split(":")[0];
  if (!first || !/^[0-9a-f]{1,4}$/.test(first)) return null;
  return parseInt(first, 16);
}

function classifyIPv6(rawIp: string): RouteKind {
  const ip = rawIp.split("%")[0].toLowerCase();
  if (ip === "::1" || ip === "0:0:0:0:0:0:0:1") return "loopback";

  const mappedV4 = extractMappedIPv4(ip);
  if (mappedV4) return classifyIPv4(mappedV4);

  const first = expandFirstIPv6Hextet(ip);
  if (first === null) return "public";
  if (first === -1) return "loopback";
  // fe80::/10 => 0xfe80 .. 0xfebf
  if (first >= 0xfe80 && first <= 0xfebf) return "lan-link-local";
  // fc00::/7 => 0xfc00 .. 0xfdff (ULA)
  if (first >= 0xfc00 && first <= 0xfdff) return "lan-ula";
  return "public";
}

export function classifyHostname(rawHostname: string): RouteKind {
  const cleaned = stripBrackets(rawHostname.trim().toLowerCase()).replace(/\.$/, "");
  if (!cleaned) {
    throw new Error("Hostname vazio na URL de pareamento");
  }
  if (cleaned === "localhost" || cleaned.endsWith(".localhost")) {
    return "loopback";
  }
  if (cleaned.endsWith(".ts.net")) {
    return "tailscale";
  }
  if (cleaned.endsWith(".local")) {
    return "lan-mdns";
  }
  const ipVersion = isIP(cleaned.split("%")[0]);
  if (ipVersion === 4) return classifyIPv4(cleaned);
  if (ipVersion === 6) return classifyIPv6(cleaned);
  return "public";
}

function priorityForKind(kind: RouteKind): number {
  switch (kind) {
    case "tailscale":
      return 1;
    case "lan-rfc1918":
    case "lan-mdns":
    case "lan-link-local":
    case "lan-cgnat":
    case "lan-ula":
    case "loopback":
      return 2;
    case "public":
      return 3;
  }
}

export function classifyRouteUrl(rawUrl: string): RouteTlsClassification {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`URL de pareamento inválida: ${rawUrl}`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`Pareamento v2 exige HTTPS (recebido ${parsed.protocol} em ${rawUrl})`);
  }
  const kind = classifyHostname(parsed.hostname);
  const requiresFingerprint = kind !== "tailscale" && kind !== "public";
  return {
    url: parsed.toString().replace(/\/$/, ""),
    hostname: stripBrackets(parsed.hostname.toLowerCase()),
    port: parsed.port ? Number(parsed.port) : 443,
    kind,
    policy: requiresFingerprint ? "pinned-lan-fingerprint" : "system-tls",
    requiresFingerprint,
    priority: priorityForKind(kind),
  };
}

/**
 * Ordena URLs na ordem canônica da Suite (Tailscale HTTPS -> LAN HTTPS -> Domínio próprio)
 * mantendo a ordem relativa dentro do mesmo grupo.
 */
export function sortRoutesByPreference(urls: readonly string[]): RouteTlsClassification[] {
  return urls
    .map((u, idx) => ({ route: classifyRouteUrl(u), idx }))
    .sort((a, b) => a.route.priority - b.route.priority || a.idx - b.idx)
    .map((item) => item.route);
}

/**
 * Valida se o conjunto de URLs e o fingerprint `fp` obedecem à política TLS por rota.
 */
export function validateRoutesTlsPolicy(
  urls: readonly string[],
  fp?: string,
): { ok: true; routes: RouteTlsClassification[] } | { ok: false; error: string } {
  if (!Array.isArray(urls) || urls.length === 0) {
    return { ok: false, error: "Pelo menos uma URL HTTPS é obrigatória." };
  }
  const routes: RouteTlsClassification[] = [];
  for (const url of urls) {
    try {
      routes.push(classifyRouteUrl(url));
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
  const needsFp = routes.some((r) => r.requiresFingerprint);
  if (fp !== undefined && !isValidFingerprintHex(fp)) {
    return {
      ok: false,
      error: "Fingerprint TLS (fp) deve ter exatamente 64 caracteres hex minúsculos sem ':'.",
    };
  }
  if (needsFp && !fp) {
    return {
      ok: false,
      error: "Rota de rede local exige parâmetro fp (SHA-256 do certificado folha).",
    };
  }
  return { ok: true, routes };
}
