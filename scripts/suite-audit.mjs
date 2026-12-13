#!/usr/bin/env node
/**
 * SelfStream Hub Continuous Compliance Auditor (`scripts/suite-audit.mjs`)
 *
 * Inspeciona (somente leitura) todos os apps em `apps/*` do workspace SelfStream Hub e
 * gera um relatório objetivo de conformidade:
 * - Licença GNU AGPL-3.0-or-later e atribuição a Diego Barreto
 * - Pareamento (`/v1/pair/claim`, HMAC 625877 / `X-Pair-Secret`)
 * - Descoberta `/.well-known/suite-service.json`
 * - Higiene de build público (ausência de tailnet pessoal / segredos hardcoded)
 * - CI/CD (`.github/workflows`) e metadados de loja (`PRIVACY.md`, `fastlane/`, `DEMO_MODE`, etc.)
 * - Estado Git, remotes e cobertura no `dev-sync` (`~/.local/share/dev-sync`)
 *
 * Uso:
 *   node scripts/suite-audit.mjs             # Relatório Markdown no stdout
 *   node scripts/suite-audit.mjs --json      # Relatório estruturado JSON
 *   node scripts/suite-audit.mjs --strict    # Exit code 1 se houver pendências críticas
 */

import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SUITE_ROOT = path.resolve(__dirname, "..");
const APPS_DIR = path.join(SUITE_ROOT, "apps");
const DEVELOPER_ROOT = path.join(os.homedir(), "Developer");
const DEV_SYNC_DIR = path.join(os.homedir(), ".local", "share", "dev-sync");

export const APP_DIR_TO_SLUG = {
  lobby: "lobby",
  "revela-photos": "revela-photos",
  matine: "matine",
  "bau-drive": "bau-drive",
  "nota-bene": "nota-bene",
  folio: "folio",
  almanaque: "almanaque",
  "lume-books": "lume-books",
  vitrola: "vitrola",
  dita: "dita",
  "engine-room": "engine-room",
  enxame: "enxame",
  sarau: "sarau",
  muro: "muro",
  esteira: "esteira",
  portal: "portal",
};

const IGNORED_APP_DIRS = new Set(["network-console"]);

const CANONICAL_SUITE_APPS = [
  "lobby",
  "revela-photos",
  "matine",
  "bau-drive",
  "nota-bene",
  "folio",
  "almanaque",
  "lume-books",
  "vitrola",
  "dita",
  "engine-room",
  "enxame",
  "sarau",
  "muro",
  "esteira",
];

const NON_SERVICE_SITE_APPS = new Set(["portal"]);

const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  ".expo",
  ".next",
  ".nuxt",
  ".turbo",
  ".cache",
  ".build",
  ".venv",
  "venv",
  "__pycache__",
  "dist",
  "build",
  "target",
  "coverage",
  "Pods",
  ".gradle",
  "data",
  "backups",
  "models",
  ".stversions",
  "android/app/build",
  "ios/build",
]);

const CODE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  ".rs",
  ".go",
  ".kt",
  ".kts",
  ".java",
  ".swift",
  ".dart",
  ".rb",
  ".sh",
  ".json",
  ".yaml",
  ".yml",
  ".toml",
  ".html",
  ".plist",
  ".xml",
]);

const PERSONAL_TAILNET_DIRECT_RE =
  /\b[a-z0-9-]+\.tail[0-9a-f]{5,}\.ts\.net\b/gi;
