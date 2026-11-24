import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * Builder e validador do contrato `GET /.well-known/suite-service.json`.
 *
 * Mantém conformidade com `docs/architecture.md`, `AGENTS.md` e
 * `discovery/service-manifest.schema.json`, garantindo ainda que nenhum
 * campo contenha segredos ou tokens acidentais.
 */

export const SUITE_MANIFEST_PATH = "/.well-known/suite-service.json" as const;

export const SUITE_APP_IDS = [
  "agenda",
  "arquivoteca",
  "biblioteca",
  "caderno",
  "cinemateca",
  "discoteca",
  "dita",
  "fototeca",
  "hemeroteca",
  "homelab",
  "network-console",
  "nucleo",
  "portal",
  "suite-hub",
] as const;

export type SuiteAppId = (typeof SUITE_APP_IDS)[number];

export interface SuiteServiceLinks {
  repository?: string;
  privacyPolicy?: string;
  web?: string;
  docs?: string;
}

export interface SuiteServiceManifest {
  suite: "barreto-suite";
  schemaVersion: 1;
  app: SuiteAppId;
  displayName: string;
  version: string;
  pairing: {
    version: 2;
    scheme: string;
    claimPath: string;
  };
  capabilities: string[];
  healthPath: string;
  license: string;
  minClientVersion?: string;
  links?: SuiteServiceLinks;
}

export interface BuildServiceManifestInput {
  app: SuiteAppId;
  displayName: string;
  version: string;
  scheme?: string;
  claimPath?: string;
  capabilities: string[];
  healthPath?: string;
  license?: string;
  minClientVersion?: string;
  links?: SuiteServiceLinks;
}

export interface ManifestValidationResult {
  valid: boolean;
  errors: string[];
}

const APP_ID_SET = new Set<string>(SUITE_APP_IDS);
const SCHEME_RE = /^[a-z][a-z0-9+.-]*:\/\/pair$/;
const CAPABILITY_RE = /^[a-z0-9][a-z0-9._-]*$/;
const ALLOWED_TOP_KEYS = new Set([
  "suite",
  "schemaVersion",
  "app",
  "displayName",
  "version",
  "pairing",
  "capabilities",
  "healthPath",
  "license",
  "minClientVersion",
  "links",
]);
const ALLOWED_LINK_KEYS = new Set(["repository", "privacyPolicy", "web", "docs"]);
const FORBIDDEN_SECRET_KEY_RE = /(secret|token|password|passwd|apikey|api_key|private_key|cookie)/i;
const FORBIDDEN_SECRET_VALUE_RE = /\b(tskey-[a-z0-9-]+|ghp_[a-zA-Z0-9]{20,}|sk-[a-zA-Z0-9]{20,}|Bearer\s+[A-Za-z0-9._-]{16,})\b/;

const DEFAULT_SCHEMES: Record<SuiteAppId, string> = {
  agenda: "agenda://pair",
  arquivoteca: "arquivoteca://pair",
  biblioteca: "biblioteca://pair",
  caderno: "caderno://pair",
  cinemateca: "cinemateca://pair",
  discoteca: "discoteca://pair",
  dita: "dita://pair",
  fototeca: "fototeca://pair",
  hemeroteca: "hemeroteca://pair",
  homelab: "homelab://pair",
  "network-console": "netconsole://pair",
  nucleo: "nucleo://pair",
  portal: "portal://pair",
  "suite-hub": "suite://pair",
};

/** Constrói e valida um manifesto `/.well-known/suite-service.json`. */
export function buildServiceManifest(input: BuildServiceManifestInput): SuiteServiceManifest {
  const manifest: SuiteServiceManifest = {
    suite: "barreto-suite",
    schemaVersion: 1,
    app: input.app,
    displayName: input.displayName.trim(),
    version: input.version.trim(),
    pairing: {
      version: 2,
      scheme: (input.scheme ?? DEFAULT_SCHEMES[input.app]).trim(),
      claimPath: (input.claimPath ?? "/v1/pair/claim").trim(),
    },
    capabilities: [...new Set(input.capabilities.map((c) => c.trim()).filter(Boolean))],
    healthPath: (input.healthPath ?? "/healthz").trim(),
    license: (input.license ?? "AGPL-3.0-or-later").trim(),
    ...(input.minClientVersion ? { minClientVersion: input.minClientVersion.trim() } : {}),
    ...(input.links && Object.keys(input.links).length > 0 ? { links: { ...input.links } } : {}),
  };

  const result = validateServiceManifest(manifest);
  if (!result.valid) {
    throw new Error(`Invalid suite service manifest: ${result.errors.join("; ")}`);
  }
  return manifest;
}

