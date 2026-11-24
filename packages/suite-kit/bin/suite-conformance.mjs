#!/usr/bin/env node
/**
 * Suite Black-Box Conformance CLI (`packages/suite-kit/bin/suite-conformance.mjs`)
 *
 * Uso:
 *   node packages/suite-kit/bin/suite-conformance.mjs --url https://host:porta [--demo] [--json]
 *
 * Opções:
 *   --url <url>          URL base do serviço (obrigatório)
 *   --admin-url <url>    URL base admin para /v1/admin/* (padrão: --url)
 *   --admin-token <tok>  Bearer token de owner opcional para /v1/admin/*
 *   --app <id>           Exige que manifest.app corresponda ao id informado
 *   --demo               Executa fluxo completo de Pareamento v2 em DEMO_MODE
 *   --timeout <ms>       Timeout por requisição HTTP em ms (padrão: 10000)
 *   --json               Saída estruturada em JSON
 *   -h, --help           Mostra esta ajuda
 */

import { formatConformanceReport, runConformanceSuite } from "../conformance/runner.ts";

function printHelp() {
  console.log(
    [
      "Uso:",
      "  node packages/suite-kit/bin/suite-conformance.mjs --url <https://host:porta> [opções]",
      "",
      "Opções:",
      "  --url <url>          URL base do serviço (obrigatório)",
      "  --admin-url <url>    URL base administrativa para /v1/admin/* (padrão: --url)",
      "  --admin-token <tok>  Token Bearer owner opcional para chamadas admin",
      "  --app <appId>        Valida que manifest.app corresponde ao app informado",
      "  --demo               Executa o fluxo completo do Pareamento v2 em DEMO_MODE",
      "  --timeout <ms>       Timeout por requisição HTTP em ms (padrão: 10000)",
      "  --json               Emite resultado em JSON",
      "  -h, --help           Exibe esta mensagem",
    ].join("\n"),
  );
}

function parseArgs(argv) {
  const parsed = {
    url: "",
    adminUrl: undefined,
    adminToken: undefined,
    expectedApp: undefined,
    demo: false,
    json: false,
    timeoutMs: undefined,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      parsed.help = true;
    } else if (arg === "--demo") {
      parsed.demo = true;
    } else if (arg === "--json") {
      parsed.json = true;
    } else if (arg === "--url" && argv[i + 1]) {
      parsed.url = argv[++i];
    } else if (arg.startsWith("--url=")) {
      parsed.url = arg.slice("--url=".length);
    } else if (arg === "--admin-url" && argv[i + 1]) {
      parsed.adminUrl = argv[++i];
    } else if (arg.startsWith("--admin-url=")) {
      parsed.adminUrl = arg.slice("--admin-url=".length);
    } else if (arg === "--admin-token" && argv[i + 1]) {
      parsed.adminToken = argv[++i];
    } else if (arg.startsWith("--admin-token=")) {
      parsed.adminToken = arg.slice("--admin-token=".length);
    } else if (arg === "--app" && argv[i + 1]) {
      parsed.expectedApp = argv[++i];
    } else if (arg.startsWith("--app=")) {
      parsed.expectedApp = arg.slice("--app=".length);
    } else if (arg === "--timeout" && argv[i + 1]) {
      parsed.timeoutMs = Number(argv[++i]);
    } else if (arg.startsWith("--timeout=")) {
      parsed.timeoutMs = Number(arg.slice("--timeout=".length));
    } else {
      throw new Error(`Argumento desconhecido ou incompleto: ${arg}`);
    }
  }
  return parsed;
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Erro: ${err instanceof Error ? err.message : String(err)}`);
    printHelp();
    process.exit(2);
  }

  if (args.help) {
    printHelp();
    process.exit(0);
  }

  if (!args.url) {
    console.error("Erro: parâmetro obrigatório --url <https://host:porta> ausente.");
    printHelp();
    process.exit(2);
  }

  if (args.timeoutMs !== undefined && (!Number.isFinite(args.timeoutMs) || args.timeoutMs <= 0)) {
    console.error("Erro: --timeout deve ser um número positivo em ms.");
    process.exit(2);
  }

  try {
    const report = await runConformanceSuite({
      url: args.url,
      adminUrl: args.adminUrl,
      adminToken: args.adminToken,
      expectedApp: args.expectedApp,
      demo: args.demo,
      timeoutMs: args.timeoutMs,
    });

    if (args.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatConformanceReport(report));
    }

    process.exit(report.ok ? 0 : 1);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (args.json) {
      console.log(JSON.stringify({ ok: false, error: message }, null, 2));
    } else {
      console.error(`Conformance error: ${message}`);
    }
    process.exit(1);
  }
}

await main();
