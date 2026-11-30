import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const memberLimit = 12;

export function labelCommunities(directory) {
  const { nodes } = JSON.parse(readFileSync(path.join(directory, "graph.json"), "utf8"));
  const labelsPath = path.join(directory, ".graphify_labels.json");
  const labels = JSON.parse(readFileSync(labelsPath, "utf8"));
  const members = new Map();

  for (const node of nodes) {
    if (node.community == null || !node.source_file || !node.source_location) continue;
    const id = String(node.community);
    if (!members.has(id)) members.set(id, []);
    members.get(id).push([node.label, node.source_file, node.source_location]);
  }

  const communities = Object.create(null);
  for (const [id, rows] of members) {
    const label = labels[id];
    const hub = rows.find(([symbol]) => symbol.replace(/\(\)$/, "") === label);
    if (hub) {
      const parts = hub[1].split("/");
      const scope = parts[0] === "apps" || parts[0] === "packages" ? parts[1] : parts[0];
      labels[id] = `${scope} · ${label}`;
    }

    const ordered = hub ? [hub, ...rows.filter((row) => row !== hub)] : rows;
    const seen = new Set();
    const differentFiles = [];
    const remaining = [];
    for (const row of ordered) {
      const file = row[1];
      (seen.has(file) ? remaining : differentFiles).push(row);
      seen.add(file);
    }
    communities[id] = [...differentFiles, ...remaining].slice(0, memberLimit);
  }

  writeFileSync(labelsPath, JSON.stringify(labels), "utf8");
  return communities;
}

export function addCommunityDetails(htmlPath, communities) {
  const html = readFileSync(htmlPath, "utf8");
  const insertion = html.lastIndexOf("</body>");
  if (insertion < 0 || !html.includes("function showInfo(nodeId)")) {
    throw new Error("Formato do HTML do Graphify incompatível com o painel de comunidades da Suite.");
  }

  const data = JSON.stringify(communities).replaceAll("<", "\\u003c");
  // Graphify 0.9.123 exposes the selected aggregate through showInfo and nodesDS.
  // The extra panel leaves the source view of individual nodes to Graphify.
  const details = String.raw`
<style>
  #info-panel { max-height: 65%; overflow-y: auto; }
  .suite-index-note { margin: 0; padding: 8px 12px; color: var(--text-2); font-size: 11px; }
  .suite-members { margin: 8px 0; }
  .suite-members ul { margin: 4px 0 0; padding-left: 16px; }
  .suite-members li { margin-bottom: 4px; overflow-wrap: anywhere; }
  .suite-members code { display: block; font-size: 11px; }
</style>
<script type="application/json" id="suite-community-members">${data}</script>
<script>
  (() => {
    const members = JSON.parse(document.getElementById('suite-community-members').textContent);
    const note = document.createElement('p');
    note.className = 'suite-index-note';
    note.textContent = 'Índice estático de código e configurações da Suite. Os símbolos apontam para arquivos do projeto.';
    document.getElementById('info-panel').before(note);

    const showGraphifyInfo = showInfo;
    showInfo = (nodeId) => {
      showGraphifyInfo(nodeId);
      const node = nodesDS.get(nodeId);
      if (node?.member_count == null) return;
      const detail = document.createElement('section');
      detail.className = 'suite-members';
      const rows = members[nodeId] || [];
      const heading = document.createElement('strong');
      heading.textContent = rows.length
        ? 'Comunidade ' + nodeId + ' · ' + rows.length + ' de ' + node.member_count + ' itens com origem exibidos'
        : 'Comunidade ' + nodeId + ' · sem itens com localização de origem';
      detail.append(heading);
      if (rows.length) {
        const list = document.createElement('ul');
        for (const [symbol, file, line] of rows) {
          const item = document.createElement('li');
          item.textContent = symbol;
          const location = document.createElement('code');
          location.textContent = file + ':' + line;
          item.append(location);
          list.append(item);
        }
        detail.append(list);
      }
      const info = document.getElementById('info-content');
      info.firstElementChild.after(detail);
    };
  })();
</script>
`;
  writeFileSync(htmlPath, html.slice(0, insertion) + details + html.slice(insertion), "utf8");
}