const LITERAL_TS_NET_HOST_RE = /\b([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+)\.ts\.net\b/gi;
const SAFE_PLACEHOLDER_TAILNET_LABELS = new Set([
  "example",
  "exemplo",
  "example-tailnet",
  "exemplo-tailnet",
  "sua-tailnet",
  "seu-servidor",
  "seu-homelab",
  "rede",
  "tailtest",
  "tail0000",
  "tail1234",
  "tailxxxx",
  "demo",
  "test",
  "invalid",
  "localhost",
  "placeholder",
]);
const HARDCODED_SECRET_RE =
  /\b(?:tskey-(?:auth|api|client)-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{20,}|BEGIN (?:RSA|EC|OPENSSH|PRIVATE) KEY)\b/g;

/**
 * Encontra referências a hostnames pessoais da tailnet (ex.: `*.tail<hex>.ts.net`,
 * `diego-*.ts.net` ou qualquer `<host>.<tailnet>.ts.net` literal que não seja
 * placeholder explícito de documentação/UI).
 */
export function findPersonalTailnetMatches(line) {
  if (line.includes("suite-allow-personal")) return [];
  const matches = new Set();

  PERSONAL_TAILNET_DIRECT_RE.lastIndex = 0;
  let m;
  while ((m = PERSONAL_TAILNET_DIRECT_RE.exec(line)) !== null) {
    matches.add(m[0]);
  }

  LITERAL_TS_NET_HOST_RE.lastIndex = 0;
  while ((m = LITERAL_TS_NET_HOST_RE.exec(line)) !== null) {
    const full = m[0].toLowerCase();
    const prefixLabels = m[1].toLowerCase().split(".");
    const tailnetLabel = prefixLabels[prefixLabels.length - 1];
    const isPlaceholder =
      SAFE_PLACEHOLDER_TAILNET_LABELS.has(tailnetLabel) ||
      prefixLabels.some((lbl) => SAFE_PLACEHOLDER_TAILNET_LABELS.has(lbl));
    if (!isPlaceholder) {
      matches.add(full);
    }
  }

  return [...matches];
}

function readLinesSet(filePath) {
  if (!existsSync(filePath)) return new Set();
  const set = new Set();
  for (const line of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    set.add(trimmed.split("\t")[0].trim());
  }
  return set;
}

function loadDevSyncConfig() {
  return {
    available: existsSync(DEV_SYNC_DIR),
    mirrors: readLinesSet(path.join(DEV_SYNC_DIR, "mirrors.txt")),
    folders: readLinesSet(path.join(DEV_SYNC_DIR, "folders.txt")),
    skip: readLinesSet(path.join(DEV_SYNC_DIR, "skip.txt")),
  };
}

function runGit(cwd, args) {
  try {
    return execFileSync("git", ["-C", cwd, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 5000,
    }).trim();
  } catch {
    return null;
  }
}

function walkSourceFiles(rootDir, maxFiles = 2500) {
  const files = [];
  const stack = [rootDir];
  while (stack.length > 0 && files.length < maxFiles) {
    const dir = stack.pop();
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(rootDir, full);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name) || SKIP_DIRS.has(rel)) continue;
        stack.push(full);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!CODE_EXTENSIONS.has(ext)) continue;
        if (entry.name === "package-lock.json" || entry.name === "Cargo.lock" || entry.name === "pnpm-lock.yaml") {
          continue;
        }
        try {
          const st = statSync(full);
          if (st.size > 512 * 1024) continue; // ignora arquivos > 512KB
        } catch {
          continue;
        }
        files.push({ full, rel, ext });
      }
    }
  }
  return files;
}

function checkLicenseAndAttribution(appRoot) {
  const licenseCandidates = ["LICENSE", "LICENSE.md", "LICENSE.txt"];
  let licenseFile = null;
  let licenseType = "missing";
  let attributionInLicense = false;

  for (const name of licenseCandidates) {
    const p = path.join(appRoot, name);
    if (existsSync(p)) {
      licenseFile = name;
      const text = readFileSync(p, "utf8");
      if (/GNU AFFERO GENERAL PUBLIC LICENSE/i.test(text) || /AGPL-3\.0/i.test(text)) {
        licenseType = "AGPL-3.0-or-later";
      } else if (/GNU GENERAL PUBLIC LICENSE/i.test(text)) {
        licenseType = "GPL-3.0 (não AGPL)";
      } else if (/MIT License/i.test(text)) {
        licenseType = "MIT (não AGPL)";
      } else if (/Apache License/i.test(text)) {
        licenseType = "Apache (não AGPL)";
      } else {
        licenseType = "other";
      }
      attributionInLicense = /Diego Barreto|BarretoDiego/i.test(text);
      break;
    }
  }

  let attributionPresent = attributionInLicense;
  if (!attributionPresent) {
    for (const doc of ["README.md", "ATTRIBUTION.md", "package.json"]) {
      const p = path.join(appRoot, doc);
      if (existsSync(p)) {
        const text = readFileSync(p, "utf8");
        if (/Diego Barreto|BarretoDiego/i.test(text)) {
          attributionPresent = true;
          break;
        }
      }
    }
  }

  return {
    file: licenseFile,
    type: licenseType,
    agplCompliant: licenseType === "AGPL-3.0-or-later",
    attributionPresent,
  };
}

