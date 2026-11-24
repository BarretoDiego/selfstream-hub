import {
  computeVerificationCode,
  constantTimeHexEquals,
  formatVerificationCode,
  generateNonce,
  parsePairingUri,
  type PairingQrPayload,
} from "./pairing.ts";
import type { ClaimStatus, DeviceRole, PairedUserInfo } from "./server.ts";
import { sortRoutesByPreference, type RouteTlsClassification } from "./tls.ts";

/**
 * Cliente de referência do Pareamento do SelfStream Hub.
 *
 * Fluxo:
 * 1. Lê e valida a URI do QR (`parsePairingUri`) e ordena rotas (Tailscale -> LAN -> Público).
 * 2. Gera `nonce` (16 hex), chama `POST /v1/pair/claim` e verifica o código de 6 dígitos
 *    localmente — aborta imediatamente se divergir do servidor (proteção MITM).
 * 3. Notifica a UI com o código formatado ("625 877") e faz polling a cada 1.5s em
 *    `GET /v1/pair/claim/<requestId>` com `X-Pair-Secret: <pair>`.
 * 4. Ao receber o token, persiste via callback `persistToken` e confirma com
 *    `POST /v1/pair/claim/<requestId>/ack`.
 * 5. Valida o pareamento via `GET /v1/pair` com `Authorization: Bearer <token>`.
 */

export type FetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
    redirect?: "error";
  },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export interface PairingClientOptions {
  /** Implementação de fetch (em clientes nativos, aplica pinagem `fp` para rotas LAN). */
  fetch?: FetchLike;
  /** Transporte LAN que verifica o SHA-256 do certificado folha antes de enviar dados. */
  pinnedFetch?: (route: RouteTlsClassification, fingerprint: string) => FetchLike;
  /** Permite desabilitar a exigência de HTTPS apenas em testes locais controlados. */
  allowInsecureHttpForTests?: boolean;
  /** Intervalo de polling em ms (padrão: 1500ms). */
  pollIntervalMs?: number;
  /** Timeout total de espera pela aprovação em ms (padrão: 120_000ms). */
  timeoutMs?: number;
  /** Função de espera injetável para testes determinísticos. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Função geradora de nonce injetável para testes determinísticos. */
  generateNonce?: () => string;
}

export interface StartClaimInput {
  baseUrl: string;
  secret: string;
  device: string;
  platform?: string;
  signal?: AbortSignal;
}

export interface StartedClaim {
  baseUrl: string;
  secret: string;
  requestId: string;
  nonce: string;
  code: string;
  formattedCode: string;
  expiresInSec: number;
}

export interface CompletedPairing {
  baseUrl: string;
  token: string;
  deviceId: string;
  role: DeviceRole;
  user?: PairedUserInfo;
  server?: PairVerificationResult;
}

export interface PairVerificationResult {
  name: string;
  app: string;
  version: string;
  deviceId: string;
  role: DeviceRole;
  capabilities: string[];
}

export class PairingClientError extends Error {
  readonly code: string;
  readonly status?: number;

