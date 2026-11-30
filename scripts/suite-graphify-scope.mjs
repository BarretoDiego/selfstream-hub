import { readFileSync, writeFileSync } from "node:fs";
import { posix as path } from "node:path";

const javascriptSource = /\.(?:[cm]?[jt]s|[jt]sx|astro|vue|svelte)$/;
const importRelations = new Set(["imports", "imports_from", "re_exports"]);
const dependencySections = new Set([
  "dependencies", "devDependencies", "peerDependencies", "optionalDependencies",
  "bundleDependencies", "bundledDependencies",
]);

function scope(file) {
  const [root, project] = file.split("/");
  return root === "apps" || root === "packages" ? `${root}/${project}` : ".";
}

function collectModules(sources, text) {
  const modules = new Map();
  for (const file of sources.keys()) {
    const base = path.basename(file);
    let name;
    if (base === "go.mod") name = /^module\s+(\S+)/m.exec(text(file))?.[1];
    if (base === "Cargo.toml") {
      const section = /^\[package\][^\S\n]*\n([^[]*)/m.exec(text(file))?.[1] ?? "";
      name = /^\s*name\s*=\s*["']([^"']+)["']/m.exec(section)?.[1];
    }
    if (base === "package.json") {
      try {
        name = JSON.parse(text(file))?.name;
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
    }
    if (typeof name !== "string" || !name) continue;
    const owner = scope(file);
    if (!modules.has(owner)) modules.set(owner, []);
    modules.get(owner).push({ name, base, directory: path.dirname(file) });
  }
  return modules;
}

function importSites(file, text) {
  let pattern;
  let modulePattern;
  if (file.endsWith(".go")) {
    pattern = /^[\t ]*import[\t ]*(?:\([^)]*\)|[^\n]+)/gm;
    modulePattern = /"([^"\n]+)"/g;
  } else if (file.endsWith(".rs")) {
    pattern = /^[\t ]*(?:pub(?:\([^)]*\))?\s+)?use\s+[^;]+;/gm;
    modulePattern = /^\s*(?:pub(?:\([^)]*\))?\s+)?use\s+(?:::)?([\w]+)::/g;
  } else if (javascriptSource.test(file)) {
    pattern = /^[\t ]*(?:import\s+(?:[^;]*?\sfrom\s*)?["'][^"'\n]+["']|export\s+[^;]*?\sfrom\s*["'][^"'\n]+["']|[^\n]*?\brequire\s*\([\t ]*["'][^"'\n]+["'])/gm;
    modulePattern = /["']([^"'\n]+)["']$/g;
  } else {
    return [];
  }

  const sites = [];
  for (const section of text.matchAll(pattern)) {
    const start = text.slice(0, section.index).split("\n").length;
    const end = start + section[0].split("\n").length - 1;
    for (const match of section[0].matchAll(modulePattern)) {
      const line = start + section[0].slice(0, match.index).split("\n").length - 1;
      const endLine = file.endsWith(".go") ? line : end;
      sites.push({ name: match[1], first: file.endsWith(".go") ? line : start, last: endLine });
    }
  }
  return sites;
}

function resolvesImport(source, target, name, modules) {
  if (source.endsWith(".go")) {
    return modules.some((mod) => mod.base === "go.mod" &&
      (name === mod.name || name.startsWith(`${mod.name}/`)) &&
      path.dirname(target) === path.join(mod.directory, name.slice(mod.name.length)));
  }
  if (source.endsWith(".rs")) {
    return modules.some((mod) => mod.base === "Cargo.toml" && name === mod.name.replaceAll("-", "_") &&
      target.startsWith(`${mod.directory}/`));
  }
  if (!javascriptSource.test(source)) return false;
  if (name.startsWith(".")) {
    const base = path.join(path.dirname(source), name);
    const withoutExtension = target.replace(javascriptSource, "");
    return target === base || withoutExtension === base || withoutExtension === `${base}/index`;
  }
  return modules.some((mod) => mod.base === "package.json" &&
    (name === mod.name || name.startsWith(`${mod.name}/`)) && target.startsWith(`${mod.directory}/`));
}

function declaredDependency(from, to, text) {
  if (from.type !== "package" || to.type !== "package" || from.ecosystem !== to.ecosystem) return false;
  const lines = text(from.source_file).split("\n");
  if (from.ecosystem === "go") {
    return lines.some((line) => line.trim().replace(/^require\s+/, "").split(/\s+/)[0] === to.label);
  }
  if (from.ecosystem !== "cargo") return false;
  return lines.some((line) => {
    const relative = /\bpath\s*=\s*["']([^"']+)["']/.exec(line)?.[1];
    return relative && path.join(path.dirname(from.source_file), relative) === path.dirname(to.source_file);
  });
}

