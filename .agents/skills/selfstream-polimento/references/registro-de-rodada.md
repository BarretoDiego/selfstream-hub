# Briefing e registro de rodada

Copie somente os campos úteis. Mantenha o registro na conversa ou no local de trabalho já combinado. Use links autorizados para evidências e arquivos.

## Briefing

```text
Objetivo original e decisões já tomadas:
Rodada atual e total planejado:
Papel nesta rodada: conselho | implementação | correção | validação
Revisão, checkout e artefato de partida:
Fluxos e critérios de aceite:
Arquivos sob responsabilidade e contratos compartilhados:
Quem controla ambiente, banco, simulador ou dispositivo exclusivo:
Dados de teste, comandos e evidências disponíveis:
Entregável e condições de reteste:
```

No briefing de conselho, peça avaliação antes de apresentar as propostas do implementador. Na rodada de regressão, informe os achados e os cenários que precisam de confirmação. Se o revisor só pôde ler o código, mantenha o cenário de runtime em aberto.

## Achado

```text
ID e impacto no usuário:
Build, plataforma e estado inicial:
Passos, resultado observado e resultado esperado:
Evidência e alcance: inspeção | fixture | runtime local | emulador | dispositivo | serviço remoto
Responsável pela correção e reteste:
Decisão: confirmado | hipótese | corrigido aguardando reteste | validado | adiado | bloqueado
```

Priorize perda de dados, comportamento incorreto ou incompatibilidade que bloqueia o fluxo principal. Registre acabamento e preferências com o contexto que os torna relevantes. Identifique a evidência que sustenta a mudança de estado.

## Retomada

Anote a última revisão integrada, quantas rodadas já fecharam e quantas estão planejadas, alterações ainda locais, dono de cada parte, validações concluídas e a próxima ação. Na retomada, preserve a contagem e confira o checkout e a fila de agentes antes de repetir correções, instalações ou testes. Se o artefato mudou, repita os cenários impactados.
