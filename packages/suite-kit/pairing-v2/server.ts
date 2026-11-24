import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname } from "node:path";
import {
  buildPairingUri,
  computeVerificationCode,
  constantTimeHexEquals,
  generateDeviceToken,
  generatePairSecret,
  NONCE_HEX_RE,
  SECRET_HEX_RE,
  sha256Hex,
} from "./pairing.ts";

/**
 * Implementação de referência do servidor de Pareamento v2 da Suite.
 *
 * Contratos (docs/pairing-protocol.md):
 * - Segredo efêmero: 32 hex (16 bytes), uso único, TTL 10 min, máx 5 claims (429).
 * - Claim: POST /v1/pair/claim -> 202 { requestId, code, expiresInSec }
 * - Poll:  GET  /v1/pair/claim/<requestId> (header X-Pair-Secret) -> status + reentrega 60s
 * - Ack:   POST /v1/pair/claim/<requestId>/ack (header X-Pair-Secret) -> apaga cópia em memória
 * - Verify: GET /v1/pair (Authorization: Bearer <token>) -> metadados do aparelho/servidor
 * - Admin (127.0.0.1 ou role=owner): /v1/admin/pair/* e /v1/admin/devices*
 * - Persistência atômica (tmp + rename) em devices.json com permissão 0600 (apenas SHA-256 do token).
 */

export const SECRET_TTL_MS = 10 * 60_000;
export const REQUEST_TTL_MS = 2 * 60_000;
export const MAX_CLAIMS_PER_SECRET = 5;
export const TOKEN_REDELIVERY_MS = 60_000;
export const DEFAULT_CLAIM_RATE_LIMIT = 10; // por minuto por IP
export const DEFAULT_POLL_RATE_LIMIT = 90; // por minuto por IP

export type ClaimStatus = "pending" | "approved" | "denied" | "expired";
export type DeviceRole = "owner" | "friend";

export interface PairedUserInfo {
  id?: string;
  username?: string;
  displayName?: string;
  scopes?: string[];
}

export interface PairedDevice {
  id: string;
  name: string;
  platform?: string;
  role: DeviceRole;
  user?: PairedUserInfo;
  createdAt: string;
  lastSeenAt?: string;
  tailnetNodeId?: string;
}

interface StoredDevice extends PairedDevice {
  tokenHash: string;
}

interface ActiveSecret {
  hash: string;
  expiresAt: number;
  claims: number;
  used: boolean;
}

interface ClaimRecord {
  id: string;
  secretHash: string;
  device: string;
  platform?: string;
  code: string;
  createdAt: number;
  expiresAt: number;
  status: ClaimStatus;
  token?: string;
  deviceId?: string;
  role?: DeviceRole;
  user?: PairedUserInfo;
  deliveredAt?: number;
}

export interface PendingClaimView {
  requestId: string;
  device: string;
  platform?: string;
  code: string;
  createdAt: string;
  expiresAt: string;
}

export interface ClaimResponse {
  requestId: string;
  code: string;
  expiresInSec: number;
}

export interface PollResponse {
  status: ClaimStatus;
  token?: string;
  deviceId?: string;
  role?: DeviceRole;
  user?: PairedUserInfo;
}

export interface ApproveOptions {
  role?: DeviceRole;
  user?: PairedUserInfo;
}

export interface PairingV2ServerOptions {
  devicesFile?: string;
  now?: () => number;
  secretTtlMs?: number;
  requestTtlMs?: number;
  maxClaimsPerSecret?: number;
  tokenRedeliveryMs?: number;
}

export class PairingError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "PairingError";
    this.code = code;
    this.status = status;
  }
}

function cleanText(raw: unknown, fallback: string, maxLen: number): string {
  const s = typeof raw === "string" ? raw : "";
  const cleaned = s.replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, maxLen);
  return cleaned || fallback;
}

export class SlidingWindowRateLimiter {
  readonly #hits = new Map<string, number[]>();
  readonly max: number;
  readonly windowMs: number;
  readonly #now: () => number;

  constructor(max: number, windowMs: number, now: () => number = Date.now) {
    this.max = max;
    this.windowMs = windowMs;
    this.#now = now;
  }

