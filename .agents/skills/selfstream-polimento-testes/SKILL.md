---
name: selfstream-polimento-testes
description: Planeja e valida testes para rodadas de polimento, regressão e aceite. Use para transformar fluxos e critérios em evidência executável ou revisar a qualidade da cobertura existente.
---

# Loop de testes da Suite

Use o [loop da Suite](../selfstream-polimento/SKILL.md). Monte a matriz a partir dos fluxos, superfícies e riscos com impacto para o usuário. Para cada cenário, indique estado inicial, estímulo, resultado observável, efeitos permitidos e ambientes que sustentam o aceite.

1. Rode a linha de base aplicável e registre falhas com a revisão e o ambiente. Distinga falha do comportamento, falha de setup e instabilidade. Prefira fixtures pequenas, dados descartáveis e dependências isoladas; reserve dispositivos e bancos compartilhados para um agente por vez.
2. Escolha a menor camada que demonstra a falha e dê aos principais fluxos cobertura pela entrada pública. Para um bug reproduzível e sem cobertura, capture o cenário antes e depois da correção. Verifique efeitos persistidos e efeitos indevidos, como duplicação ao repetir, escrita no documento errado ou áudio que continua após parar.
3. Faça a validação como agente distinto do implementador quando o loop exigir independência. Reexecute os casos corrigidos e os vizinhos relevantes no candidato integrado. Dê ao conselho evidência suficiente para questionar um teste que pode passar mesmo com o defeito presente.
4. Informe revisão, versão do artefato, comando ou roteiro manual, ambientes, resultados e lacunas. Se a suíte ampla falhar, registre o resultado amplo junto com os testes focados. Atribua falhas ao baseline com evidência comparável sempre que viável. Para cobertura pedida pelo usuário, aponte a métrica e os cenários de produto que continuam sem exercício.
