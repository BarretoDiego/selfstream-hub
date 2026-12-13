---
name: selfstream-polimento-integracao
description: Conduz o loop de validação ponta a ponta entre apps, dispositivos e serviços da Suite. Use para verificar descoberta, pareamento, sincronização, links entre apps ou o funcionamento do build no ambiente de uso.
metadata:
  opencode/autoinvoke: false
---

# Polimento da integração da Suite

Use o [loop da Suite](../selfstream-polimento/SKILL.md). Leia o `AGENTS.md` e os contratos atuais da Suite. Registre versões e origem de cada lado, endpoints, ponto de entrada, estado inicial e a matriz pedida de web, desktop, mobile, emulador, dispositivo e host remoto. Dê dono ao ambiente compartilhado e use dados descartáveis quando possível.

1. Valide contratos localmente com as ferramentas e fixtures já existentes. Para pareamento, siga o contrato atual de descoberta, manifesto, saúde, TLS, credencial individual e revogação conforme o escopo. Para sincronização, cubra criação em uma ponta, leitura em outra, alteração concorrente, reconexão e feedback de conflito quando aplicáveis.
2. Rode o caminho pelo produto, como abrir o app A, parear, acionar o app B e conferir o efeito. Exercite alvo indisponível, credencial expirada e restauração da conexão quando pertinentes. Identifique exatamente qual cliente, build e serviço responderam. Em T3, siga as ferramentas de preview ou dispositivo quando a tarefa se enquadrar nas regras do ambiente.
3. Peça revisão independente dos contratos de integração e a um validador que repita os fluxos usando a revisão integrada. Guarde evidência de cada ponta, incluindo diferenças entre debug, release, emulador, dispositivo físico e serviço remoto.
4. Ao encerrar, informe os destinos realmente verificados. Se o host desejado ficar inacessível, registre o ambiente alternativo usado e deixe o cenário remoto em aberto. Atue em contas, serviços e dispositivos dentro da autorização do pedido e use as rotinas próprias da Suite para publicação quando ela fizer parte da entrega.
