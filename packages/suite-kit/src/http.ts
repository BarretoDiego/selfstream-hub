import type { IncomingMessage, ServerResponse } from "node:http";
import {
  buildServiceManifest,
  createExpressManifestHandler,
  createManifestHttpHandler,
  createManifestRouter,
  registerFastifyManifestRoute,
  SUITE_MANIFEST_PATH,
  validateServiceManifest,
  type BuildServiceManifestInput,
  type ManifestExpressLikeResponse,
  type ManifestFastifyLikeInstance,
  type SuiteServiceManifest,
} from "../discovery/manifest.ts";
import {
  createPairingHttpHandler,
  createPairingRouter,
  mountExpressPairingRoutes,
  registerFastifyPairingRoutes,
  type ExpressLikeApp,
  type ExpressLikeNext,
  type ExpressLikeRequest,
  type ExpressLikeResponse,
  type FastifyLikeInstance,
  type NeutralHttpRequest,
  type NeutralHttpResponse,
  type PairingQrConfig,
  type PairingV2Server,
  type SlidingWindowRateLimiter,
} from "../pairing-v2/server.ts";

/**
 * Helpers unificados de servidor (Node `http`, Express, Fastify e framework-neutro)
 * para expor em uma única chamada:
 * - `GET /.well-known/suite-service.json`
 * - `GET <manifest.healthPath>` (opcional, padrão ativo retornando `{ ok: true }`)
 * - Todas as rotas do Pareamento (`/v1/pair*`, `/v1/admin/pair*`, `/v1/admin/devices*`)
 */

export interface SuiteServerHttpOptions {
  manifest: SuiteServiceManifest | BuildServiceManifestInput;
  pairing: PairingV2Server;
  /** Nome legível do servidor (ex.: `"HomeLab"`). Padrão: `manifest.displayName`. */
  serverName?: string;
  /** Se fornecido, `POST /v1/admin/pair/secret` também emite `uri` (QR v2). */
  qr?: PairingQrConfig;
  /** Se `false`, não registra `GET <manifest.healthPath>` automaticamente. Padrão: `true`. */
  serveHealth?: boolean;
  /** Função opcional de health check (retorna `true` se saudável). */
  healthCheck?: () => boolean | Promise<boolean>;
  now?: () => number;
  claimRateLimiter?: SlidingWindowRateLimiter;
  pollRateLimiter?: SlidingWindowRateLimiter;
  isExtraAdmin?: (req: NeutralHttpRequest) => boolean;
}

function resolveManifest(input: SuiteServiceManifest | BuildServiceManifestInput): SuiteServiceManifest {
  const candidate = input as Partial<SuiteServiceManifest>;
  if (
    (candidate.suite === "selfstream" || candidate.suite === "barreto-suite") &&
    candidate.schemaVersion === 1 &&
    candidate.pairing
  ) {
    const check = validateServiceManifest(input);
    if (!check.valid) {
      throw new Error(`Invalid suite service manifest: ${check.errors.join("; ")}`);
    }
    return input as SuiteServiceManifest;
  }
  return buildServiceManifest(input as BuildServiceManifestInput);
}

/** Router framework-neutro unificado: manifesto + healthPath + Pareamento. */
export function createSuiteRouter(
  opts: SuiteServerHttpOptions,
): (req: NeutralHttpRequest) => Promise<NeutralHttpResponse | null> {
  const manifest = resolveManifest(opts.manifest);
  const manifestRoute = createManifestRouter(manifest);
  const pairingRoute = createPairingRouter({
    pairing: opts.pairing,
    serverInfo: {
      name: opts.serverName ?? manifest.displayName,
      app: manifest.app,
      version: manifest.version,
      capabilities: manifest.capabilities,
    },
    qr: opts.qr
      ? {
          scheme: opts.qr.scheme ?? manifest.pairing.scheme.replace(/:\/\/pair$/, ""),
          name: opts.qr.name ?? opts.serverName ?? manifest.displayName,
          urls: opts.qr.urls,
          fp: opts.qr.fp,
        }
      : undefined,
    now: opts.now,
    claimRateLimiter: opts.claimRateLimiter,
    pollRateLimiter: opts.pollRateLimiter,
    isExtraAdmin: opts.isExtraAdmin,
  });

  const serveHealth = opts.serveHealth !== false;

  return async (req) => {
    const manifestHit = manifestRoute(req);
    if (manifestHit) return manifestHit;

    if (serveHealth) {
      const method = (req.method || "GET").toUpperCase();
      const pathname = new URL(req.url || "/", "http://127.0.0.1").pathname;
      if (method === "GET" && pathname === manifest.healthPath) {
        const ok = opts.healthCheck ? await opts.healthCheck() : true;
        return {
          status: ok ? 200 : 503,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
          },
          body: { ok },
        };
      }
    }

    return pairingRoute(req);
  };
}

