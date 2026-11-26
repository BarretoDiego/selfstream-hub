---
name: selfstream-polimento-modelos-3d
description: Conduz o loop de polimento de um modelo 3D individual, incluindo forma, materiais, rig, exportação e inspeção multivista. Use para aprimorar e aprovar um asset reutilizável.
---

# Polimento de modelos 3D da Suite

Use o [loop da Suite](../selfstream-polimento/SKILL.md). Identifique o modelo de referência, a fonte editável, o formato de entrega, a licença e o runtime consumidor. Preserve o original enquanto a nova versão está em avaliação. Trabalhe em uma variante comparável e registre escala, eixos, pivô, unidades e orçamento de geometria e texturas adequados ao alvo.

- Compare silhueta, proporções, acabamento e legibilidade em vistas frontal, lateral e três quartos. Acrescente close e vista posterior ou inferior se expuserem detalhes usados no produto. Use câmera e iluminação constantes para comparar versões.
- Confira normais, UVs, texturas, materiais, costuras, transparência e deformação com o rig nas poses relevantes. Procure superfícies sobrepostas, clipping, detalhes que somem na distância de uso e diferenças causadas por compressão ou importação.
- Peça ao conselho que olhe renders reais e cite a vista e a região de cada problema. Receba apontamentos sobre a forma e a aparência antes de retocar a câmera da cena. Rode uma nova comparação após a correção.
- Abra o arquivo exportado no runtime consumidor e verifique o que sobreviveu ao pipeline: aparência, escala, pivô, animações, nomes e canais usados pela integração. Registre licença e atribuição por asset. Separe exportação, importação, aparência aprovada e instalação no produto.

Quando a questão estiver no comportamento do conjunto, como enquadramento, iluminação, interação e composição no runtime, use também [`selfstream-polimento-cenas-3d`](../selfstream-polimento-cenas-3d/SKILL.md).