function isDocOrDeployOrTest(relPath) {
  const lower = relPath.toLowerCase();
  if (lower.endsWith(".md") || lower.endsWith(".example")) return true;
  if (
    lower.startsWith(".github/") ||
    lower.startsWith("docs/") ||
    lower.startsWith("deploy/") ||
    lower.startsWith("deployment/") ||
    lower.startsWith("compose/") ||
    lower.startsWith("cloudflare/") ||
    lower.startsWith("cloudflared/") ||
    lower.startsWith("openclaw/") ||
    lower.startsWith("scripts/") ||
    lower.startsWith("private/")
  ) {
    return true;
  }
  if (
    lower.includes("docker-compose") ||
    lower.includes(".test.") ||
    lower.includes(".spec.") ||
    lower.endsWith("_test.go") ||
    lower.endsWith("_test.rs") ||
    lower.endsWith("_test.py") ||
    /(?:^|\/)test_[^/]+\.py$/.test(lower) ||
    lower.includes("/test/") ||
    lower.includes("/tests/") ||
    lower.includes("__tests__")
  ) {
    return true;
  }
  return false;
}

export function scanSources(appRoot) {
  const files = walkSourceFiles(appRoot);

  const pairingClaimFiles = [];
  const pairingCryptoFiles = [];
  const discoveryFiles = [];
  const demoModeFiles = [];
  const publicTailnetLeaks = [];
  const docOrInfraTailnetRefs = [];
  const secretLeaks = [];

  for (const { full, rel, ext } of files) {
    let content;
    try {
      content = readFileSync(full, "utf8");
    } catch {
      continue;
    }

    const isWorkflowOrManifestOnly =
      rel.startsWith(".github/") ||
      /suite-discovery\./i.test(rel) ||
      rel.toLowerCase().endsWith(".md");

    if (!isWorkflowOrManifestOnly && /\/v1\/pair\/claim/.test(content)) {
      pairingClaimFiles.push(rel);
    }
    if (
      !isWorkflowOrManifestOnly &&
      /X-Pair-Secret|computeVerificationCode|pairCode\b|pair\?v=2/.test(content)
    ) {
      pairingCryptoFiles.push(rel);
    }
    if (
      (/\.well-known\/suite-service\.json/.test(content) ||
        (/BuildServiceManifest/.test(content) && /NewHandler/.test(content))) &&
      !rel.toLowerCase().endsWith(".md")
    ) {
      discoveryFiles.push(rel);
    }
    if (/\bDEMO_MODE\b/.test(content)) {
      demoModeFiles.push(rel);
    }

    // Check personal / literal *.ts.net tailnet references
    const lines = content.split(/\r?\n/);
    const isRust = ext === ".rs";
    let inRustCfgTest = false;
    const matchedValues = new Set();
    let unguardedLines = 0;

    for (const line of lines) {
      if (isRust && /^\s*#\[cfg\(test\)\]/.test(line)) {
        inRustCfgTest = true;
      }
      if (inRustCfgTest) continue;
      const lineMatches = findPersonalTailnetMatches(line);
      if (lineMatches.length > 0) {
        unguardedLines += 1;
        for (const item of lineMatches) matchedValues.add(item);
      }
    }

    if (unguardedLines > 0) {
      const entry = {
        file: rel,
        count: unguardedLines,
        samples: [...matchedValues].slice(0, 5),
      };
      if (isDocOrDeployOrTest(rel)) {
        docOrInfraTailnetRefs.push(entry);
      } else {
        publicTailnetLeaks.push(entry);
      }
    }

    // Check hardcoded secrets (skip tests)
    if (!isDocOrDeployOrTest(rel)) {
      HARDCODED_SECRET_RE.lastIndex = 0;
      const matches = content.match(HARDCODED_SECRET_RE);
      if (matches && matches.length > 0) {
        secretLeaks.push({ file: rel, count: matches.length });
      }
    }
  }

  let pairingStatus = "missing";
  if (pairingClaimFiles.length > 0 && pairingCryptoFiles.length > 0) {
    pairingStatus = "implemented";
  } else if (pairingClaimFiles.length > 0 || pairingCryptoFiles.length > 0) {
    pairingStatus = "partial";
  }

  return {
    scannedFiles: files.length,
    pairing: {
      status: pairingStatus,
      claimFiles: pairingClaimFiles.slice(0, 5),
      cryptoFiles: pairingCryptoFiles.slice(0, 5),
    },
    discovery: {
      exposed: discoveryFiles.length > 0,
      files: discoveryFiles.slice(0, 5),
    },
    hygiene: {
      clean: publicTailnetLeaks.length === 0 && secretLeaks.length === 0,
      publicTailnetLeaks,
      docOrInfraTailnetRefsCount: docOrInfraTailnetRefs.length,
      secretLeaks,
    },
    demoMode: {
      present: demoModeFiles.length > 0,
      files: demoModeFiles.slice(0, 5),
    },
  };
}

