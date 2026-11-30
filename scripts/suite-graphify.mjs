#!/usr/bin/env node

import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync,
  realpathSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { addCommunityDetails, labelCommunities } from "./suite-graphify-view.mjs";
import { focusOnProject } from "./suite-graphify-scope.mjs";

const root = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
const output = path.join(root, "graphify-out");
const appRoot = path.join(root, "apps");
const graphify = ["--python", "3.13", "--from", "graphifyy[sql]==0.9.123", "graphify"];
const sourceExtensions = new Set([
  ".astro", ".bash", ".c", ".cc", ".cpp", ".css", ".dart", ".go", ".h", ".hpp",
  ".html", ".java", ".js", ".jsx", ".kt", ".kts", ".m", ".mjs", ".cjs", ".mm", ".mts", ".cts",
  ".py", ".rs", ".sh", ".sql", ".svelte", ".swift", ".ts", ".tsx", ".vue",
]);
const excludedDirs = new Set([
  "backups", "build", "coverage", "dist", "node_modules", "Pods", "private",
  "target", "third-party", "third_party", "tmp", "vendor", "vendors",
]);
const resolverFiles = /^(Cargo\.toml|go\.(mod|work)|package\.json|[jt]sconfig(?:\.[\w.-]+)?\.json)$/;
const queryCommands = new Set(["query", "path", "explain", "affected", "cycles", "god-nodes"]);

function collectSources(repository, prefix = "") {
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: repository,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });

  const sources = new Map();
  for (const file of new Set(files.split("\0"))) {
    const parts = file.split("/");
    const name = parts.pop();
    if (!name || name.startsWith(".") || name.endsWith(".min.js") || parts[0] === "data") continue;
    if (parts.some((part) => part.startsWith(".") || excludedDirs.has(part))) continue;
    if (!sourceExtensions.has(path.extname(name).toLowerCase()) && !resolverFiles.test(name)) continue;

    const source = path.join(repository, file);
    if (!lstatSync(source, { throwIfNoEntry: false })?.isFile()) continue;
    // Git can still list a path whose parent directory was replaced with a symlink.
    if (realpathSync(source).normalize("NFC") !== source.normalize("NFC")) continue;
    sources.set(path.posix.join(prefix, file), source);
  }
  return sources;
}

function suiteSources() {
  const sources = collectSources(root);
  for (const name of readdirSync(appRoot).sort()) {
    if (name.startsWith(".") || name === "network-console") continue;
    const app = path.join(appRoot, name);
    if (!existsSync(path.join(app, ".git"))) continue;
    for (const [file, source] of collectSources(realpathSync(app), `apps/${name}`)) {
      sources.set(file, source);
    }
  }
  return sources;
}

function runGraphify(args, cwd = root) {
  const result = spawnSync("uvx", [...graphify, ...args], {
    cwd,
    env: {
      ...process.env,
      GRAPHIFY_BACKEND: "none",
      GRAPHIFY_NO_TIPS: "1",
      GRAPHIFY_OUT: "graphify-out",
    },
    stdio: "inherit",
  });
  if (result.error?.code === "ENOENT") throw new Error("O comando uvx é necessário. Instale o uv e tente novamente.");
  if (result.error) throw result.error;
  if (result.signal) throw new Error(`Graphify interrompido por ${result.signal}.`);
  return result.status;
}

function withStagedOutput(action) {
  mkdirSync(output, { recursive: true, mode: 0o700 });
  const lock = path.join(output, ".build-lock");
  try {
    mkdirSync(lock);
  } catch (error) {
    if (error.code === "EEXIST") throw new Error(`Já existe um build do Graphify em andamento (${lock}).`);
    throw error;
  }
  let buildDir;
  try {
    buildDir = mkdtempSync(path.join(output, ".suite-"));
    const result = path.join(buildDir, "graphify-out");
    mkdirSync(result);
    return action(buildDir, result);
  } finally {
    if (buildDir) rmSync(buildDir, { recursive: true, force: true });
    rmSync(lock, { recursive: true, force: true });
  }
}

function publishGraph(buildDir, result, sources) {
  const graphPath = path.join(result, "graph.json");
  const removed = focusOnProject(graphPath, sources);
  console.log(`Recorte da Suite: ${removed.nodes} nós e ${removed.edges} relações fora do escopo removidos.`);
  const reportStatus = runGraphify([
    "cluster-only", root, "--graph", graphPath, "--no-viz",
  ], buildDir);
  if (reportStatus !== 0) return reportStatus;

  const communities = labelCommunities(result);
  const exportStatus = runGraphify(["export", "html"], buildDir);
  if (exportStatus !== 0) return exportStatus;
  addCommunityDetails(path.join(result, "graph.html"), communities);

  for (const file of [".graphify_root", "GRAPH_REPORT.md", "graph.html", "graph.json"]) {
    renameSync(path.join(result, file), path.join(output, file));
  }
  console.log(`Grafo da Suite disponível em ${output}`);
  return 0;
}

function build() {
  return withStagedOutput((buildDir, result) => {
    const source = path.join(buildDir, "source");
    const stagedSources = new Map();
    for (const [file, original] of suiteSources()) {
      const target = path.join(source, file);
      mkdirSync(path.dirname(target), { recursive: true });
      copyFileSync(original, target);
      stagedSources.set(file, target);
    }

    const status = runGraphify([
      "extract", source, "--code-only", "--no-gitignore", "--no-cluster",
      "--out", buildDir, "--max-workers", "4",
    ], buildDir);
    if (status !== 0) return status;

    writeFileSync(path.join(result, ".graphify_root"), root);
    return publishGraph(buildDir, result, stagedSources);
  });
}

function requireGraph() {
  const graph = path.join(output, "graph.json");
  if (!existsSync(graph)) {
    throw new Error("Grafo local ausente. Execute node scripts/suite-graphify.mjs build.");
  }
  return graph;
}

function main([command, ...args]) {
  if (command === "build" && args.length === 0) return build();
  if (command === "view" && args.length === 0) {
    const graph = requireGraph();
    return withStagedOutput((buildDir, result) => {
      copyFileSync(graph, path.join(result, "graph.json"));
      writeFileSync(path.join(result, ".graphify_root"), root);
      return publishGraph(buildDir, result, suiteSources());
    });
  }
  if (queryCommands.has(command)) {
    requireGraph();
    return runGraphify([command, ...args]);
  }
  console.log("Uso: node scripts/suite-graphify.mjs <build|view|query|path|explain|affected|cycles|god-nodes> [argumentos]");
  return !command || command === "--help" ? 0 : 2;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