function scanForSecretLeaks(value: unknown, path: string, errors: string[]): void {
  if (typeof value === "string") {
    if (FORBIDDEN_SECRET_VALUE_RE.test(value)) {
      errors.push(`${path}: possível segredo/token detectado no manifesto público`);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => scanForSecretLeaks(item, `${path}[${idx}]`, errors));
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_SECRET_KEY_RE.test(k)) {
        errors.push(`${path}.${k}: campo sensível proibido no manifesto público`);
      }
      scanForSecretLeaks(v, `${path}.${k}`, errors);
    }
  }
}

/** Valida qualquer objeto JSON contra o contrato de descoberta da Suite. */
export function validateServiceManifest(input: unknown): ManifestValidationResult {
  const errors: string[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { valid: false, errors: ["manifest deve ser um objeto JSON"] };
  }

  const obj = input as Record<string, unknown>;
  scanForSecretLeaks(obj, "$", errors);

  for (const key of Object.keys(obj)) {
    if (!ALLOWED_TOP_KEYS.has(key)) {
      errors.push(`campo desconhecido não permitido: ${key}`);
    }
  }

  if (obj.suite !== "barreto-suite") {
    errors.push('suite deve ser "barreto-suite"');
  }
  if (obj.schemaVersion !== 1) {
    errors.push("schemaVersion deve ser 1");
  }
  if (typeof obj.app !== "string" || !APP_ID_SET.has(obj.app)) {
    errors.push(`app deve ser um de: ${SUITE_APP_IDS.join(", ")}`);
  }
  if (typeof obj.displayName !== "string" || obj.displayName.trim().length === 0 || obj.displayName.length > 64) {
    errors.push("displayName deve ser string não vazia (até 64 chars)");
  }
  if (typeof obj.version !== "string" || obj.version.trim().length === 0 || obj.version.length > 64) {
    errors.push("version deve ser string não vazia");
  }

  if (!obj.pairing || typeof obj.pairing !== "object" || Array.isArray(obj.pairing)) {
    errors.push("pairing deve ser um objeto");
  } else {
    const p = obj.pairing as Record<string, unknown>;
    for (const k of Object.keys(p)) {
      if (!["version", "scheme", "claimPath"].includes(k)) {
        errors.push(`pairing.${k}: campo desconhecido`);
      }
    }
    if (p.version !== 2) {
      errors.push("pairing.version deve ser 2");
    }
    if (typeof p.scheme !== "string" || !SCHEME_RE.test(p.scheme)) {
      errors.push('pairing.scheme deve seguir "<app>://pair"');
    }
    if (typeof p.claimPath !== "string" || !p.claimPath.startsWith("/")) {
      errors.push('pairing.claimPath deve começar com "/"');
    }
  }

  if (!Array.isArray(obj.capabilities)) {
    errors.push("capabilities deve ser um array de strings");
  } else {
    for (const cap of obj.capabilities) {
      if (typeof cap !== "string" || !CAPABILITY_RE.test(cap)) {
        errors.push(`capability inválida: ${String(cap)}`);
      }
    }
  }

  if (typeof obj.healthPath !== "string" || !obj.healthPath.startsWith("/")) {
    errors.push('healthPath deve começar com "/"');
  }
  if (typeof obj.license !== "string" || obj.license.trim().length === 0) {
    errors.push("license deve ser string não vazia (recomendado: AGPL-3.0-or-later)");
  }

  if (obj.minClientVersion !== undefined) {
    if (typeof obj.minClientVersion !== "string" || obj.minClientVersion.trim().length === 0) {
      errors.push("minClientVersion deve ser string não vazia quando presente");
    }
  }

  if (obj.links !== undefined) {
    if (!obj.links || typeof obj.links !== "object" || Array.isArray(obj.links)) {
      errors.push("links deve ser um objeto");
    } else {
      for (const [k, v] of Object.entries(obj.links as Record<string, unknown>)) {
        if (!ALLOWED_LINK_KEYS.has(k)) {
          errors.push(`links.${k}: chave não suportada`);
          continue;
        }
        if (typeof v !== "string") {
          errors.push(`links.${k} deve ser URL string`);
          continue;
        }
        try {
          const parsed = new URL(v);
          if (!["https:", "http:"].includes(parsed.protocol)) {
            errors.push(`links.${k} deve usar http(s)`);
          }
        } catch {
          errors.push(`links.${k} não é uma URL válida`);
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

export interface ManifestNeutralResponse {
  status: 200;
  headers: Record<string, string>;
  body: SuiteServiceManifest;
}

export interface ManifestExpressLikeResponse {
  status(code: number): ManifestExpressLikeResponse;
  setHeader?(name: string, value: string): unknown;
  set?(headers: Record<string, string>): unknown;
  json(body: unknown): unknown;
}

export interface ManifestFastifyLikeReply {
  code(statusCode: number): ManifestFastifyLikeReply;
  headers(values: Record<string, string>): ManifestFastifyLikeReply;
  send(payload: unknown): unknown;
}

export interface ManifestFastifyLikeInstance {
  get(
    url: string,
    handler: (req: unknown, reply: ManifestFastifyLikeReply) => unknown,
  ): unknown;
}

function normalizeValidatedManifest(
  input: SuiteServiceManifest | BuildServiceManifestInput,
): SuiteServiceManifest {
  const obj = input as Partial<SuiteServiceManifest>;
  if (obj.suite === "barreto-suite" && obj.schemaVersion === 1 && obj.pairing) {
    const check = validateServiceManifest(input);
    if (!check.valid) {
      throw new Error(`Invalid suite service manifest: ${check.errors.join("; ")}`);
    }
    return input as SuiteServiceManifest;
  }
  return buildServiceManifest(input as BuildServiceManifestInput);
}

/**
 * Router framework-neutro para `GET /.well-known/suite-service.json`.
 * Valida o manifesto uma única vez na inicialização (fail-fast contra vazamentos).
 */
export function createManifestRouter(
  input: SuiteServiceManifest | BuildServiceManifestInput,
): (req: { method?: string; url?: string }) => ManifestNeutralResponse | null {
  const manifest = normalizeValidatedManifest(input);
  return (req) => {
    const method = (req.method ?? "GET").toUpperCase();
    const pathname = new URL(req.url || "/", "http://127.0.0.1").pathname;
    if (method !== "GET" || pathname !== SUITE_MANIFEST_PATH) {
      return null;
    }
    return {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-cache",
      },
      body: manifest,
    };
  };
}

/** Handler Node `http` (`IncomingMessage`/`ServerResponse`) para `GET /.well-known/suite-service.json`. */
export function createManifestHttpHandler(
  input: SuiteServiceManifest | BuildServiceManifestInput,
): (req: IncomingMessage, res: ServerResponse) => boolean {
  const route = createManifestRouter(input);
  return (req, res) => {
    const match = route({ method: req.method, url: req.url });
    if (!match) return false;
    res.writeHead(match.status, match.headers);
    res.end(JSON.stringify(match.body));
    return true;
  };
}

/** Handler Express para `app.get(SUITE_MANIFEST_PATH, createExpressManifestHandler(manifest))`. */
export function createExpressManifestHandler(
  input: SuiteServiceManifest | BuildServiceManifestInput,
): (_req: unknown, res: ManifestExpressLikeResponse) => void {
  const manifest = normalizeValidatedManifest(input);
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-cache",
  };
  return (_req, res) => {
    if (typeof res.set === "function") {
      res.set(headers);
    } else if (typeof res.setHeader === "function") {
      for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    }
    res.status(200).json(manifest);
  };
}

/** Registra `GET /.well-known/suite-service.json` em uma instância Fastify. */
export function registerFastifyManifestRoute(
  fastify: ManifestFastifyLikeInstance,
  input: SuiteServiceManifest | BuildServiceManifestInput,
): void {
  const manifest = normalizeValidatedManifest(input);
  fastify.get(SUITE_MANIFEST_PATH, (_req, reply) => {
    return reply
      .code(200)
      .headers({
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-cache",
      })
      .send(manifest);
  });
}