function checkCiAndStore(appRoot, demoModePresent) {
  const workflowDir = path.join(appRoot, ".github", "workflows");
  let workflows = [];
  if (existsSync(workflowDir)) {
    try {
      workflows = readdirSync(workflowDir)
        .filter((f) => /\.ya?ml$/i.test(f))
        .sort();
    } catch {
      workflows = [];
    }
  }

  const hasPrivacy = ["PRIVACY.md", "PRIVACY_POLICY.md", "docs/PRIVACY.md", "docs/privacy-policy.md"].some((f) =>
    existsSync(path.join(appRoot, f)),
  );
  const hasThirdPartyNotices = existsSync(path.join(appRoot, "THIRD-PARTY-NOTICES.md"));
  const hasFastlane =
    existsSync(path.join(appRoot, "fastlane")) ||
    existsSync(path.join(appRoot, "mobile", "fastlane")) ||
    existsSync(path.join(appRoot, "android", "fastlane"));
  const hasStoreDir =
    existsSync(path.join(appRoot, "store")) ||
    existsSync(path.join(appRoot, "metadata")) ||
    existsSync(path.join(appRoot, "eas.json")) ||
    existsSync(path.join(appRoot, "mobile", "eas.json")) ||
    existsSync(path.join(appRoot, "expo-client", "eas.json"));

  return {
    workflows,
    hasCi: workflows.length > 0,
    storeMetadata: {
      privacyPolicy: hasPrivacy,
      thirdPartyNotices: hasThirdPartyNotices,
      fastlane: hasFastlane,
      storeConfig: hasStoreDir,
      demoMode: demoModePresent,
    },
  };
}

