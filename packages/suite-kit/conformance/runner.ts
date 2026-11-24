import {
  SUITE_MANIFEST_PATH,
  validateServiceManifest,
  type SuiteServiceManifest,
} from "../discovery/manifest.ts";
import {
  buildPairingUri,
  computeVerificationCode,
  DEVICE_TOKEN_HEX_RE,
  generateNonce,
  parsePairingUri,
  SECRET_HEX_RE,
} from "../pairing-v2/pairing.ts";

/**
 * Suíte de conformidade black-box para qualquer servidor HTTP da Barreto Personal Suite
 * (Node, Python, Go, Rust, Kotlin, Swift).
 *
 * Valida:
 * - GET /.well-known/suite-service.json (schema, pairing.version=2, license, sem segredos)
 * - GET <manifest.healthPath> (HTTP 200 + saúde ok)
 * - GET /v1/pair sem Bearer -> 401
 * - Com `demo: true` (DEMO_MODE=1):
 *   1. Início: POST /v1/admin/pair/secret
 *   2. QR payload: valida URI retornada (ou round-trip canônico sem segredos)
 *   3. Claim + confirmação 6 dígitos HMAC-SHA256
 *   4. Pending + aprovação admin
 *   5. Poll (entrega do token 64-hex) + ack (limpeza em memória)
 *   6. Segredo uso único (reuso rejeitado)
 *   7. Chamada autenticada (GET /v1/pair com Bearer)
 *   8. Revogação individual (DELETE /v1/admin/devices/:id)
 *   9. Token revogado rejeitado (GET /v1/pair -> 401)
 */

export type ConformanceFetch = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
    redirect?: "error" | "follow" | "manual";
  },
) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
}>;

export interface ConformanceOptions {
  /** URL base pública/serviço (ex.: `https://homelab.mesh.example.com:8480` ou `http://127.0.0.1:4880`). */
  url: string;
  /** URL base administrativa para endpoints `/v1/admin/*` (padrão: igual a `url`). */
  adminUrl?: string;
  /** Token Bearer de owner opcional para chamadas admin quando fora de loopback. */
  adminToken?: string;
  /** Executa o fluxo completo de Pareamento v2 em DEMO_MODE (início -> revogação). */
  demo?: boolean;
  /** Se informado, exige que `manifest.app === expectedApp`. */
  expectedApp?: string;
  /** Timeout por requisição HTTP em ms (padrão: 10000). */
  timeoutMs?: number;
  /** Implementação de fetch injetável para testes unitários. */
  fetch?: ConformanceFetch;
}

export interface ConformanceCheckResult {
  id: string;
  name: string;
  passed: boolean;
  durationMs: number;
  details?: string;
  error?: string;
}

export interface ConformanceReport {
  ok: boolean;
  url: string;
  adminUrl: string;
  demo: boolean;
  startedAt: string;
  durationMs: number;
  summary: {
    total: number;
    passed: number;
    failed: number;
  };
  manifest?: SuiteServiceManifest;
  checks: ConformanceCheckResult[];
}

function normalizeBaseUrl(raw: string): string {
  const parsed = new URL(raw);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`URL inválida (${raw}): esperado http:// ou https://`);
  }
  return parsed.toString().replace(/\/$/, "");
}

async function requestJson(
  fetchImpl: ConformanceFetch,
  url: string,
  opts: {
    method?: string;
    headers?: Record<string, string>;
    body?: unknown;
    timeoutMs: number;
  },
): Promise<{ status: number; ok: boolean; json: Record<string, unknown> | null; rawText: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  try {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    let serializedBody: string | undefined;
    if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json";
      serializedBody = JSON.stringify(opts.body);
    }
    const res = await fetchImpl(url, {
      method: opts.method ?? "GET",
      headers,
      body: serializedBody,
      signal: controller.signal,
      redirect: "error",
    });
    const rawText = await res.text();
    let json: Record<string, unknown> | null = null;
    if (rawText.trim()) {
      try {
        const parsed = JSON.parse(rawText);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          json = parsed as Record<string, unknown>;
        }
      } catch {
        json = null;
      }
    }
    return { status: res.status, ok: res.ok, json, rawText };
  } finally {
    clearTimeout(timer);
  }
}

