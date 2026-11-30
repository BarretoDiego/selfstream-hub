# Grafo de código da Suite

O [Graphify](https://github.com/Graphify-Labs/graphify) indexa símbolos, chamadas e imports para localizar implementações e explorar dependências entre os apps e os pacotes compartilhados.

## Gerar e consultar

Execute os comandos abaixo na raiz da Suite com Git, Node.js e `uvx` disponíveis no `PATH`.

```sh
node scripts/suite-graphify.mjs build
node scripts/suite-graphify.mjs view
node scripts/suite-graphify.mjs query "service manifest" --seed packages/kit-go/discovery/manifest.go --budget 500
node scripts/suite-graphify.mjs explain "packages/kit-go/discovery/manifest.go::ValidateServiceManifestJSON()"
```

O `uvx` usa Python 3.13 e a versão `0.9.123` de `graphifyy`. Na primeira execução, ele pode baixar o Python e as dependências. A extração de código e as consultas rodam localmente, sem backend de IA.

O `build` refaz o índice a partir dos checkouts atuais. Repita após mudanças relevantes ou depois de adicionar um checkout em `apps/`. Os arquivos abaixo ficam em `graphify-out/`, ignorado pelo Git.

- `graph.json` é a base usada pelas consultas.
- `GRAPH_REPORT.md` lista comunidades, símbolos centrais e conexões.
- `graph.html` nomeia as comunidades pelo símbolo central calculado pelo Graphify. Quando o símbolo possui uma origem, o rótulo inclui o app ou pacote. Clique em um agrupamento para ver até 12 símbolos com arquivo e linha. Em grafos acima do limite do exportador, cada círculo representa uma comunidade. A visualização carrega a biblioteca vis-network de um CDN.

Use `view` para recriar o relatório e a visualização a partir do índice existente. Ele confere a origem das relações nos arquivos do checkout atual. Use `build` para extrair símbolos de fontes novas ou alteradas. Os rótulos descrevem o agrupamento calculado a partir da estrutura do código. Documentos e mídia ficam fora da extração padrão.

Para atualizar este grafo, use o comando `build` da Suite. O `graphify update .` sugerido pelo relatório padrão lê os ignores do repositório da raiz, que excluem os checkouts em `apps/`.

## Cobertura

O script usa o Git da raiz e de cada checkout em `apps/` para selecionar fontes rastreadas e novas fontes que os repositórios ainda não ignoram. Isso inclui repositórios recém-inicializados, mesmo antes do primeiro commit. O índice preserva os caminhos `apps/<nome>/…` e `packages/…`. Ele exclui o Network Console descontinuado, links simbólicos de arquivos, pastas `data/` na raiz de cada repositório, diretórios de build, arquivos ocultos, documentos e mídia. O Portal é lido como fonte do grafo.

Antes de formar as comunidades, o script exige que cada nó aponte para um arquivo do corpus. Ele remove referências a dependências externas, agrupamentos de dependências vazios e fontes em diretórios de terceiros ou em arquivos `.min.js`. Os manifests ajudam a resolver imports durante a extração. O grafo mantém relações entre apps e pacotes quando o arquivo de origem contém um import compatível com o módulo local ou declara a dependência no manifest. O filtro é conservador para chamadas entre repositórios, que precisam de uma relação extraída pelo Graphify e de um import direto reconhecido.

Use os caminhos e as linhas retornadas para confirmar relações no código. A análise estática tem cobertura variável por linguagem e pode deixar de resolver chamadas dinâmicas ou símbolos em trechos que o parser não reconhece.