  allow(key: string): boolean {
    const t = this.#now();
    const list = (this.#hits.get(key) ?? []).filter((x) => t - x < this.windowMs);
    if (list.length >= this.max) {
      this.#hits.set(key, list);
      return false;
    }
    list.push(t);
    this.#hits.set(key, list);
    if (this.#hits.size > 10_000) {
      for (const [k, v] of this.#hits) {
        if (v.every((x) => t - x >= this.windowMs)) this.#hits.delete(k);
      }
    }
    return true;
  }
}

function firstHeaderValue(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) {
      return Array.isArray(v) ? v.join(", ") : v;
    }
  }
  return undefined;
}

/**
 * Extrai o IP do cliente respeitando o último salto de `X-Forwarded-For` quando
 * a conexão vem de loopback (ex.: atrás de `tailscale serve` ou Caddy).
 */
export function extractClientIpFromHeaders(
  remoteAddress: string | undefined,
  headers: Record<string, string | string[] | undefined>,
): string {
  const remote = remoteAddress || "127.0.0.1";
  const xff = firstHeaderValue(headers, "x-forwarded-for");
  if (isLoopbackAddress(remote) && typeof xff === "string" && xff.trim()) {
    const hops = xff
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (hops.length > 0) return hops[hops.length - 1];
  }
  return remote;
}

/**
 * Extrai o IP do cliente de um `IncomingMessage` Node respeitando o último salto
 * de `X-Forwarded-For` quando a conexão vem de loopback.
 */
export function extractClientIp(req: IncomingMessage): string {
  return extractClientIpFromHeaders(req.socket?.remoteAddress, req.headers);
}