  constructor(code: string, message: string, status?: number) {
    super(message);
    this.name = "PairingClientError";
    this.code = code;
    this.status = status;
  }
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new PairingClientError("aborted", "Pareamento cancelado pelo usuário."));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new PairingClientError("aborted", "Pareamento cancelado pelo usuário."));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export class PairingV2Client {
  readonly #fetch: FetchLike;
  readonly #pinnedFetch?: PairingClientOptions["pinnedFetch"];
  readonly #pollIntervalMs: number;
  readonly #timeoutMs: number;
  readonly #sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly #nonceFn: () => string;

  constructor(opts: PairingClientOptions = {}) {
    const transport = opts.fetch ?? globalThis.fetch;
    this.#fetch = (url, init) => transport(url, { ...init, redirect: "error" });
    this.#pinnedFetch = opts.pinnedFetch;
    this.#pollIntervalMs = opts.pollIntervalMs ?? 1500;
    this.#timeoutMs = opts.timeoutMs ?? 120_000;
    this.#sleep = opts.sleep ?? defaultSleep;
    this.#nonceFn = opts.generateNonce ?? generateNonce;
  }

  /** Analisa o QR e devolve payload + rotas ordenadas com sua política TLS (Tailscale ou Headscale). */
  parseQr(
    uri: string,
    opts?: { meshDnsSuffix?: string },
  ): { payload: PairingQrPayload; routes: RouteTlsClassification[] } {
    const payload = parsePairingUri(uri);
    const routes = sortRoutesByPreference(payload.urls, opts);
    return { payload, routes };
  }

  /** Passo 1: envia o claim e valida localmente o código de 6 dígitos. */
  async startClaim(input: StartClaimInput): Promise<StartedClaim> {
    const baseUrl = input.baseUrl.replace(/\/$/, "");
    const nonce = this.#nonceFn();
    const expectedCode = computeVerificationCode(input.secret, nonce);

    const res = await this.#fetch(`${baseUrl}/v1/pair/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: input.secret,
        device: input.device,
        ...(input.platform ? { platform: input.platform } : {}),
        nonce,
      }),
      signal: input.signal,
    });

    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new PairingClientError(
        typeof data.error === "string" ? data.error : "claim_failed",
        typeof data.message === "string" ? data.message : `Falha no claim (HTTP ${res.status}).`,
        res.status,
      );
    }

    const requestId = typeof data.requestId === "string" ? data.requestId : "";
    const serverCode = typeof data.code === "string" ? data.code : "";
    const expiresInSec = typeof data.expiresInSec === "number" ? data.expiresInSec : 120;

    if (!requestId || !/^\d{6}$/.test(serverCode)) {
      throw new PairingClientError("malformed_response", "Servidor devolveu resposta de claim inválida.");
    }

    // Proteção obrigatória: aborta imediatamente se o código divergir
    if (!constantTimeHexEquals(expectedCode, serverCode)) {
      throw new PairingClientError(
        "code_mismatch",
        `Código de verificação divergente (esperado ${expectedCode}, servidor retornou ${serverCode}). Abortando por segurança.`,
      );
    }

    return {
      baseUrl,
      secret: input.secret,
      requestId,
      nonce,
      code: expectedCode,
      formattedCode: formatVerificationCode(expectedCode),
      expiresInSec,
    };
  }

  /** Passo 3: consulta o estado do claim até aprovação, recusa, expiração ou timeout. */
  async pollUntilResolved(
    claim: Pick<StartedClaim, "baseUrl" | "secret" | "requestId">,
    opts: { signal?: AbortSignal; persistToken?: (token: string) => Promise<void> | void } = {},
  ): Promise<CompletedPairing> {
    const deadline = Date.now() + this.#timeoutMs;
    const baseUrl = claim.baseUrl.replace(/\/$/, "");

    while (Date.now() <= deadline) {
      if (opts.signal?.aborted) {
        throw new PairingClientError("aborted", "Pareamento cancelado pelo usuário.");
      }

      const res = await this.#fetch(`${baseUrl}/v1/pair/claim/${claim.requestId}`, {
        method: "GET",
        headers: { "X-Pair-Secret": claim.secret },
        signal: opts.signal,
      });

      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        throw new PairingClientError(
          typeof data.error === "string" ? data.error : "poll_failed",
          typeof data.message === "string" ? data.message : `Falha ao consultar pareamento (HTTP ${res.status}).`,
          res.status,
        );
      }

      const status = data.status as ClaimStatus | undefined;
      if (status === "denied") {
        throw new PairingClientError("denied", "Pedido de pareamento recusado no servidor.");
      }
      if (status === "expired") {
        throw new PairingClientError("expired", "Pedido de pareamento expirou antes da aprovação.");
      }
      if (status === "approved") {
        const token = typeof data.token === "string" ? data.token : "";
        const deviceId = typeof data.deviceId === "string" ? data.deviceId : "";
        const role: DeviceRole = data.role === "friend" ? "friend" : "owner";
        const user =
          data.user && typeof data.user === "object" && !Array.isArray(data.user)
            ? (data.user as PairedUserInfo)
            : undefined;
        if (!token) {
          throw new PairingClientError(
            "token_unavailable",
            "Pareamento aprovado, mas o token já expirou da janela de entrega.",
          );
        }

        // Persiste antes de enviar ack ao servidor
        if (opts.persistToken) {
          await opts.persistToken(token);
        }
        await this.ack(baseUrl, claim.requestId, claim.secret, opts.signal);

        return { baseUrl, token, deviceId, role, ...(user ? { user } : {}) };
      }

      await this.#sleep(this.#pollIntervalMs, opts.signal);
    }

    throw new PairingClientError("timeout", "Tempo esgotado aguardando aprovação no servidor.");
  }

  /** Confirma persistência do token para o servidor limpar a cópia em memória. */
  async ack(
    baseUrl: string,
    requestId: string,
    secret: string,
    signal?: AbortSignal,
  ): Promise<void> {
    const res = await this.#fetch(`${baseUrl.replace(/\/$/, "")}/v1/pair/claim/${requestId}/ack`, {
      method: "POST",
      headers: { "X-Pair-Secret": secret },
      signal,
    });
    if (!res.ok) {
      throw new PairingClientError("ack_failed", `Falha ao confirmar recebimento do token (HTTP ${res.status}).`, res.status);
    }
  }

  /** Passo 4: confirma o pareamento autenticado via GET /v1/pair. */
  async verify(baseUrl: string, token: string, signal?: AbortSignal): Promise<PairVerificationResult> {
    const res = await this.#fetch(`${baseUrl.replace(/\/$/, "")}/v1/pair`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      signal,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new PairingClientError(
        typeof data.error === "string" ? data.error : "verify_failed",
        typeof data.message === "string" ? data.message : `Falha ao verificar token (HTTP ${res.status}).`,
        res.status,
      );
    }
    return {
      name: String(data.name ?? ""),
      app: String(data.app ?? ""),
      version: String(data.version ?? ""),
      deviceId: String(data.deviceId ?? ""),
      role: data.role === "friend" ? "friend" : "owner",
      capabilities: Array.isArray(data.capabilities)
        ? data.capabilities.filter((c): c is string => typeof c === "string")
        : [],
    };
  }

  /**
   * Fluxo completo a partir de uma lista de URLs (ou URI QR): tenta a primeira rota
   * alcançável, notifica o código para exibição na UI, aguarda aprovação, persiste o
   * token, envia ack e confirma com GET /v1/pair.
   */
  async pairFromQr(opts: {
    uri: string;
    meshDnsSuffix?: string;
    device: string;
    platform?: string;
    onCode?: (claim: StartedClaim) => void;
    persistToken?: (token: string, route: RouteTlsClassification) => Promise<void> | void;
    signal?: AbortSignal;
  }): Promise<CompletedPairing> {
    const { payload, routes } = this.parseQr(opts.uri, { meshDnsSuffix: opts.meshDnsSuffix });
    let lastError: unknown;

    for (const route of routes) {
      try {
        let client: PairingV2Client = this;
        if (route.requiresFingerprint) {
          if (!this.#pinnedFetch || !payload.fp) {
            throw new PairingClientError("pinning_unavailable", "A rota LAN exige transporte com pinagem TLS.");
          }
          client = new PairingV2Client({
            fetch: this.#pinnedFetch(route, payload.fp),
            pollIntervalMs: this.#pollIntervalMs,
            timeoutMs: this.#timeoutMs,
            sleep: this.#sleep,
            generateNonce: this.#nonceFn,
          });
        }
        const started = await client.startClaim({
          baseUrl: route.url,
          secret: payload.pair,
          device: opts.device,
          platform: opts.platform,
          signal: opts.signal,
        });
        opts.onCode?.(started);
        const completed = await client.pollUntilResolved(started, {
          signal: opts.signal,
          persistToken: opts.persistToken
            ? (token) => opts.persistToken!(token, route)
            : undefined,
        });
        const server = await client.verify(route.url, completed.token, opts.signal);
        return { ...completed, server };
      } catch (err) {
        if (
          err instanceof PairingClientError &&
          ["code_mismatch", "denied", "expired", "aborted", "secret_used", "secret_expired"].includes(
            err.code,
          )
        ) {
          throw err;
        }
        lastError = err;
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new PairingClientError("unreachable", "Nenhuma rota do QR pôde ser alcançada.");
  }
}
