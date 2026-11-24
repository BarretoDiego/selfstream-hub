import { createHash, randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname } from "node:path";
import {
  computeVerificationCode,
  constantTimeHexEquals,
  generateDeviceToken,
  generatePairSecret,
  NONCE_HEX_RE,
  SECRET_HEX_RE,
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

const sha256Hex = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");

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

/**
 * Extrai o IP do cliente respeitando o último salto de `X-Forwarded-For` quando
 * a conexão vem de loopback (ex.: atrás de `tailscale serve`).
 */
export function extractClientIp(req: IncomingMessage): string {
  const remote = req.socket?.remoteAddress || "127.0.0.1";
  const isLoopbackRemote =
    remote === "127.0.0.1" || remote === "::1" || remote === "::ffff:127.0.0.1";
  const xff = req.headers["x-forwarded-for"];
  if (isLoopbackRemote && typeof xff === "string" && xff.trim()) {
    const hops = xff
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (hops.length > 0) return hops[hops.length - 1];
  }
  return remote;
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
      platform: typeof input.platform === "string" && input.platform.trim()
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

export interface PairingHttpHandlerOptions {
  pairing: PairingV2Server;
  serverInfo: {
    name: string;
    app: string;
    version: string;
    capabilities: string[];
  };
  now?: () => number;
  claimRateLimiter?: SlidingWindowRateLimiter;
  pollRateLimiter?: SlidingWindowRateLimiter;
  /** Permite autorizar rotas admin também por uma função customizada (ex.: sessão web owner). */
  isExtraAdmin?: (req: IncomingMessage) => boolean;
}

async function readJsonBody(req: IncomingMessage, maxBytes = 16 * 1024): Promise<Record<string, unknown>> {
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
  if (total === 0) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    throw new PairingError("invalid_json", "Corpo JSON inválido.", 400);
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): true {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
  return true;
}

function extractBearer(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  if (typeof header !== "string") return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

/**
 * Handler HTTP plugável para rotas do Pareamento v2:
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
 * Retorna `true` se a rota foi tratada, `false` caso contrário.
 */
export function createPairingHttpHandler(opts: PairingHttpHandlerOptions) {
  const now = opts.now ?? Date.now;
  const claimLimiter =
    opts.claimRateLimiter ?? new SlidingWindowRateLimiter(DEFAULT_CLAIM_RATE_LIMIT, 60_000, now);
  const pollLimiter =
    opts.pollRateLimiter ?? new SlidingWindowRateLimiter(DEFAULT_POLL_RATE_LIMIT, 60_000, now);

  const isAdmin = (req: IncomingMessage): boolean => {
    const remote = req.socket?.remoteAddress;
    // Loopback direto sem X-Forwarded-For vindo de proxy externo
    if (isLoopbackAddress(remote) && !req.headers["x-forwarded-for"]) {
      return true;
    }
    const bearer = extractBearer(req);
    if (bearer) {
      const device = opts.pairing.authenticateToken(bearer);
      if (device?.role === "owner") return true;
    }
    if (opts.isExtraAdmin?.(req)) return true;
    return false;
  };

  return async function handlePairingRequest(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<boolean> {
    const method = req.method || "GET";
    const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = parsedUrl.pathname;

    if (!pathname.startsWith("/v1/pair") && !pathname.startsWith("/v1/admin/pair") && !pathname.startsWith("/v1/admin/devices")) {
      return false;
    }

    try {
      const ip = extractClientIp(req);

      // 1. POST /v1/pair/claim
      if (pathname === "/v1/pair/claim" && method === "POST") {
        if (!claimLimiter.allow(ip)) {
          return sendJson(res, 429, { error: "rate_limited", message: "Muitas tentativas de pareamento; aguarde." });
        }
        const payload = await readJsonBody(req);
        const result = opts.pairing.claim(payload);
        return sendJson(res, 202, result);
      }

      // 2. POST /v1/pair/claim/:id/ack
      const ackMatch = /^\/v1\/pair\/claim\/([0-9a-f]{32})\/ack$/.exec(pathname);
      if (ackMatch && method === "POST") {
        if (!pollLimiter.allow(ip)) {
          return sendJson(res, 429, { error: "rate_limited", message: "Muitas consultas; aguarde." });
        }
        const secret = String(req.headers["x-pair-secret"] || "");
        opts.pairing.ack(ackMatch[1], secret);
        return sendJson(res, 200, { ok: true });
      }

      // 3. GET /v1/pair/claim/:id
      const pollMatch = /^\/v1\/pair\/claim\/([0-9a-f]{32})$/.exec(pathname);
      if (pollMatch && method === "GET") {
        if (!pollLimiter.allow(ip)) {
          return sendJson(res, 429, { error: "rate_limited", message: "Muitas consultas; aguarde." });
        }
        const secret = String(req.headers["x-pair-secret"] || parsedUrl.searchParams.get("secret") || "");
        const result = opts.pairing.poll(pollMatch[1], secret);
        return sendJson(res, 200, result);
      }

      // 4. GET /v1/pair (Bearer)
      if (pathname === "/v1/pair" && method === "GET") {
        const bearer = extractBearer(req);
        const device = bearer ? opts.pairing.authenticateToken(bearer) : null;
        if (!device) {
          return sendJson(res, 401, { error: "unauthorized", message: "Token de dispositivo inválido ou revogado." });
        }
        return sendJson(res, 200, {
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
        if (!isAdmin(req)) {
          return sendJson(res, 403, { error: "forbidden", message: "Acesso administrativo restrito a localhost ou owner." });
        }

        if (pathname === "/v1/admin/pair/secret" && method === "POST") {
          return sendJson(res, 201, opts.pairing.createSecret());
        }
        if (pathname === "/v1/admin/pair/pending" && method === "GET") {
          return sendJson(res, 200, { pending: opts.pairing.pending() });
        }
        const approveMatch = /^\/v1\/admin\/pair\/approve\/([0-9a-f]{32})$/.exec(pathname);
        if (approveMatch && method === "POST") {
          const body = await readJsonBody(req);
          const role = body.role === "friend" ? "friend" : "owner";
          const user =
            body.user && typeof body.user === "object" && !Array.isArray(body.user)
              ? (body.user as PairedUserInfo)
              : undefined;
          const device = opts.pairing.approve(approveMatch[1], { role, user });
          return sendJson(res, 200, { device });
        }
        const denyMatch = /^\/v1\/admin\/pair\/deny\/([0-9a-f]{32})$/.exec(pathname);
        if (denyMatch && method === "POST") {
          opts.pairing.deny(denyMatch[1]);
          return sendJson(res, 200, { ok: true });
        }
        if (pathname === "/v1/admin/devices" && method === "GET") {
          return sendJson(res, 200, { devices: opts.pairing.devices() });
        }
        const revokeMatch = /^\/v1\/admin\/devices\/([0-9a-f]{16})$/.exec(pathname);
        if (revokeMatch && method === "DELETE") {
          const revoked = opts.pairing.revoke(revokeMatch[1]);
          return sendJson(res, revoked ? 200 : 404, { ok: revoked });
        }
      }

      return sendJson(res, 404, { error: "not_found", message: "Rota de pareamento não encontrada." });
    } catch (err) {
      if (err instanceof PairingError) {
        return sendJson(res, err.status, { error: err.code, message: err.message });
      }
      return sendJson(res, 500, {
        error: "internal_error",
        message: err instanceof Error ? err.message : "Erro interno no pareamento.",
      });
    }
  };
}
