# Índice visual da Suite

O Portal e a documentação usam as mesmas imagens, mantidas no repositório de cada produto. A cobertura abaixo é um retrato dos arquivos encontrados neste checkout.

| App | Evidência visual |
|---|---|
| [Núcleo](../apps/nucleo/README.md) | [Manifesto](../apps/nucleo/docs/screenshots/manifest.json) · 3 capturas |
| [Biblioteca](../apps/biblioteca/README.md) | [Manifesto](../apps/biblioteca/docs/screenshots/manifest.json) · 2 capturas |
| [Discoteca](../apps/discoteca/README.md) | [Manifesto](../apps/discoteca/docs/screenshots/manifest.json) · 8 capturas |
| [Dita](../apps/dita/README.md) | [Manifesto](../apps/dita/docs/screenshots/manifest.json) · 6 capturas |
| [Fototeca](../apps/fototeca/README.md) | [Manifesto](../apps/fototeca/docs/screenshots/manifest.json) · 7 capturas |
| [Cinemateca](../apps/cinemateca/README.md) | [Manifesto](../apps/cinemateca/docs/screenshots/manifest.json) · 6 capturas |
| [Arquivoteca](../apps/arquivoteca/README.md) | [Manifesto](../apps/arquivoteca/docs/screenshots/manifest.json) · 7 capturas |
| [Caderno](../apps/caderno/README.md) | [Manifesto](../apps/caderno/docs/screenshots/manifest.json) · 4 capturas |
| [Hemeroteca](../apps/hemeroteca/README.md) | [Manifesto](../apps/hemeroteca/docs/screenshots/manifest.json) · 3 capturas |
| [Agenda](../apps/agenda/README.md) | [Manifesto](../apps/agenda/docs/screenshots/manifest.json) · 7 capturas |
| [HomeLab](../apps/homelab/README.md) | [Manifesto](../apps/homelab/docs/screenshots/manifest.json) · 2 capturas |
| [Network Console](../apps/network-console/README.md) | [Manifesto](../apps/network-console/docs/screenshots/manifest.json) · 16 capturas |

## Atualizar as evidências

1. Execute a versão da funcionalidade que a documentação descreve. Use instância e perfil isolados com dados sintéticos ou públicos e mídia autorizada.
2. Capture primeiro o fluxo principal e depois as demais funcionalidades descritas como prontas. Use screenshots da aplicação em execução. Registre a lacuna exata para cada tela indisponível.
3. Inspecione a imagem final. Remova dados pessoais, nomes de nós, URLs privadas, tokens e QR ou códigos ativos na origem, antes de capturar. Preserve a imagem resultante da interface, sem alteração de pixels para simular estados.
4. Salve PNG ou WebP com nome descritivo em `apps/<app>/docs/screenshots/`, com o manifesto ao lado. No README ou guia do produto, inclua a imagem por caminho relativo, com alt e legenda. Registre commit ou build, pré-requisitos e passos de reprodução.
5. Confira os caminhos e atualize a cobertura neste índice quando o manifesto mudar. O Portal resolve cada arquivo a partir do diretório do manifesto no checkout da Suite e preserva seu alt e sua legenda. Cada produto versiona suas imagens no próprio repositório.

O `manifest.json` é um array de objetos com cinco campos de texto: `file` (nome do arquivo no diretório do manifesto), `feature`, `platform`, `alt` e `caption`. Use um valor de plataforma efetivamente capturada entre `Web`, `Android`, `iOS`, `macOS`, `Linux` e `Windows`.