/** Handler Node `http` unificado (manifesto + healthPath + Pareamento). */
export function createSuiteHttpHandler(
  opts: Omit<SuiteServerHttpOptions, "isExtraAdmin"> & {
    isExtraAdmin?: (req: IncomingMessage) => boolean;
  },
): (req: IncomingMessage, res: ServerResponse) => Promise<boolean> {
  const manifest = resolveManifest(opts.manifest);
  const manifestHandler = createManifestHttpHandler(manifest);
  const pairingHandler = createPairingHttpHandler({
    pairing: opts.pairing,
    serverInfo: {
      name: opts.serverName ?? manifest.displayName,
      app: manifest.app,
      version: manifest.version,
      capabilities: manifest.capabilities,
    },
    qr: opts.qr
      ? {
          scheme: opts.qr.scheme ?? manifest.pairing.scheme.replace(/:\/\/pair$/, ""),
          name: opts.qr.name ?? opts.serverName ?? manifest.displayName,
          urls: opts.qr.urls,
          fp: opts.qr.fp,
        }
      : undefined,
    now: opts.now,
    claimRateLimiter: opts.claimRateLimiter,
    pollRateLimiter: opts.pollRateLimiter,
    isExtraAdmin: opts.isExtraAdmin,
  });
  const serveHealth = opts.serveHealth !== false;

  return async (req, res) => {
    if (manifestHandler(req, res)) return true;

    if (serveHealth) {
      const method = (req.method || "GET").toUpperCase();
      const pathname = new URL(req.url || "/", "http://127.0.0.1").pathname;
      if (method === "GET" && pathname === manifest.healthPath) {
        const ok = opts.healthCheck ? await opts.healthCheck() : true;
        res.writeHead(ok ? 200 : 503, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify({ ok }));
        return true;
      }
    }

    return pairingHandler(req, res);
  };
}

/** Monta manifesto, healthPath (opcional) e todas as rotas do Pareamento em uma app Express. */
export function mountExpressSuiteRoutes(
  app: ExpressLikeApp,
  opts: SuiteServerHttpOptions,
): SuiteServiceManifest {
  const manifest = resolveManifest(opts.manifest);
  const manifestHandler = createExpressManifestHandler(manifest);
  app.get(SUITE_MANIFEST_PATH, (req: ExpressLikeRequest, res: ExpressLikeResponse) => {
    manifestHandler(req, res as ManifestExpressLikeResponse);
  });

  if (opts.serveHealth !== false) {
    app.get(manifest.healthPath, async (_req: ExpressLikeRequest, res: ExpressLikeResponse, next: ExpressLikeNext) => {
      try {
        const ok = opts.healthCheck ? await opts.healthCheck() : true;
        res.status(ok ? 200 : 503).json({ ok });
      } catch (err) {
        next(err);
      }
    });
  }

  mountExpressPairingRoutes(app, {
    pairing: opts.pairing,
    serverInfo: {
      name: opts.serverName ?? manifest.displayName,
      app: manifest.app,
      version: manifest.version,
      capabilities: manifest.capabilities,
    },
    qr: opts.qr
      ? {
          scheme: opts.qr.scheme ?? manifest.pairing.scheme.replace(/:\/\/pair$/, ""),
          name: opts.qr.name ?? opts.serverName ?? manifest.displayName,
          urls: opts.qr.urls,
          fp: opts.qr.fp,
        }
      : undefined,
    now: opts.now,
    claimRateLimiter: opts.claimRateLimiter,
    pollRateLimiter: opts.pollRateLimiter,
    isExtraAdmin: opts.isExtraAdmin,
  });

  return manifest;
}

/** Registra manifesto, healthPath (opcional) e todas as rotas do Pareamento em uma instância Fastify. */
export function registerFastifySuiteRoutes(
  fastify: FastifyLikeInstance & ManifestFastifyLikeInstance,
  opts: SuiteServerHttpOptions,
): SuiteServiceManifest {
  const manifest = resolveManifest(opts.manifest);
  registerFastifyManifestRoute(fastify, manifest);

  if (opts.serveHealth !== false) {
    fastify.route({
      method: "GET",
      url: manifest.healthPath,
      handler: async (_req, reply) => {
        const ok = opts.healthCheck ? await opts.healthCheck() : true;
        return reply
          .code(ok ? 200 : 503)
          .headers({
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
          })
          .send({ ok });
      },
    });
  }

  registerFastifyPairingRoutes(fastify, {
    pairing: opts.pairing,
    serverInfo: {
      name: opts.serverName ?? manifest.displayName,
      app: manifest.app,
      version: manifest.version,
      capabilities: manifest.capabilities,
    },
    qr: opts.qr
      ? {
          scheme: opts.qr.scheme ?? manifest.pairing.scheme.replace(/:\/\/pair$/, ""),
          name: opts.qr.name ?? opts.serverName ?? manifest.displayName,
          urls: opts.qr.urls,
          fp: opts.qr.fp,
        }
      : undefined,
    now: opts.now,
    claimRateLimiter: opts.claimRateLimiter,
    pollRateLimiter: opts.pollRateLimiter,
    isExtraAdmin: opts.isExtraAdmin,
  });

  return manifest;
}
