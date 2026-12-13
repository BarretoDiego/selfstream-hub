---
name: selfstream-polimento-animacoes
description: Conduz o loop de polimento de animações e transições 2D ou 3D. Use para melhorar timing, continuidade de movimento, interação e desempenho no produto.
metadata:
  opencode/autoinvoke: false
---

# Polimento de animações da Suite

Use o [loop da Suite](../selfstream-polimento/SKILL.md). Defina o evento que inicia a animação, as poses úteis, a resposta esperada e o estado final. Determine quais movimentos orientam a tarefa e quais podem ceder espaço ao conteúdo. Estabeleça o comportamento com movimento reduzido aplicável ao produto.

- Grave a mesma interação antes e depois. Inclua início, pico, final e pelo menos uma interrupção relevante. Inspecione quadros para achar saltos, recortes, flashes, objetos que atravessam outros e sincronização com toque ou áudio.
- Confira reversão, entradas rápidas, troca de tela, retomada e repetição. Valide estado, foco, área interativa e sincronização depois de cancelar ou concluir. Use os cadenciamentos e as proporções de tela relevantes ao alvo.
- Peça ao conselho que aponte o momento, a entrada e o impacto percebido. Valide as correções com o artefato integrado e meça tempo de quadro ou latência se o desempenho for parte do aceite.

Carregue [`selfstream-polimento-dados-animacoes`](../selfstream-polimento-dados-animacoes/SKILL.md) quando a origem do problema puder estar no sinal ou no relógio que dirige a animação.