export async function runConformanceSuite(opts: ConformanceOptions): Promise<ConformanceReport> {
  const suiteStarted = Date.now();
  const baseUrl = normalizeBaseUrl(opts.url);
  const adminUrl = normalizeBaseUrl(opts.adminUrl ?? opts.url);
  const demo = Boolean(opts.demo);
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const fetchImpl: ConformanceFetch =
    opts.fetch ?? (globalThis.fetch as unknown as ConformanceFetch);

  const adminHeaders: Record<string, string> = opts.adminToken
    ? { Authorization: `Bearer ${opts.adminToken}` }
    : {};

  const checks: ConformanceCheckResult[] = [];
  let manifest: SuiteServiceManifest | undefined;

  async function runCheck<T>(
    id: string,
    name: string,
    fn: () => Promise<{ details?: string; value?: T }>,
  ): Promise<{ ok: boolean; value?: T }> {
    const t0 = Date.now();
    try {
      const res = await fn();
      checks.push({
        id,
        name,
        passed: true,
        durationMs: Date.now() - t0,
        ...(res.details ? { details: res.details } : {}),
      });
      return { ok: true, value: res.value };
    } catch (err) {
      checks.push({
        id,
        name,
        passed: false,
        durationMs: Date.now() - t0,
        error: err instanceof Error ? err.message : String(err),
      });
      return { ok: false };
    }
  }

  // 1. GET /.well-known/suite-service.json
  const manifestRes = await runCheck(
    "manifest.fetch",
    `GET ${SUITE_MANIFEST_PATH}`,
    async () => {
      const res = await requestJson(fetchImpl, `${baseUrl}${SUITE_MANIFEST_PATH}`, { timeoutMs });
      if (res.status !== 200) {
        throw new Error(`Esperado HTTP 200, recebido ${res.status}`);
      }
      if (!res.json) {
        throw new Error("Resposta do manifesto não é um objeto JSON válido");
      }
      return {
        details: `app=${String(res.json.app ?? "?")} version=${String(res.json.version ?? "?")}`,
        value: res.json,
      };
    },
  );

  // 2. Validação do contrato do manifesto (campos, pairing.version=2, license, sem segredos)
  if (manifestRes.ok && manifestRes.value) {
    const rawManifest = manifestRes.value;
    const validRes = await runCheck(
      "manifest.contract",
      "Contrato do manifesto (schema, pairing v2, license, sem segredos)",
      async () => {
        const validation = validateServiceManifest(rawManifest);
        if (!validation.valid) {
          throw new Error(validation.errors.join("; "));
        }
        const m = rawManifest as unknown as SuiteServiceManifest;
        if (opts.expectedApp && m.app !== opts.expectedApp) {
          throw new Error(`Manifesto declara app='${m.app}', esperado '${opts.expectedApp}'`);
        }
        return {
          details: `${m.displayName} (${m.app} v${m.version}, pairing v${m.pairing.version}, license=${m.license}, capabilities=${m.capabilities.length})`,
          value: m,
        };
      },
    );
    if (validRes.ok && validRes.value) {
      manifest = validRes.value;
    }
  }

  // 3. GET <healthPath>
  const healthPath = manifest?.healthPath ?? "/healthz";
  await runCheck("health.check", `GET ${healthPath}`, async () => {
    const res = await requestJson(fetchImpl, `${baseUrl}${healthPath}`, { timeoutMs });
    if (res.status !== 200) {
      throw new Error(`Esperado HTTP 200 em ${healthPath}, recebido ${res.status}`);
    }
    if (res.json && res.json.ok === false) {
      throw new Error(`Endpoint ${healthPath} retornou { ok: false }`);
    }
    const okFlag = res.json?.ok === true || res.json?.status === "ok";
    if (!okFlag) {
      throw new Error(`Esperado JSON com ok:true ou status:"ok" em ${healthPath}`);
    }
    return { details: `HTTP 200 (${JSON.stringify(res.json)})` };
  });

  // 4. GET /v1/pair sem Bearer deve ser rejeitado (401)
  await runCheck(
    "pairing.unauthenticated",
    "GET /v1/pair sem Bearer rejeitado (401)",
    async () => {
      const res = await requestJson(fetchImpl, `${baseUrl}/v1/pair`, { timeoutMs });
      if (res.status !== 401) {
        throw new Error(`Esperado HTTP 401 sem Authorization, recebido ${res.status}`);
      }
      return { details: "HTTP 401 unauthorized" };
    },
  );

  // 5. Fluxo completo em DEMO_MODE
  if (demo) {
    const claimPath = manifest?.pairing.claimPath ?? "/v1/pair/claim";
    const expectedScheme = (manifest?.pairing.scheme ?? `${manifest?.app ?? "suite"}://pair`).replace(
      /:\/\/pair$/,
      "",
    );

    // 5.1 Início: criar segredo efêmero
    const secretCheck = await runCheck(
      "demo.secret.create",
      "POST /v1/admin/pair/secret (início do pareamento)",
      async () => {
        const res = await requestJson(fetchImpl, `${adminUrl}/v1/admin/pair/secret`, {
          method: "POST",
          headers: adminHeaders,
          timeoutMs,
        });
        if (res.status !== 201 && res.status !== 200) {
          throw new Error(`Esperado HTTP 201/200, recebido ${res.status}: ${res.rawText.slice(0, 200)}`);
        }
        const secret = typeof res.json?.secret === "string" ? res.json.secret.trim().toLowerCase() : "";
        if (!SECRET_HEX_RE.test(secret)) {
          throw new Error("Resposta não contém segredo efêmero de 32 hex chars em `secret`");
        }
        const uri =
          typeof res.json?.uri === "string"
            ? res.json.uri
            : typeof res.json?.qrUri === "string"
              ? res.json.qrUri
              : undefined;
        return {
          details: uri ? "segredo 32-hex + uri QR emitidos" : "segredo 32-hex emitido",
          value: { secret, uri },
        };
      },
    );

    if (secretCheck.ok && secretCheck.value) {
      const { secret, uri: serverUri } = secretCheck.value;

      // 5.2 Validação do payload QR (sem segredos/tokens mestres)
      await runCheck(
        "demo.qr.payload",
        "Validação do QR payload (v=2, sem segredos, política TLS)",
        async () => {
          if (serverUri) {
            const parsed = parsePairingUri(serverUri);
            if (parsed.pair !== secret) {
              throw new Error("Parâmetro `pair` no QR difere do segredo emitido");
            }
            if (manifest && parsed.scheme !== expectedScheme) {
              throw new Error(
                `Esquema do QR ('${parsed.scheme}') difere do manifesto ('${expectedScheme}')`,
              );
            }
            return {
              details: `URI do servidor válida (${parsed.scheme}://pair, ${parsed.urls.length} rota(s))`,
            };
          }

          // Fallback quando servidor local HTTP não emitiu `uri`: valida construção + parse canônico
          const syntheticUrl = baseUrl.startsWith("https://")
            ? baseUrl
            : "https://demo.mesh.invalid:8480";
          const built = buildPairingUri({
            scheme: expectedScheme,
            version: 2,
            name: manifest?.displayName ?? "Suite Demo",
            pair: secret,
            urls: [syntheticUrl],
          });
          const parsed = parsePairingUri(built);
          if (parsed.pair !== secret) {
            throw new Error("Round-trip de QR falhou na conferência do segredo efêmero");
          }
          return {
            details: `payload QR canônico válido (${parsed.scheme}://pair; servidor não retornou campo 'uri')`,
          };
        },
      );

      // 5.3 Claim + confirmação de código 6 dígitos HMAC-SHA256
      const nonce = generateNonce();
      const expectedCode = computeVerificationCode(secret, nonce);
      const claimCheck = await runCheck(
        "demo.claim.code",
        `POST ${claimPath} + código HMAC-SHA256 de 6 dígitos`,
        async () => {
          const res = await requestJson(fetchImpl, `${baseUrl}${claimPath}`, {
            method: "POST",
            body: {
              secret,
              device: "suite-conformance",
              platform: "cli",
              nonce,
            },
            timeoutMs,
          });
          if (res.status !== 202 && res.status !== 200 && res.status !== 201) {
            throw new Error(`Esperado HTTP 202, recebido ${res.status}: ${res.rawText.slice(0, 200)}`);
          }
          const requestId = typeof res.json?.requestId === "string" ? res.json.requestId : "";
          const code = typeof res.json?.code === "string" ? res.json.code : "";
          if (!requestId) {
            throw new Error("Resposta do claim não retornou `requestId`");
          }
          if (code !== expectedCode) {
            throw new Error(
              `Código de 6 dígitos divergente: esperado ${expectedCode}, servidor retornou ${code || "(vazio)"}`,
            );
          }
          return {
            details: `requestId=${requestId.slice(0, 8)}… code=${code} (HMAC-SHA256 ok)`,
            value: { requestId, code },
          };
        },
      );

      if (claimCheck.ok && claimCheck.value) {
        const { requestId, code } = claimCheck.value;

        // 5.4 Pending + Aprovação admin
        const approveCheck = await runCheck(
          "demo.admin.approve",
          "Pending + POST /v1/admin/pair/approve/:id",
          async () => {
            const pendRes = await requestJson(fetchImpl, `${adminUrl}/v1/admin/pair/pending`, {
              headers: adminHeaders,
              timeoutMs,
            });
            if (pendRes.status !== 200 || !Array.isArray(pendRes.json?.pending)) {
              throw new Error(`GET /v1/admin/pair/pending falhou (HTTP ${pendRes.status})`);
            }
            const found = (pendRes.json.pending as Array<Record<string, unknown>>).find(
              (p) => p.requestId === requestId && p.code === code,
            );
            if (!found) {
              throw new Error("Claim recém-criado não apareceu em /v1/admin/pair/pending com o código esperado");
            }

            const appRes = await requestJson(
              fetchImpl,
              `${adminUrl}/v1/admin/pair/approve/${requestId}`,
              {
                method: "POST",
                headers: adminHeaders,
                body: { role: "owner" },
                timeoutMs,
              },
            );
            if (appRes.status !== 200) {
              throw new Error(`Aprovação falhou (HTTP ${appRes.status}): ${appRes.rawText.slice(0, 200)}`);
            }
            return { details: "claim listado em pending e aprovado como owner" };
          },
        );

        if (approveCheck.ok) {
          // 5.5 Poll (token) + Ack (limpeza de cópia em memória)
          const pollCheck = await runCheck(
            "demo.token.poll_and_ack",
            "GET /v1/pair/claim/:id (token) + POST .../ack",
            async () => {
              const pollRes = await requestJson(
                fetchImpl,
                `${baseUrl}/v1/pair/claim/${requestId}`,
                {
                  headers: { "X-Pair-Secret": secret },
                  timeoutMs,
                },
              );
              if (pollRes.status !== 200) {
                throw new Error(`Poll falhou (HTTP ${pollRes.status})`);
              }
              if (pollRes.json?.status !== "approved") {
                throw new Error(`Esperado status="approved", recebido "${String(pollRes.json?.status)}"`);
              }
              const token = typeof pollRes.json.token === "string" ? pollRes.json.token : "";
              const deviceId = typeof pollRes.json.deviceId === "string" ? pollRes.json.deviceId : "";
              if (!DEVICE_TOKEN_HEX_RE.test(token)) {
                throw new Error("Token entregue não é um hex válido de 64 caracteres");
              }
              if (!deviceId) {
                throw new Error("Resposta aprovada não retornou `deviceId`");
              }

              const ackRes = await requestJson(
                fetchImpl,
                `${baseUrl}/v1/pair/claim/${requestId}/ack`,
                {
                  method: "POST",
                  headers: { "X-Pair-Secret": secret },
                  timeoutMs,
                },
              );
              if (ackRes.status !== 200) {
                throw new Error(`Ack falhou (HTTP ${ackRes.status})`);
              }

              const afterAck = await requestJson(
                fetchImpl,
                `${baseUrl}/v1/pair/claim/${requestId}`,
                {
                  headers: { "X-Pair-Secret": secret },
                  timeoutMs,
                },
              );
              if (afterAck.status === 200 && afterAck.json?.token !== undefined) {
                throw new Error("Servidor ainda retornou `token` em claro após /ack");
              }

              return {
                details: `deviceId=${deviceId}, token 64-hex entregue e limpo após ack`,
                value: { token, deviceId },
              };
            },
          );

          // 5.6 Segredo uso único (reuso após aprovação deve falhar com 410)
          await runCheck(
            "demo.secret.single_use",
            "Reuso do segredo após aprovação rejeitado (410)",
            async () => {
              const reuseRes = await requestJson(fetchImpl, `${baseUrl}${claimPath}`, {
                method: "POST",
                body: {
                  secret,
                  device: "replay-probe",
                  nonce: generateNonce(),
                },
                timeoutMs,
              });
              if (reuseRes.status !== 410 && reuseRes.status !== 404 && reuseRes.status !== 400) {
                throw new Error(`Esperado HTTP 410 (secret_used), recebido ${reuseRes.status}`);
              }
              return { details: `HTTP ${reuseRes.status} (${String(reuseRes.json?.error ?? "rejected")})` };
            },
          );

          if (pollCheck.ok && pollCheck.value) {
            const { token, deviceId } = pollCheck.value;

            // 5.7 Chamada autenticada com Bearer token
            await runCheck(
              "demo.auth.call",
              "GET /v1/pair autenticado com Bearer token",
              async () => {
                const res = await requestJson(fetchImpl, `${baseUrl}/v1/pair`, {
                  headers: { Authorization: `Bearer ${token}` },
                  timeoutMs,
                });
                if (res.status !== 200) {
                  throw new Error(`Esperado HTTP 200, recebido ${res.status}`);
                }
                if (manifest && res.json?.app !== manifest.app) {
                  throw new Error(
                    `GET /v1/pair retornou app='${String(res.json?.app)}', esperado '${manifest.app}'`,
                  );
                }
                if (res.json?.deviceId !== deviceId) {
                  throw new Error(
                    `GET /v1/pair retornou deviceId='${String(res.json?.deviceId)}', esperado '${deviceId}'`,
                  );
                }
                return {
                  details: `app=${String(res.json?.app)} deviceId=${deviceId} role=${String(res.json?.role)}`,
                };
              },
            );

            // 5.8 Revogação individual do aparelho
            const revokeCheck = await runCheck(
              "demo.device.revoke",
              `DELETE /v1/admin/devices/${deviceId} (revogação)`,
              async () => {
                const res = await requestJson(
                  fetchImpl,
                  `${adminUrl}/v1/admin/devices/${deviceId}`,
                  {
                    method: "DELETE",
                    headers: adminHeaders,
                    timeoutMs,
                  },
                );
                if (res.status !== 200) {
                  throw new Error(`Revogação falhou (HTTP ${res.status}): ${res.rawText.slice(0, 200)}`);
                }
                return { details: `deviceId=${deviceId} revogado` };
              },
            );

            // 5.9 Token revogado deve ser rejeitado imediatamente (401)
            if (revokeCheck.ok) {
              await runCheck(
                "demo.auth.revoked_rejected",
                "Token revogado rejeitado em GET /v1/pair (401)",
                async () => {
                  const res = await requestJson(fetchImpl, `${baseUrl}/v1/pair`, {
                    headers: { Authorization: `Bearer ${token}` },
                    timeoutMs,
                  });
                  if (res.status !== 401) {
                    throw new Error(`Token revogado ainda aceito! Esperado HTTP 401, recebido ${res.status}`);
                  }
                  return { details: "HTTP 401 unauthorized após revogação" };
                },
              );
            }
          }
        }
      }
    }
  }

  const passed = checks.filter((c) => c.passed).length;
  const failed = checks.length - passed;

  return {
    ok: failed === 0,
    url: baseUrl,
    adminUrl,
    demo,
    startedAt: new Date(suiteStarted).toISOString(),
    durationMs: Date.now() - suiteStarted,
    summary: {
      total: checks.length,
      passed,
      failed,
    },
    ...(manifest ? { manifest } : {}),
    checks,
  };
}

/** Formata o relatório de conformidade para saída humana legível no terminal. */
export function formatConformanceReport(report: ConformanceReport): string {
  const lines: string[] = [];
  lines.push(`Suite Conformance — ${report.url}${report.demo ? " (DEMO_MODE)" : ""}`);
  if (report.manifest) {
    lines.push(
      `App: ${report.manifest.displayName} (${report.manifest.app} v${report.manifest.version}) | License: ${report.manifest.license}`,
    );
  }
  lines.push("");
  for (const c of report.checks) {
    const icon = c.passed ? "PASS" : "FAIL";
    const meta = c.passed
      ? c.details
        ? ` — ${c.details}`
        : ""
      : ` — ${c.error ?? "falha desconhecida"}`;
    lines.push(`  [${icon}] ${c.name} (${c.durationMs}ms)${meta}`);
  }
  lines.push("");
  lines.push(
    `Result: ${report.ok ? "PASS" : "FAIL"} (${report.summary.passed}/${report.summary.total} checks passed in ${report.durationMs}ms)`,
  );
  return lines.join("\n");
}