export function focusOnProject(graphPath, sources) {
  const graph = JSON.parse(readFileSync(graphPath, "utf8"));
  const edgeKey = Array.isArray(graph.links) ? "links" : "edges";
  const edges = graph[edgeKey];
  const cachedText = new Map();
  const text = (file) => {
    if (!cachedText.has(file)) cachedText.set(file, readFileSync(sources.get(file), "utf8"));
    return cachedText.get(file);
  };
  const modules = collectModules(sources, text);
  const javascriptModules = [...modules.values()].flat().filter((mod) => mod.base === "package.json");
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const kept = new Set(graph.nodes.filter((node) => sources.has(node.source_file)).map((node) => node.id));
  const lineCache = new Map();
  const lineNumber = (location) => Number(/^L(\d+)/.exec(location ?? "")?.[1]);
  const sourceLine = (file, location) => {
    if (!lineCache.has(file)) lineCache.set(file, text(file).split("\n"));
    return lineCache.get(file)[lineNumber(location) - 1] ?? "";
  };

  // Some import references are assigned the location of an import statement,
  // even though that statement does not define the imported module.
  for (const id of kept) {
    const node = byId.get(id);
    if (node.source_file.endsWith(".swift")) {
      const imported = /^\s*(?:@\w+\s+)*import\s+(?:(?:class|struct|enum|protocol|typealias|func|var|let)\s+)?([\w.]+)/
        .exec(sourceLine(node.source_file, node.source_location))?.[1];
      if (imported && (node.label === imported || node.label === imported.split(".")[0])) kept.delete(id);
    }
    if (node.file_type === "concept" && node.source_file.endsWith(".json") &&
      !javascriptModules.some((mod) => node.label === mod.name || node.label.startsWith(`${mod.name}/`)) &&
      !(node.label.startsWith(".") && sources.has(path.join(path.dirname(node.source_file), node.label)))) {
      kept.delete(id);
    }
  }
  for (const edge of edges) {
    if (edge.relation === "declares" && !kept.has(edge.target) &&
      path.basename(byId.get(edge.source)?.source_file ?? "") === "package.json") kept.delete(edge.source);
  }
  const containersWithChildren = new Set(edges
    .filter((edge) => edge.relation === "contains" && kept.has(edge.target))
    .map((edge) => edge.source));
  for (const id of kept) {
    const node = byId.get(id);
    if (path.basename(node.source_file) === "package.json" && dependencySections.has(node.label) &&
      !containersWithChildren.has(id)) kept.delete(id);
  }

  const cachedImports = new Map();
  const projectEdges = edges.filter((edge) => {
    if (!kept.has(edge.source) || !kept.has(edge.target) || !sources.has(edge.source_file)) return false;
    const from = byId.get(edge.source);
    const to = byId.get(edge.target);
    const owner = scope(from.source_file);
    const targetOwner = scope(to.source_file);
    const isImport = importRelations.has(edge.relation);
    if (isImport && edge.source_file.endsWith(".rs") &&
      /^\s*(?:pub\s+)?use\s+(?:::)?(?:std|core|alloc)::/.test(sourceLine(edge.source_file, edge.source_location))) return false;
    if (owner === targetOwner) return true;
    if (edge.confidence !== "EXTRACTED" || scope(edge.source_file) !== owner) return false;
    if (edge.relation === "depends_on") return declaredDependency(from, to, text);
    if (!isImport && edge.relation !== "calls" && edge.relation !== "references") return false;

    if (!cachedImports.has(edge.source_file)) {
      cachedImports.set(edge.source_file, importSites(edge.source_file, text(edge.source_file)));
    }
    const line = lineNumber(edge.source_location);
    return cachedImports.get(edge.source_file).some((site) =>
      (!isImport || (line >= site.first && line <= site.last)) &&
      resolvesImport(edge.source_file, to.source_file, site.name, modules.get(targetOwner) ?? []));
  });

  const projectNodes = graph.nodes.filter((node) => kept.has(node.id));
  if (!projectNodes.length) throw new Error("O grafo não contém nós com origem no corpus da Suite.");
  // The Suite builds a code-only graph without semantic hyperedges.
  writeFileSync(graphPath, JSON.stringify({ ...graph, nodes: projectNodes, [edgeKey]: projectEdges, hyperedges: [] }), "utf8");
  return { nodes: graph.nodes.length - projectNodes.length, edges: edges.length - projectEdges.length };
}