function checkGitAndDevSync(entryPath, realPath, devSync) {
  const isSymlink = lstatSync(entryPath).isSymbolicLink();
  const hasGit = existsSync(path.join(realPath, ".git"));

  let branch = null;
  let dirtyCount = 0;
  let originUrl = null;
  let homelabMirrorUrl = null;
  let remoteKey = null;

  if (hasGit) {
    branch = runGit(realPath, ["rev-parse", "--abbrev-ref", "HEAD"]);
    const statusOut = runGit(realPath, ["status", "--porcelain"]);
    dirtyCount = statusOut ? statusOut.split(/\r?\n/).filter(Boolean).length : 0;
    originUrl = runGit(realPath, ["remote", "get-url", "origin"]);
    homelabMirrorUrl = runGit(realPath, ["remote", "get-url", "homelab"]);
    if (originUrl) {
      const m = /(github|bitbucket)[^:/]*[:/](.+?)(?:\.git)?\/?$/i.exec(originUrl);
      if (m) remoteKey = `${m[1].toLowerCase()}:${m[2].toLowerCase()}`;
    }
  }

  const relFromDev = realPath.startsWith(DEVELOPER_ROOT + path.sep)
    ? path.relative(DEVELOPER_ROOT, realPath)
    : null;

  let devSyncStatus = "untracked";
  const mirrorMatch = homelabMirrorUrl
    ? /git-mirrors\/(.+?)(?:\.git)?\/?$/.exec(homelabMirrorUrl)
    : null;
  const mirrorRel = mirrorMatch ? mirrorMatch[1] : null;

  if (!devSync.available) {
    devSyncStatus = "dev-sync-not-installed";
  } else if (!relFromDev) {
    devSyncStatus = "outside-Developer (scratch)";
  } else if (!hasGit) {
    devSyncStatus = devSync.folders.has(relFromDev) ? "syncthing-folder" : "no-git-not-in-folders";
  } else if (remoteKey) {
    if (devSync.skip.has(remoteKey)) {
      devSyncStatus = "skipped";
    } else {
      devSyncStatus = `git-remote (${remoteKey})`;
    }
  } else if (devSync.mirrors.has(relFromDev)) {
    devSyncStatus = homelabMirrorUrl ? "homelab-mirror (ok)" : "mirrors.txt (aguardando dev-sync-mirror)";
  } else if (mirrorRel && devSync.mirrors.has(mirrorRel)) {
    const legacyPath = path.join(DEVELOPER_ROOT, mirrorRel);
    let legacyPointsHere = false;
    try {
      legacyPointsHere = existsSync(legacyPath) && realpathSync(legacyPath) === realPath;
    } catch {
      legacyPointsHere = false;
    }
    devSyncStatus = legacyPointsHere
      ? `homelab-mirror (ok via symlink ${mirrorRel})`
      : `homelab-mirror (via ${mirrorRel}; verificar symlink/mirrors.txt)`;
  } else if (devSync.skip.has(`NOREMOTE:${relFromDev}`)) {
    devSyncStatus = "skipped";
  } else {
    devSyncStatus = "missing-remote-and-mirror";
  }

  return {
    isSymlink,
    realPath,
    relFromDeveloper: relFromDev,
    isGitRepo: hasGit,
    branch,
    dirtyCount,
    originUrl,
    homelabMirrorUrl,
    devSyncStatus,
  };
}

export function auditAllApps(appsDir = APPS_DIR) {
  const devSync = loadDevSyncConfig();
  const entries = readdirSync(appsDir)
    .filter((name) => !name.startsWith("."))
    .sort();

  const results = [];
  for (const name of entries) {
    if (IGNORED_APP_DIRS.has(name)) continue;
    const slug = APP_DIR_TO_SLUG[name] ?? name;
    const entryPath = path.join(appsDir, name);
    let realPath;
    try {
      realPath = realpathSync(entryPath);
    } catch {
      results.push({ app: slug, dirName: name, error: "broken-symlink" });
      continue;
    }
    if (!statSync(realPath).isDirectory()) continue;

    const license = checkLicenseAndAttribution(realPath);
    const sources = scanSources(realPath);
    const ciAndStore = checkCiAndStore(realPath, sources.demoMode.present);
    const git = checkGitAndDevSync(entryPath, realPath, devSync);

    results.push({
      app: slug,
      dirName: name,
      license,
      pairing: sources.pairing,
      discovery: sources.discovery,
      hygiene: sources.hygiene,
      ci: {
        configured: ciAndStore.hasCi,
        workflows: ciAndStore.workflows,
      },
      store: ciAndStore.storeMetadata,
      git,
      scannedFiles: sources.scannedFiles,
    });
  }

  const foundSet = new Set(results.map((r) => r.app));
  const missingCanonicalApps = CANONICAL_SUITE_APPS.filter((name) => !foundSet.has(name));
  const extraApps = results
    .map((r) => r.app)
    .filter((name) => !CANONICAL_SUITE_APPS.includes(name));
  const missingManifestApps = results
    .filter((a) => !a.error && !NON_SERVICE_SITE_APPS.has(a.app) && !a.discovery.exposed)
    .map((a) => a.app);
  const appsWithPublicTailnetLeaks = results
    .filter((a) => !a.error && a.hygiene.publicTailnetLeaks.length > 0)
    .map((a) => ({
      app: a.app,
      leaks: a.hygiene.publicTailnetLeaks,
    }));

  return {
    generatedAt: new Date().toISOString(),
    suiteRoot: SUITE_ROOT,
    canonicalAppsExpected: CANONICAL_SUITE_APPS.length,
    canonicalAppsPresent: CANONICAL_SUITE_APPS.length - missingCanonicalApps.length,
    missingCanonicalApps,
    extraApps,
    missingManifestApps,
    appsWithPublicTailnetLeaks,
    apps: results,
  };
}