export function extractBearerFromHeaders(
  headers: Record<string, string | string[] | undefined>,
): string | null {
  const header = firstHeaderValue(headers, "authorization");
  if (typeof header !== "string") return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

export function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return false;
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

export class PairingV2Server {
  readonly #file?: string;
  readonly #now: () => number;
  readonly #secretTtlMs: number;
  readonly #requestTtlMs: number;
  readonly #maxClaims: number;
  readonly #redeliveryMs: number;
  #secret: ActiveSecret | null = null;
  readonly #requests = new Map<string, ClaimRecord>();
  #devices: StoredDevice[] = [];

  constructor(opts: PairingV2ServerOptions = {}) {
    this.#file = opts.devicesFile;
    this.#now = opts.now ?? Date.now;
    this.#secretTtlMs = opts.secretTtlMs ?? SECRET_TTL_MS;
    this.#requestTtlMs = opts.requestTtlMs ?? REQUEST_TTL_MS;
    this.#maxClaims = opts.maxClaimsPerSecret ?? MAX_CLAIMS_PER_SECRET;
    this.#redeliveryMs = opts.tokenRedeliveryMs ?? TOKEN_REDELIVERY_MS;

    if (this.#file) {
      try {
        const parsed = JSON.parse(readFileSync(this.#file, "utf8")) as {
          devices?: StoredDevice[];
        };
        this.#devices = (parsed.devices ?? []).filter(
          (d) =>
            d &&
            typeof d.id === "string" &&
            typeof d.tokenHash === "string" &&
            (d.role === "owner" || d.role === "friend"),
        );
      } catch {
        this.#devices = [];
      }
    }
  }

  // ---------- Operações Administrativas (127.0.0.1 ou owner) ----------

  createSecret(): { secret: string; expiresAt: string; expiresInSec: number } {
    const secret = generatePairSecret();
    const now = this.#now();
    for (const r of this.#requests.values()) {
      if (r.status === "pending") r.status = "expired";
    }
    this.#secret = {
      hash: sha256Hex(secret),
      expiresAt: now + this.#secretTtlMs,
      claims: 0,
      used: false,
    };
    return {
      secret,
      expiresAt: new Date(this.#secret.expiresAt).toISOString(),
      expiresInSec: Math.round(this.#secretTtlMs / 1000),
    };
  }

  pending(): PendingClaimView[] {
    this.#sweep();
    return [...this.#requests.values()]
      .filter((r) => r.status === "pending")
      .map((r) => ({
        requestId: r.id,
        device: r.device,
        ...(r.platform ? { platform: r.platform } : {}),
        code: r.code,
        createdAt: new Date(r.createdAt).toISOString(),
        expiresAt: new Date(r.expiresAt).toISOString(),
      }));
  }

  approve(requestId: string, opts: ApproveOptions = {}): PairedDevice {
    const r = this.#pendingOrThrow(requestId);
    const role: DeviceRole = opts.role === "friend" ? "friend" : "owner";
    const token = generateDeviceToken();
    const device: StoredDevice = {
      id: randomBytes(8).toString("hex"),
      name: r.device,
      ...(r.platform ? { platform: r.platform } : {}),
      role,
      ...(opts.user ? { user: opts.user } : {}),
      createdAt: new Date(this.#now()).toISOString(),
      tokenHash: sha256Hex(token),
    };

    // Persiste antes de liberar o token ao cliente
    this.#persist([...this.#devices, device]);
    this.#devices.push(device);

    r.status = "approved";
    r.token = token;
    r.deviceId = device.id;
    r.role = role;
    r.user = opts.user;

    if (this.#secret && this.#secret.hash === r.secretHash) {
      this.#secret.used = true;
    }
    for (const other of this.#requests.values()) {
      if (other !== r && other.secretHash === r.secretHash && other.status === "pending") {
        other.status = "denied";
      }
    }

    const { tokenHash: _hash, ...pub } = device;
    return pub;
  }

  deny(requestId: string): void {
    this.#pendingOrThrow(requestId).status = "denied";
  }

  devices(): PairedDevice[] {
    return this.#devices.map(({ tokenHash: _hash, ...d }) => d);
  }

  revoke(deviceId: string): boolean {
    const next = this.#devices.filter((d) => d.id !== deviceId);
    if (next.length === this.#devices.length) return false;
    this.#persist(next);
    this.#devices = next;
    return true;
  }

  // ---------- Rotas Públicas de Claim (sem Bearer) ----------

  claim(input: { secret?: unknown; device?: unknown; platform?: unknown; nonce?: unknown }): ClaimResponse {
    this.#sweep();
    const secret = typeof input.secret === "string" ? input.secret.trim().toLowerCase() : "";
    const nonce = typeof input.nonce === "string" ? input.nonce.trim().toLowerCase() : "";

    if (!SECRET_HEX_RE.test(secret)) {
      throw new PairingError("invalid_secret", "Segredo de pareamento inválido (esperado 32 hex).", 400);
    }
    if (!NONCE_HEX_RE.test(nonce)) {
      throw new PairingError("invalid_nonce", "Nonce inválido (esperado 16 hex).", 400);
    }

    const active = this.#secretOrThrow(secret);
    if (active.claims >= this.#maxClaims) {
      throw new PairingError(
        "too_many_claims",
        "Limite de tentativas atingido para este QR; gere um novo no servidor.",
        429,
      );
    }
    active.claims += 1;

    const now = this.#now();
    const expiresAt = Math.min(now + this.#requestTtlMs, active.expiresAt);
    const record: ClaimRecord = {
      id: randomBytes(16).toString("hex"),
      secretHash: active.hash,
      device: cleanText(input.device, "Dispositivo", 64),
      platform:
        typeof input.platform === "string" && input.platform.trim()
          ? cleanText(input.platform, "", 32) || undefined
          : undefined,
      code: computeVerificationCode(secret, nonce),
      createdAt: now,
      expiresAt,
      status: "pending",
    };
    this.#requests.set(record.id, record);
    return {
      requestId: record.id,
      code: record.code,
      expiresInSec: Math.max(1, Math.ceil((expiresAt - now) / 1000)),
    };
  }

  poll(requestId: string, secret: string): PollResponse {
    this.#sweep();
    const r = this.#requests.get(requestId);
    if (!r || !constantTimeHexEquals(r.secretHash, sha256Hex((secret ?? "").trim().toLowerCase()))) {
      throw new PairingError("unknown_request", "Pedido de pareamento não encontrado.", 404);
    }

    if (r.status === "approved" && r.token) {
      const now = this.#now();
      r.deliveredAt ??= now;
      if (now - r.deliveredAt <= this.#redeliveryMs) {
        return {
          status: "approved",
          token: r.token,
          deviceId: r.deviceId,
          role: r.role,
          ...(r.user ? { user: r.user } : {}),
        };
      }
      delete r.token;
    }

    return {
      status: r.status,
      ...(r.status === "approved" && r.deviceId ? { deviceId: r.deviceId, role: r.role } : {}),
    };
  }

  ack(requestId: string, secret: string): void {
    this.#sweep();
    const r = this.#requests.get(requestId);
    if (!r || !constantTimeHexEquals(r.secretHash, sha256Hex((secret ?? "").trim().toLowerCase()))) {
      throw new PairingError("unknown_request", "Pedido de pareamento não encontrado.", 404);
    }
    delete r.token;
  }

  // ---------- Autenticação Bearer ----------

  authenticateToken(token: string): PairedDevice | null {
    if (!token || this.#devices.length === 0) return null;
    const hash = sha256Hex(token);
    const found = this.#devices.find((d) => constantTimeHexEquals(d.tokenHash, hash));
    if (!found) return null;

    const nowIso = new Date(this.#now()).toISOString();
    if (!found.lastSeenAt || Date.parse(nowIso) - Date.parse(found.lastSeenAt) > 5 * 60_000) {
      found.lastSeenAt = nowIso;
      this.#saveBestEffort();
    }
    const { tokenHash: _hash, ...pub } = found;
    return pub;
  }

  // ---------- Internos ----------

  #secretOrThrow(secret: string): ActiveSecret {
    const s = this.#secret;
    if (!s || !constantTimeHexEquals(s.hash, sha256Hex(secret))) {
      throw new PairingError("unknown_secret", "QR de pareamento desconhecido.", 404);
    }
    if (s.used) {
      throw new PairingError("secret_used", "Este QR já foi utilizado; gere um novo.", 410);
    }
    if (this.#now() > s.expiresAt) {
      throw new PairingError("secret_expired", "Este QR expirou; gere um novo.", 410);
    }
    return s;
  }

  #pendingOrThrow(requestId: string): ClaimRecord {
    this.#sweep();
    const r = this.#requests.get(requestId);
    if (!r) {
      throw new PairingError("unknown_request", "Pedido de pareamento não encontrado.", 404);
    }
    if (r.status !== "pending") {
      throw new PairingError("request_closed", `Pedido já encerrado com estado '${r.status}'.`, 409);
    }
    return r;
  }

  #sweep(): void {
    const now = this.#now();
    for (const [id, r] of this.#requests) {
      if (r.status === "pending" && now > r.expiresAt) {
        r.status = "expired";
      }
      if (now > r.expiresAt + this.#requestTtlMs) {
        this.#requests.delete(id);
      }
    }
  }

  #persist(devices: StoredDevice[]): void {
    if (!this.#file) return;
    try {
      mkdirSync(dirname(this.#file), { recursive: true, mode: 0o700 });
      const tmp = `${this.#file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
      writeFileSync(tmp, JSON.stringify({ version: 2, devices }, null, 2) + "\n", { mode: 0o600 });
      renameSync(tmp, this.#file);
      chmodSync(this.#file, 0o600);
    } catch (err) {
      throw new PairingError(
        "storage_failed",
        `Falha ao persistir devices.json: ${err instanceof Error ? err.message : String(err)}`,
        500,
      );
    }
  }

  #saveBestEffort(): void {
    try {
      this.#persist(this.#devices);
    } catch {
      // Melhor esforço apenas para lastSeenAt
    }
  }
}

// ---------- Camada HTTP Framework-Neutra (Node / Express / Fastify) ----------

export interface NeutralHttpRequest {
  method: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  remoteAddress?: string;
  /** Corpo já parseado (Express/Fastify) ou string/Buffer bruto. */
  body?: unknown;
  /** Leitor lazy para streams brutos (Node `IncomingMessage`). */
  readBody?: () => Promise<string | Buffer>;
}

export interface NeutralHttpResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

export interface PairingQrConfig {
  /** Esquema do app (ex.: `"fototeca"`). Padrão: `serverInfo.app`. */
  scheme?: string;
  /** Nome legível do servidor no QR. Padrão: `serverInfo.name`. */
  name?: string;
  /** URLs HTTPS em ordem de preferência (mesh -> LAN -> domínio próprio). */
  urls: readonly string[] | (() => readonly string[]);
  /** Fingerprint SHA-256 (obrigatório quando houver rota LAN/IP). */
  fp?: string | (() => string | undefined);
}

export interface PairingRouterOptions {
  pairing: PairingV2Server;
  serverInfo: {
    name: string;
    app: string;
    version: string;
    capabilities: string[];
  };
  /** Se configurado, `POST /v1/admin/pair/secret` também devolve `uri` (QR v2 sem segredos). */
  qr?: PairingQrConfig;
  now?: () => number;
  claimRateLimiter?: SlidingWindowRateLimiter;
  pollRateLimiter?: SlidingWindowRateLimiter;
  /** Permite autorizar rotas admin também por uma função customizada (ex.: sessão web owner). */
  isExtraAdmin?: (req: NeutralHttpRequest) => boolean;
}

export interface PairingHttpHandlerOptions extends Omit<PairingRouterOptions, "isExtraAdmin"> {
  /** Permite autorizar rotas admin também por uma função customizada (ex.: sessão web owner). */
  isExtraAdmin?: (req: IncomingMessage) => boolean;
}

export interface ExpressLikeRequest {
  method?: string;
  url?: string;
  originalUrl?: string;
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
  ip?: string;
  body?: unknown;
}

export interface ExpressLikeResponse {
  status(code: number): ExpressLikeResponse;
  set?(headers: Record<string, string>): unknown;
  setHeader?(name: string, value: string): unknown;
  json(body: unknown): unknown;
}

export type ExpressLikeNext = (err?: unknown) => void;

export interface ExpressLikeApp {
  get(path: string, handler: (req: ExpressLikeRequest, res: ExpressLikeResponse, next: ExpressLikeNext) => unknown): unknown;
  post(path: string, handler: (req: ExpressLikeRequest, res: ExpressLikeResponse, next: ExpressLikeNext) => unknown): unknown;
  delete(path: string, handler: (req: ExpressLikeRequest, res: ExpressLikeResponse, next: ExpressLikeNext) => unknown): unknown;
}

export interface FastifyLikeRequest {
  method: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  raw?: { socket?: { remoteAddress?: string } };
  body?: unknown;
}

export interface FastifyLikeReply {
  code(statusCode: number): FastifyLikeReply;
  headers(values: Record<string, string>): FastifyLikeReply;
  send(payload: unknown): unknown;
}

export interface FastifyLikeInstance {
  route(opts: {
    method: "GET" | "POST" | "DELETE";
    url: string;
    handler: (req: FastifyLikeRequest, reply: FastifyLikeReply) => Promise<unknown> | unknown;
  }): unknown;
}

const JSON_NO_STORE_HEADERS: Record<string, string> = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

function jsonResponse(status: number, body: unknown): NeutralHttpResponse {
  return { status, headers: { ...JSON_NO_STORE_HEADERS }, body };
}

async function readStreamBuffer(req: IncomingMessage, maxBytes = 16 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new PairingError("payload_too_large", "Payload excede o limite permitido.", 413);
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

async function resolveJsonBody(
  req: NeutralHttpRequest,
  maxBytes = 16 * 1024,
): Promise<Record<string, unknown>> {
  let raw = req.body;
  if (raw === undefined && req.readBody) {
    raw = await req.readBody();
  }
  if (raw === undefined || raw === null || raw === "") {
    return {};
  }
  if (Buffer.isBuffer(raw)) {
    if (raw.length === 0) return {};
    if (raw.length > maxBytes) {
      throw new PairingError("payload_too_large", "Payload excede o limite permitido.", 413);
    }
    raw = raw.toString("utf8");
  }
  if (typeof raw === "string") {
    if (Buffer.byteLength(raw, "utf8") > maxBytes) {
      throw new PairingError("payload_too_large", "Payload excede o limite permitido.", 413);
    }
    if (!raw.trim()) return {};
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      throw new PairingError("invalid_json", "Corpo JSON inválido.", 400);
    }
  }
  if (typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return {};
}

export function isAdminNeutralRequest(
  req: NeutralHttpRequest,
  pairing: PairingV2Server,
  isExtraAdmin?: (req: NeutralHttpRequest) => boolean,
): boolean {
  const xff = firstHeaderValue(req.headers, "x-forwarded-for");
  if (isLoopbackAddress(req.remoteAddress) && !xff) {
    return true;
  }
  const bearer = extractBearerFromHeaders(req.headers);
  if (bearer) {
    const device = pairing.authenticateToken(bearer);
    if (device?.role === "owner") return true;
  }
  if (isExtraAdmin?.(req)) return true;
  return false;
}

/**
 * Router framework-neutro para todas as rotas do Pareamento v2:
 * - POST /v1/pair/claim
 * - GET  /v1/pair/claim/:id
 * - POST /v1/pair/claim/:id/ack
 * - GET  /v1/pair
 * - POST /v1/admin/pair/secret
 * - GET  /v1/admin/pair/pending
 * - POST /v1/admin/pair/approve/:id
 * - POST /v1/admin/pair/deny/:id
 * - GET  /v1/admin/devices
 * - DELETE /v1/admin/devices/:id
 *
 * Retorna `NeutralHttpResponse` se a rota pertence ao Pareamento v2, ou `null` caso contrário.
 */
export function createPairingRouter(opts: PairingRouterOptions) {
  const now = opts.now ?? Date.now;
  const claimLimiter =
    opts.claimRateLimiter ?? new SlidingWindowRateLimiter(DEFAULT_CLAIM_RATE_LIMIT, 60_000, now);
  const pollLimiter =
    opts.pollRateLimiter ?? new SlidingWindowRateLimiter(DEFAULT_POLL_RATE_LIMIT, 60_000, now);

  return async function routePairingRequest(
    req: NeutralHttpRequest,
  ): Promise<NeutralHttpResponse | null> {
    const method = (req.method || "GET").toUpperCase();
    const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = parsedUrl.pathname;

    if (
      !pathname.startsWith("/v1/pair") &&
      !pathname.startsWith("/v1/admin/pair") &&
      !pathname.startsWith("/v1/admin/devices")
    ) {
      return null;
    }

    try {
      const ip = extractClientIpFromHeaders(req.remoteAddress, req.headers);

      // 1. POST /v1/pair/claim
      if (pathname === "/v1/pair/claim" && method === "POST") {
        if (!claimLimiter.allow(ip)) {
          return jsonResponse(429, {
            error: "rate_limited",
            message: "Muitas tentativas de pareamento; aguarde.",
          });
        }
        const payload = await resolveJsonBody(req);
        const result = opts.pairing.claim(payload);
        return jsonResponse(202, result);
      }

      // 2. POST /v1/pair/claim/:id/ack
      const ackMatch = /^\/v1\/pair\/claim\/([0-9a-f]{32})\/ack$/.exec(pathname);
      if (ackMatch && method === "POST") {
        if (!pollLimiter.allow(ip)) {
          return jsonResponse(429, { error: "rate_limited", message: "Muitas consultas; aguarde." });
        }
        const secret = firstHeaderValue(req.headers, "x-pair-secret") ?? "";
        opts.pairing.ack(ackMatch[1], secret);
        return jsonResponse(200, { ok: true });
      }

      // 3. GET /v1/pair/claim/:id
      const pollMatch = /^\/v1\/pair\/claim\/([0-9a-f]{32})$/.exec(pathname);
      if (pollMatch && method === "GET") {
        if (!pollLimiter.allow(ip)) {
          return jsonResponse(429, { error: "rate_limited", message: "Muitas consultas; aguarde." });
        }
        const secret =
          firstHeaderValue(req.headers, "x-pair-secret") ?? parsedUrl.searchParams.get("secret") ?? "";
        const result = opts.pairing.poll(pollMatch[1], secret);
        return jsonResponse(200, result);
      }

      // 4. GET /v1/pair (Bearer)
      if (pathname === "/v1/pair" && method === "GET") {
        const bearer = extractBearerFromHeaders(req.headers);
        const device = bearer ? opts.pairing.authenticateToken(bearer) : null;
        if (!device) {
          return jsonResponse(401, {
            error: "unauthorized",
            message: "Token de dispositivo inválido ou revogado.",
          });
        }
        return jsonResponse(200, {
          name: opts.serverInfo.name,
          app: opts.serverInfo.app,
          version: opts.serverInfo.version,
          deviceId: device.id,
          role: device.role,
          capabilities: opts.serverInfo.capabilities,
        });
      }

      // 5. Rotas administrativas
      if (pathname.startsWith("/v1/admin/")) {
        if (!isAdminNeutralRequest(req, opts.pairing, opts.isExtraAdmin)) {
          return jsonResponse(403, {
            error: "forbidden",
            message: "Acesso administrativo restrito a localhost ou owner.",
          });
        }

        if (pathname === "/v1/admin/pair/secret" && method === "POST") {
          const created = opts.pairing.createSecret();
          let uri: string | undefined;
          if (opts.qr) {
            const urls = [
              ...(typeof opts.qr.urls === "function" ? opts.qr.urls() : opts.qr.urls),
            ];
            const fp = typeof opts.qr.fp === "function" ? opts.qr.fp() : opts.qr.fp;
            if (urls.length > 0) {
              uri = buildPairingUri({
                scheme: (opts.qr.scheme ?? opts.serverInfo.app).replace(/:\/\/pair$/, ""),
                version: 2,
                name: opts.qr.name ?? opts.serverInfo.name,
                pair: created.secret,
                urls,
                ...(fp ? { fp } : {}),
              });
            }
          }
          return jsonResponse(201, uri ? { ...created, uri } : created);
        }
        if (pathname === "/v1/admin/pair/pending" && method === "GET") {
          return jsonResponse(200, { pending: opts.pairing.pending() });
        }
        const approveMatch = /^\/v1\/admin\/pair\/approve\/([0-9a-f]{32})$/.exec(pathname);
        if (approveMatch && method === "POST") {
          const body = await resolveJsonBody(req);
          const role = body.role === "friend" ? "friend" : "owner";
          const user =
            body.user && typeof body.user === "object" && !Array.isArray(body.user)
              ? (body.user as PairedUserInfo)
              : undefined;
          const device = opts.pairing.approve(approveMatch[1], { role, user });
          return jsonResponse(200, { device });
        }
        const denyMatch = /^\/v1\/admin\/pair\/deny\/([0-9a-f]{32})$/.exec(pathname);
        if (denyMatch && method === "POST") {
          opts.pairing.deny(denyMatch[1]);
          return jsonResponse(200, { ok: true });
        }
        if (pathname === "/v1/admin/devices" && method === "GET") {
          return jsonResponse(200, { devices: opts.pairing.devices() });
        }
        const revokeMatch = /^\/v1\/admin\/devices\/([0-9a-f]{16})$/.exec(pathname);
        if (revokeMatch && method === "DELETE") {
          const revoked = opts.pairing.revoke(revokeMatch[1]);
          return jsonResponse(revoked ? 200 : 404, { ok: revoked });
        }
      }

      return jsonResponse(404, { error: "not_found", message: "Rota de pareamento não encontrada." });
    } catch (err) {
      if (err instanceof PairingError) {
        return jsonResponse(err.status, { error: err.code, message: err.message });
      }
      return jsonResponse(500, {
        error: "internal_error",
        message: err instanceof Error ? err.message : "Erro interno no pareamento.",
      });
    }
  };
}

/**
 * Handler HTTP Node (`IncomingMessage`/`ServerResponse`) plugável para rotas do Pareamento v2.
 * Retorna `true` se a rota foi tratada, `false` caso contrário.
 */
export function createPairingHttpHandler(opts: PairingHttpHandlerOptions) {
  const rawMap = new WeakMap<NeutralHttpRequest, IncomingMessage>();
  const router = createPairingRouter({
    pairing: opts.pairing,
    serverInfo: opts.serverInfo,
    qr: opts.qr,
    now: opts.now,
    claimRateLimiter: opts.claimRateLimiter,
    pollRateLimiter: opts.pollRateLimiter,
    isExtraAdmin: opts.isExtraAdmin
      ? (neutralReq) => {
          const raw = rawMap.get(neutralReq);
          return raw ? opts.isExtraAdmin!(raw) : false;
        }
      : undefined,
  });

  return async function handlePairingRequest(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<boolean> {
    const neutralReq: NeutralHttpRequest = {
      method: req.method || "GET",
      url: req.url || "/",
      headers: req.headers,
      remoteAddress: req.socket?.remoteAddress,
      readBody: () => readStreamBuffer(req),
    };
    rawMap.set(neutralReq, req);

    const out = await router(neutralReq);
    if (!out) return false;
    res.writeHead(out.status, out.headers);
    res.end(JSON.stringify(out.body));
    return true;
  };
}

function sendExpressResponse(res: ExpressLikeResponse, out: NeutralHttpResponse): void {
  if (typeof res.set === "function") {
    res.set(out.headers);
  } else if (typeof res.setHeader === "function") {
    for (const [k, v] of Object.entries(out.headers)) res.setHeader(k, v);
  }
  res.status(out.status).json(out.body);
}

/** Middleware Express (4/5) para todas as rotas de Pareamento v2 (`/v1/pair*`, `/v1/admin/*`). */
export function createExpressPairingMiddleware(opts: PairingRouterOptions) {
  const router = createPairingRouter(opts);
  return async function expressPairingMiddleware(
    req: ExpressLikeRequest,
    res: ExpressLikeResponse,
    next: ExpressLikeNext,
  ): Promise<void> {
    try {
      const out = await router({
        method: req.method || "GET",
        url: req.originalUrl || req.url || "/",
        headers: req.headers,
        remoteAddress: req.socket?.remoteAddress ?? req.ip,
        body: req.body,
      });
      if (!out) {
        next();
        return;
      }
      sendExpressResponse(res, out);
    } catch (err) {
      next(err);
    }
  };
}

const CANONICAL_PAIRING_ROUTES: ReadonlyArray<{ method: "GET" | "POST" | "DELETE"; url: string }> = [
  { method: "POST", url: "/v1/pair/claim" },
  { method: "GET", url: "/v1/pair/claim/:id" },
  { method: "POST", url: "/v1/pair/claim/:id/ack" },
  { method: "GET", url: "/v1/pair" },
  { method: "POST", url: "/v1/admin/pair/secret" },
  { method: "GET", url: "/v1/admin/pair/pending" },
  { method: "POST", url: "/v1/admin/pair/approve/:id" },
  { method: "POST", url: "/v1/admin/pair/deny/:id" },
  { method: "GET", url: "/v1/admin/devices" },
  { method: "DELETE", url: "/v1/admin/devices/:id" },
];

/** Monta todas as rotas canônicas do Pareamento v2 diretamente em uma app Express. */
export function mountExpressPairingRoutes(app: ExpressLikeApp, opts: PairingRouterOptions): void {
  const middleware = createExpressPairingMiddleware(opts);
  for (const r of CANONICAL_PAIRING_ROUTES) {
    if (r.method === "GET") app.get(r.url, middleware);
    else if (r.method === "POST") app.post(r.url, middleware);
    else app.delete(r.url, middleware);
  }
}

/** Registra todas as rotas canônicas do Pareamento v2 em uma instância Fastify (4/5). */
export function registerFastifyPairingRoutes(
  fastify: FastifyLikeInstance,
  opts: PairingRouterOptions,
): void {
  const router = createPairingRouter(opts);
  for (const r of CANONICAL_PAIRING_ROUTES) {
    fastify.route({
      method: r.method,
      url: r.url,
      handler: async (req, reply) => {
        const out = await router({
          method: req.method,
          url: req.url,
          headers: req.headers,
          remoteAddress: req.raw?.socket?.remoteAddress ?? req.ip,
          body: req.body,
        });
        if (!out) {
          return reply
            .code(404)
            .headers(JSON_NO_STORE_HEADERS)
            .send({ error: "not_found", message: "Rota de pareamento não encontrada." });
        }
        return reply.code(out.status).headers(out.headers).send(out.body);
      },
    });
  }
}
