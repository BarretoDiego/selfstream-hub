import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isValidFingerprintHex, validateRoutesTlsPolicy } from "./tls.ts";

/**
 * Referência oficial do Pareamento do SelfStream Hub (compatível com Dita Keyboard e Vitrola).
 *
 * Vetor de teste obrigatório:
 *   secret = "00112233445566778899aabbccddeeff"
 *   nonce  = "0123456789abcdef"
 *   code   = "625877"
 */

export const PAIRING_TEST_VECTOR = {
  secret: "00112233445566778899aabbccddeeff",
  nonce: "0123456789abcdef",
  expectedCode: "625877",
} as const;

export const SECRET_HEX_RE = /^[0-9a-f]{32}$/i;
export const NONCE_HEX_RE = /^[0-9a-f]{16}$/i;
export const DEVICE_TOKEN_HEX_RE = /^[0-9a-f]{64}$/i;

const FORBIDDEN_QR_PARAMS = new Set([
  "token",
  "mastertoken",
  "master_token",
  "apikey",
  "api_key",
  "password",
  "passwd",
  "authorization",
  "auth",
  "secret",
]);

export interface PairingQrPayload {
  scheme: string;
  version: 2;
  name: string;
  pair: string;
  urls: string[];
  fp?: string;
}

/** Calcula o hash SHA-256 em hex minúsculo de uma string UTF-8 (uso canônico para tokens de aparelho). */
export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function generatePairSecret(): string {
  return randomBytes(16).toString("hex");
}

export function generateNonce(): string {
  return randomBytes(8).toString("hex");
}

export function generateDeviceToken(): string {
  return randomBytes(32).toString("hex");
}

export function computeVerificationCode(secretHex: string, nonce: string): string {
  if (!SECRET_HEX_RE.test(secretHex)) {
    throw new Error("Invalid pair secret: expected 32 hex chars");
  }
  if (typeof nonce !== "string" || nonce.length === 0) {
    throw new Error("Invalid nonce: expected non-empty string");
  }
  const key = Buffer.from(secretHex, "hex");
  const digest = createHmac("sha256", key).update(nonce, "utf8").digest();
  const num = digest.readUInt32BE(0) % 1_000_000;
  return String(num).padStart(6, "0");
}

/** Formata o código de 6 dígitos para leitura humana: "625877" -> "625 877". */
export function formatVerificationCode(code: string): string {
  return /^\d{6}$/.test(code) ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

function assertUrlContainsNoSecrets(rawUrl: string): void {
  const parsed = new URL(rawUrl);
  if (parsed.username || parsed.password) {
    throw new Error("Pairing route URL must not contain embedded credentials");
  }
  for (const key of parsed.searchParams.keys()) {
    if (FORBIDDEN_QR_PARAMS.has(key.toLowerCase())) {
      throw new Error(`Forbidden secret parameter '${key}' in pairing route URL`);
    }
  }
}

export function buildPairingUri(payload: PairingQrPayload): string {
  if (!/^[a-z][a-z0-9+.-]*$/i.test(payload.scheme)) {
    throw new Error(`Invalid pairing URI scheme: ${payload.scheme}`);
  }
  if (!payload.name?.trim()) {
    throw new Error("Pairing payload requires a non-empty server name");
  }
  if (!SECRET_HEX_RE.test(payload.pair)) {
    throw new Error("Pairing payload requires a 32-hex ephemeral secret");
  }
  const normalizedFp = payload.fp ? payload.fp.trim().toLowerCase() : undefined;
  const tlsCheck = validateRoutesTlsPolicy(payload.urls, normalizedFp);
  if (!tlsCheck.ok) {
    throw new Error(tlsCheck.error);
  }
  for (const url of payload.urls) {
    assertUrlContainsNoSecrets(url);
  }

  const params = new URLSearchParams();
  params.set("v", "2");
  params.set("name", payload.name.trim());
  params.set("pair", payload.pair.toLowerCase());
  for (const url of payload.urls) {
    params.append("url", url);
  }
  if (normalizedFp) {
    params.set("fp", normalizedFp);
  }
  return `${payload.scheme.toLowerCase()}://pair?${params.toString()}`;
}

export function parsePairingUri(uri: string): PairingQrPayload {
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error("Malformed pairing URI");
  }
  if (parsed.hostname !== "pair") {
    throw new Error("Invalid pairing URI host");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Forbidden credentials in pairing URI");
  }
  for (const key of parsed.searchParams.keys()) {
    if (FORBIDDEN_QR_PARAMS.has(key.toLowerCase())) {
      throw new Error(`Forbidden secret parameter '${key}' in pairing URI (never embed master tokens in QR)`);
    }
  }
  const v = parsed.searchParams.get("v");
  if (v !== "2") {
    throw new Error(`Unsupported pairing version: ${v}`);
  }
  const name = parsed.searchParams.get("name")?.trim();
  const pair = parsed.searchParams.get("pair")?.trim();
  const rawUrls = parsed.searchParams.getAll("url");
  const urls = rawUrls.filter((u) => u.startsWith("https://"));
  const fp = parsed.searchParams.get("fp")?.trim().toLowerCase() || undefined;

  if (!name || !pair || !SECRET_HEX_RE.test(pair) || urls.length === 0 || urls.length !== rawUrls.length) {
    throw new Error("Incomplete or malformed pairing URI");
  }
  if (fp !== undefined && !isValidFingerprintHex(fp)) {
    throw new Error("Invalid TLS fingerprint (fp) in pairing URI");
  }

  const tlsCheck = validateRoutesTlsPolicy(urls, fp);
  if (!tlsCheck.ok) {
    throw new Error(tlsCheck.error);
  }
  for (const url of urls) {
    assertUrlContainsNoSecrets(url);
  }

  return {
    scheme: parsed.protocol.replace(/:$/, "").toLowerCase(),
    version: 2,
    name,
    pair: pair.toLowerCase(),
    urls,
    fp,
  };
}

export function constantTimeHexEquals(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}
