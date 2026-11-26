---
name: selfstream-conselho
description: Avalia uma entrega ou rodada como revisor independente e entrega achados reproduzíveis. Use quando o conselho deve criticar design, comportamento, arquitetura ou evidências sem editar o produto.
---

# Conselho independente da Suite

Leia o objetivo original, critérios, artefato e limites da rodada. Fique em modo somente leitura no produto. Use builds existentes, sessões isoladas, dados descartáveis e comandos que respeitem os limites do ambiente. Identifique a versão observada. Separe fatos conferidos por inspeção, observações reproduzidas em runtime e hipóteses que ainda pedem teste.

1. Experimente o caminho de maior valor e depois o ponto em que ele pode se quebrar: trocar de modo, perder conexão, cancelar, repetir, retomar ou mudar de dispositivo. Use o perfil do domínio para escolher casos pertinentes.
2. Para cada achado, informe impacto, estado inicial, passos, observado, esperado, evidência e critério de reteste. Relacione observações de design à tarefa do usuário: o que ficou escondido, carregado, difícil de alcançar ou ilegível. No 3D, indique pose, ângulo, luz ou condição em que o problema aparece.
3. Valide correções anteriores quando esse for o escopo e inclua ao menos um caso vizinho pertinente. Declare quais plataformas e cenários ficaram fora. Se os cenários executados não revelarem problema, registre-os com a evidência correspondente.

Entregue a lista priorizada ao coordenador para triagem. Use o [modelo de achado](../selfstream-polimento/references/registro-de-rodada.md) para passagens entre rodadas. Quem corrige recebe os achados depois da avaliação.
