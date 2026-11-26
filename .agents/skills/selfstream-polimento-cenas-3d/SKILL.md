---
name: selfstream-polimento-cenas-3d
description: Polimento e validação de cenas 3D montadas no produto, com modelos reais, câmera, luz, interação, animação e desempenho no runtime. Use em players, visualizadores, níveis ou experiências 3D integradas.
---

# Polimento de cenas com modelos 3D da Suite

Use o [loop da Suite](../selfstream-polimento/SKILL.md). Abra a cena pela navegação normal com modelos e estados reais do produto. Fixe os enquadramentos de comparação e defina o que precisa caber no quadro, responder ao usuário e manter desempenho em cada alvo.

1. Revise composição, iluminação, sombras, materiais, contraste e leitura com a UI por cima. Percorra todas as variantes pedidas. Confirme enquadramento em extremos de giro, zoom, pose e transição, com os limites dos modelos reais e diferentes proporções de tela.
2. Valide gestos, câmera, seleção, cancelamento e saída. Exercite desmontar e remontar, trocar assets, rodar em segundo plano quando pertinente e recuperar recursos. Observe efeitos duplicados, renderizações desnecessárias e estado divergente entre cena, motor e interface.
3. Capture vídeo dos caminhos sensíveis a tempo. Meça tempo de quadro, picos e uso de recursos nas condições que sustentam o aceite, identificando o alvo. Se o emulador exibir artefatos, compare logs, renderizador alternativo ou outro alvo disponível e registre o resultado que ficou em aberto.
4. Peça ao conselho achados vinculados a uma pose, instante ou entrada. Encaminhe causas de asset para [`selfstream-polimento-modelos-3d`](../selfstream-polimento-modelos-3d/SKILL.md) e causas de timing para [`selfstream-polimento-animacoes`](../selfstream-polimento-animacoes/SKILL.md). Revalide a cena integrada depois de trocar o modelo ou ajustar câmera, renderizador e ciclo de vida.