function badge(ok, warn = false) {
  if (ok) return "OK";
  return warn ? "WARN" : "PENDENTE";
}

export function renderMarkdown(report) {
  const lines = [];
  lines.push(`# Relatório de Conformidade — SelfStream Hub`);
  lines.push(
    `Gerado em: \`${report.generatedAt}\` | Raiz: \`${report.suiteRoot}\` | Apps canônicos: **${report.canonicalAppsPresent}/${report.canonicalAppsExpected}**` +
      (report.extraApps.length ? ` (+ auxiliar: \`${report.extraApps.join("`, `")}\`)` : ""),
  );
  if (report.missingCanonicalApps.length > 0) {
    lines.push(`> **AVISO:** Apps canônicos ausentes em \`apps/\`: \`${report.missingCanonicalApps.join("`, `")}\``);
  }
  if (report.appsWithPublicTailnetLeaks?.length > 0) {
    lines.push(
      `> **FALHA DE HIGIENE:** Hostname pessoal / \`*.ts.net\` literal em código público em **${report.appsWithPublicTailnetLeaks.length}** app(s): \`${report.appsWithPublicTailnetLeaks.map((x) => x.app).join("`, `")}\``,
    );
  }
  if (report.missingManifestApps?.length > 0) {
    lines.push(
      `> **MANIFESTO AUSENTE (\`/.well-known/suite-service.json\`):** \`${report.missingManifestApps.join("`, `")}\``,
    );
  }
  lines.push("");
  lines.push("Triagem estática de arquivos locais. Pareamento, discovery, higiene e CI/CD indicam sinais no checkout. A confirmação em runtime, nos artefatos e nos runners exige testes próprios.", "");
  lines.push("| App | Licença AGPLv3 | Atribuição | Pareamento | Discovery `.well-known` | Higiene Build Público | CI/CD | Store/Privacy | Git & `dev-sync` |");
  lines.push("|---|---|---|---|---|---|---|---|---|");

  for (const a of report.apps) {
    if (a.error) {
      lines.push(`| **${a.app}** | ERRO: ${a.error} | - | - | - | - | - | - | - |`);
      continue;
    }
    const isSiteOnly = NON_SERVICE_SITE_APPS.has(a.app);
    const licCol = a.license.agplCompliant ? "OK (`AGPL-3.0`)" : `PENDENTE (\`${a.license.type}\`)`;
    const attrCol = a.license.attributionPresent ? "OK" : "PENDENTE";
    const pairCol = isSiteOnly
      ? "N/A (site)"
      : a.pairing.status === "implemented"
        ? "OK"
        : a.pairing.status === "partial"
          ? "PARCIAL"
          : "PENDENTE";
    const discCol = isSiteOnly ? "N/A (site)" : a.discovery.exposed ? "OK" : "PENDENTE";
    const hygCol = a.hygiene.clean
      ? "OK"
      : `ALERTA (${a.hygiene.publicTailnetLeaks.length} tailnet, ${a.hygiene.secretLeaks.length} segredo)`;
    const ciCol = a.ci.configured ? `OK (${a.ci.workflows.length})` : "PENDENTE";
    const storeBits = [
      a.store.privacyPolicy ? "privacy" : null,
      a.store.thirdPartyNotices ? "notices" : null,
      a.store.fastlane ? "fastlane" : null,
      a.store.storeConfig ? "store" : null,
      a.store.demoMode ? "demo" : null,
    ].filter(Boolean);
    const storeCol = storeBits.length > 0 ? storeBits.join(", ") : "PENDENTE";
    const gitCol = a.git.isGitRepo
      ? `${a.git.branch}${a.git.dirtyCount > 0 ? ` (*${a.git.dirtyCount})` : ""} · ${a.git.devSyncStatus}`
      : `SEM GIT · ${a.git.devSyncStatus}`;

    lines.push(
      `| **${a.app}** | ${licCol} | ${attrCol} | ${pairCol} | ${discCol} | ${hygCol} | ${ciCol} | ${storeCol} | ${gitCol} |`,
    );
  }

  lines.push("");
  lines.push("## Apps sem Manifesto (`/.well-known/suite-service.json`)");
  if (report.missingManifestApps?.length > 0) {
    for (const appName of report.missingManifestApps) {
      lines.push(`- \`${appName}\``);
    }
  } else {
    lines.push("- Nenhum (todos os apps de serviço expõem `/.well-known/suite-service.json`).");
  }

  lines.push("");
  lines.push("## Detalhes e Alertas por App");
  for (const a of report.apps) {
    if (a.error) continue;
    lines.push("");
    lines.push(`### ${a.app}${a.dirName && a.dirName !== a.app ? ` [\`apps/${a.dirName}\`]` : ""} (\`${a.git.realPath}\`)`);
    lines.push(`- **Licença**: ${a.license.type} (${a.license.file ?? "ausente"}) | **Atribuição**: ${badge(a.license.attributionPresent)}`);
    lines.push(
      `- **Pareamento**: ${a.pairing.status}` +
        (a.pairing.claimFiles.length ? ` (claim: \`${a.pairing.claimFiles.join("`, `")}\`)` : ""),
    );
    lines.push(
      `- **Discovery**: ${a.discovery.exposed ? `OK (\`${a.discovery.files.join("`, `")}\`)` : "ausente"}`,
    );
    if (!a.hygiene.clean) {
      if (a.hygiene.publicTailnetLeaks.length > 0) {
        lines.push(
          `- **ALERTA — Tailnet pessoal / \`*.ts.net\` literal em código público**: ` +
            a.hygiene.publicTailnetLeaks
              .map(
                (x) =>
                  `\`${x.file}\` (${x.count}x${x.samples?.length ? `: ${x.samples.join(", ")}` : ""})`,
              )
              .join(", "),
        );
      }
      if (a.hygiene.secretLeaks.length > 0) {
        lines.push(
          `- **ALERTA CRÍTICO — Possível segredo hardcoded**: ` +
            a.hygiene.secretLeaks.map((x) => `\`${x.file}\` (${x.count}x)`).join(", "),
        );
      }
    } else {
      lines.push(
        `- **Higiene**: OK (0 vazamentos em código público; ${a.hygiene.docOrInfraTailnetRefsCount} arquivo(s) de docs/infra/deploy com refs de tailnet).`,
      );
    }
    lines.push(
      `- **CI/CD**: ${a.ci.workflows.length > 0 ? a.ci.workflows.join(", ") : "nenhum workflow em .github/workflows/"}`,
    );
    lines.push(
      `- **Git / dev-sync**: ${a.git.isGitRepo ? `branch \`${a.git.branch}\`, dirty=${a.git.dirtyCount}, origin=\`${a.git.originUrl ?? "nenhum"}\`, homelab=\`${a.git.homelabMirrorUrl ?? "nenhum"}\`` : "não é repositório git"} | dev-sync: \`${a.git.devSyncStatus}\``,
    );
  }

  return lines.join("\n");
}

export function evaluateAuditExitCode(report, { strict = false, noFail = false } = {}) {
  if (noFail) return 0;
  const hasPublicHygieneLeak = report.apps.some((a) => !a.error && !a.hygiene.clean);
  if (hasPublicHygieneLeak) return 1;
  if (strict) {
    const hasCritical = report.apps.some(
      (a) =>
        a.error ||
        !a.license.agplCompliant ||
        !a.hygiene.clean ||
        (!NON_SERVICE_SITE_APPS.has(a.app) && !a.discovery.exposed),
    );
    if (hasCritical) return 1;
  }
  return 0;
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const args = new Set(process.argv.slice(2));
  const report = auditAllApps();

  if (args.has("--json")) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(renderMarkdown(report));
  }

  const exitCode = evaluateAuditExitCode(report, {
    strict: args.has("--strict"),
    noFail: args.has("--no-fail"),
  });
  if (exitCode !== 0) process.exit(exitCode);
}
