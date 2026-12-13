---
name: selfstream-polimento-dados-animacoes
description: Analisa e valida séries temporais e sinais que alimentam animações, como batidas, amplitude de áudio, telemetria, sensores ou eventos. Use para polir a extração, o mapeamento e a sincronização dos dados com o resultado visual.
metadata:
  opencode/autoinvoke: false
---

# Polimento de dados para animações da Suite

Use o [loop da Suite](../selfstream-polimento/SKILL.md). Defina a pergunta visual e o contrato da trilha de dados: fonte, versão, unidade, origem temporal, taxa, tempo de amostragem, intervalo e tolerância. Identifique se a referência é o tempo da mídia, o relógio de captura, um frame ou um evento discreto.

1. Compare uma amostra real autorizada com fixtures pequenas de resultado conhecido. Inspecione lacunas, duplicatas, desordem, silêncio, clipping, outliers e mudanças de taxa pertinentes. Preserve dados brutos para comparar com os estágios derivados.
2. Registre o mapeamento de valor para propriedade visual. Use gráfico ou trilha sobreposta para avaliar picos, batidas e tendências quando houver diferença relevante. Verifique normalização, interpolação, suavização e quantização com atenção a atraso e saturação. Documente unidades e as decisões que mudam a leitura.
3. Meça erro de alinhamento, deriva, latência, jitter ou erro de detecção de acordo com o sinal. Compare em mais de uma cadência com o mesmo tempo de referência. Exercite pause/resume, seek, loop, mudança de velocidade e lacunas quando fizerem parte da reprodução.
4. Peça ao conselho que verifique dados e render final. Compare a referência com a propriedade animada no mesmo intervalo e revise o vídeo no alvo. Separe precisão do detector, erro de relógio, mapeamento visual e custo do render. Entregue um caso reproduzível para cada correção e repita a comparação na versão integrada.

Para problemas de direção de movimento, interruptibilidade e comportamento da animação no produto, use também [`selfstream-polimento-animacoes`](../selfstream-polimento-animacoes/SKILL.md).
