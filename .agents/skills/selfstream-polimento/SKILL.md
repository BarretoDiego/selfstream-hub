---
name: selfstream-polimento
description: Coordena ciclos de implementação, conselho independente, correções e validação integrada de um produto. Use para polir vários modos ou disciplinas, conduzir rodadas com agentes ou retomar um ciclo interrompido.
---

# Loop de polimento da Suite

## Prepare a entrega

1. Leia as regras do workspace e registre o objetivo, os fluxos reais, as plataformas e o que precisa ser observado para aceitar a entrega. Preserve as referências e decisões do usuário. Transforme preferências vagas em critérios observáveis, como espaço útil, alcance da ação principal e comportamento ao trocar de modo.
2. Identifique o checkout, a revisão e as alterações ainda locais. Capture uma linha de base com os fluxos prioritários, resultados de testes e evidência de runtime disponível. Registre bloqueios de acesso ou de ferramenta junto ao cenário afetado.
3. Antes de paralelizar, estabilize contratos, componentes compartilhados e fixtures. Dê a cada implementador arquivos sob sua responsabilidade e critérios de aceite. Reserve a integração, os contratos compartilhados e o dispositivo exclusivo para responsáveis identificados. Informe aos agentes que há trabalho concorrente. Se houver alterações sem commit, confira como o checkout delegado as receberá antes de iniciar a rodada.
4. Defina a quantidade de rodadas de todo o loop. Use **3 por padrão**. Se o usuário indicar outra quantidade, por exemplo `rodadas: 5` ou “faça 2 rodadas”, use esse número. A mesma regra vale ao iniciar o loop por um perfil especializado. Registre o total planejado e acompanhe o progresso como `rodada 1 de 3`.

## Conduza cada rodada

1. **Implementação inicial.** Distribua partes independentes se houver autorização para delegar. Os implementadores entregam alterações pequenas, checagens locais e pendências de integração. Comece a revisão quando o conjunto estiver integrado e identificável.
2. **Conselho.** Consulte revisores independentes em modo somente leitura. Dê o objetivo original, os critérios e a revisão atual. Distribua perspectivas quando houver ganho real, por exemplo UX, ciclo de vida, integração ou desempenho. Peça achados reproduzíveis, impacto, evidência e critério de reteste. Consolide duplicatas e resolva divergências pela evidência. Use [`selfstream-conselho`](../selfstream-conselho/SKILL.md) no briefing de quem só avalia.
3. **Correção.** Encaminhe os achados triados a um implementador diferente do revisor. Passe o cenário, o comportamento esperado, os arquivos autorizados e as regressões relevantes. Preserve a atribuição e o estado dos achados. Trate hipóteses como investigação até haver evidência.
4. **Validação.** Um validador independente dos implementadores repete os cenários prioritários e verifica efeitos colaterais na versão integrada. O responsável pelo ciclo confere a evidência e registra o resultado. Reabra achados se a mesma falha persistir, a correção causar regressão ou o artefato testado estiver desatualizado.

Distribua focos como fluxos e acabamento, transições e perda de estado, e regressão integrada conforme o número de rodadas. Conte uma rodada quando a versão integrada for avaliada, os achados da rodada forem tratados e o validador registrar a evidência. Uma rodada sem achados também conta com evidência dos cenários executados. Valide depois da última correção. Se um bloqueio impedir completar o plano, informe quantas rodadas foram concluídas e o que ficou pendente. Quando delegação estiver indisponível, faça as passagens possíveis e identifique quem as conduziu.

## Integre e feche

- Em T3 Code, consulte capacidades antes de delegar por outro provedor e respeite o modelo, as permissões e o ambiente solicitados. Para nova revisão independente, dê a um novo agente o briefing original e os achados que precisam de reteste. Quando houver limite de uso ou reinício, preserve trabalho e confira estado, diffs e evidências antes de retomar. Use os mecanismos de espera da plataforma para tarefas em curso.
- Conclua com os fluxos pedidos no artefato integrado. Registre revisão ou build, alvos, cenários, resultado e referências à evidência. Para mudanças sem commit, identifique também a revisão do diff ou o hash do artefato. Um resultado local, um build de release, um teste em emulador, um teste físico e um serviço no ar têm alcances distintos.
- Traga para o fechamento achados abertos, limitações de fixture, ambientes indisponíveis e validações a refazer após mudanças. Encerre quando os critérios acordados tiverem evidência suficiente ou quando um bloqueio impedir trabalho útil. Preserve os limites de autorização do pedido ao instalar, publicar ou mexer em dados e serviços reais.

Use o [modelo de briefing e registro](references/registro-de-rodada.md) quando houver passagem entre agentes ou rodadas. Escolha apenas os perfis necessários em `.agents/skills`, como frontend, mobile, modelos 3D, cenas 3D, backend, dados para animações, animações, testes ou integração.
