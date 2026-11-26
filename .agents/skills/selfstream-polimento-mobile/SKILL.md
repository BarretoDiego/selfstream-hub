---
name: selfstream-polimento-mobile
description: Conduz o polimento de UI e UX de apps iOS e Android com revisão por rodadas. Use para refinar fluxos de toque e navegação, aparência nativa, acessibilidade, fluidez e uso de recursos do dispositivo.
---

# Polimento de interface mobile da Suite

Use o [loop da Suite](../selfstream-polimento/SKILL.md), com **3 rodadas por padrão** ou o total indicado pelo usuário. Comece pelas tarefas que as pessoas mais fazem e pelas que têm maior custo de erro. Use o app no dispositivo representativo disponível para registrar a linha de base com o mesmo fluxo, conteúdo e build que orientarão a comparação. Escolha critérios observáveis, como concluir com uma mão, recuperar um rascunho após sair ou reduzir o tempo entre o toque e a resposta.

## Desenhe para a tarefa e a plataforma

- Dê destaque à ação principal e espaço ao conteúdo. Use tipografia, contraste, cor, ícones e movimento para comunicar hierarquia, estado e continuidade. Revele controles secundários no momento em que forem úteis. Preserve a identidade da Suite e adote padrões de navegação, retorno, seleção e feedback familiares em cada sistema.
- Confira áreas seguras, teclado, alcance dos controles, tamanho dos alvos de toque, conflito entre gestos, rolagem e layouts nos tamanhos e orientações relevantes. Dê alternativa acessível para ações que dependam de gesto. Exercite texto ampliado, VoiceOver ou TalkBack, contraste e movimento reduzido nas telas impactadas.
- Teste conteúdo realista e estados de carregamento, erro, vazio, acesso negado e offline pertinentes. Verifique se voltar, girar a tela, trocar de app ou receber uma interrupção preserva o que importa. Faça o feedback acompanhar a conclusão real da ação e deixe clara a recuperação quando ela falhar.

## Escolha recursos do dispositivo pelo benefício

- Relacione cada recurso a um ganho identificável para o usuário. Háptica pode confirmar um encaixe, câmera pode encurtar um pareamento por QR, caneta pode dar precisão a um traço e GPU pode manter fluida uma cena ou um canvas. Use áudio, sensores, biometria ou Bluetooth quando o fluxo precisar. Preserve as integrações nativas do app e o suporte aos dispositivos e versões de sistema previstos.
- Verifique disponibilidade, permissões e configurações do sistema antes de depender do recurso. Solicite acesso no contexto de uso e ofereça recuperação ou alternativa coerente quando o recurso estiver indisponível, desativado ou negado. Refaça o caminho ao interromper a sessão ou desconectar o periférico e libere recursos conforme o ciclo de vida.
- Em caminhos sensíveis, meça o que afeta a tarefa, como latência de toque, tempo de quadro ou resposta de áudio. Compare o mesmo cenário antes e depois no build e aparelho representativos. Para recursos contínuos, observe também memória, bateria e temperatura durante uso prolongado quando forem relevantes. Confira o aparelho de menor capacidade previsto e ajuste a qualidade ou a frequência de atualização conforme o que as medições indicarem.

## Itere com evidência mobile

1. Em cada rodada, entregue ao conselho o fluxo original, a versão integrada e o cenário a repetir. Peça que observe a interação em uso, registre onde a pessoa hesita, o que falha e o comportamento esperado. Use vídeo para gestos e transições e métricas para gargalos de desempenho.
2. Passe os achados priorizados ao implementador. O validador repete a mesma tarefa e um cenário próximo para verificar o ganho e possíveis regressões, incluindo a alternativa sem o recurso de hardware quando ela existir. Leve à próxima rodada o que a evidência ainda mostrar que pode melhorar.
3. Faça o aceite pelo ponto de entrada normal no build integrado. Simulador ou emulador podem cobrir layout, navegação e estados reproduzíveis. Confirme em dispositivo físico os critérios que dependem de periféricos, sensação háptica, sensores, latência ou energia. Registre modelo, versão do sistema, build, cenário e resultado. Quando um alvo físico estiver indisponível, deixe explícitos os critérios que ficaram sem confirmação. Em T3, siga as ferramentas de dispositivo do ambiente.
