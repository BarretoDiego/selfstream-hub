---
name: selfstream-polimento-backend
description: Conduz o loop de polimento de APIs, serviços, workers e persistência. Use para melhorar contratos, consistência e recuperação de falhas com testes e revisão independentes.
metadata:
  opencode/autoinvoke: false
---

# Polimento de backend da Suite

Use o [loop da Suite](../selfstream-polimento/SKILL.md). Mapeie clientes, entradas e dados existentes antes de dividir o trabalho. Fixe contratos compartilhados, efeitos esperados e invariantes de persistência. Inclua amostras de versões anteriores quando houver compatibilidade ou migração em jogo.

1. Capture a linha de base pela entrada normal: rota, job, fila ou interface pública. Observe resposta, efeitos persistidos, eventos, dependências e comportamento do consumidor.
2. Escolha casos que pressionam os invariantes: retry e idempotência, concorrência, paginação, cancelamento, timeout, falha parcial e recuperação. Nas operações que dependem de autorização, confira limites da credencial e efeitos permitidos com fixtures isoladas. Em migrações, valide atualização de dados antigos, repetição e estratégia de recuperação compatível com a operação.
3. Peça ao conselho que revise contratos e transições, inclusive o que acontece entre aceitar uma operação e efetivá-la. Entregue ao implementador o caso reproduzível e o estado que deve permanecer consistente. Use testes de regressão focados quando os existentes não capturam o efeito.
4. Reexecute os casos pelo serviço integrado com as dependências relevantes. Sinalize o uso de mocks e emuladores. Se medir latência, throughput ou consumo, documente carga, ambiente, unidades e comparação com a linha de base. Registre testes locais, integração de consumidor e evidência de deploy conforme o alcance de cada um.

Quando o contrato cruzar clientes, apps ou máquinas da Suite, carregue [`selfstream-polimento-integracao`](../selfstream-polimento-integracao/SKILL.md).
