# Skills de polimento da Suite

Comece com `$selfstream-polimento` para coordenar o ciclo completo. Se o trabalho for de uma disciplina só, chame a skill específica. Cada perfil usa o mesmo ciclo e acrescenta critérios e evidências do próprio domínio.

| Skill | Quando usar |
| --- | --- |
| `selfstream-polimento` | Coordenar escopo, implementação, conselho, correções, retomada e validação integrada. |
| `selfstream-conselho` | Revisar uma entrega como conselheiro em modo somente leitura. |
| `selfstream-polimento-frontend` | Refinar UI, UX, acessibilidade e fluxos web, desktop e multiplataforma. |
| `selfstream-polimento-mobile` | Polir a experiência em iOS e Android com padrões nativos, toque, acessibilidade e uso de hardware quando melhora o fluxo. |
| `selfstream-polimento-modelos-3d` | Aprovar forma, materiais, rig e exportação de um asset individual. |
| `selfstream-polimento-cenas-3d` | Aprovar câmera, luz, interação e desempenho do conjunto no produto. |
| `selfstream-polimento-backend` | Revisar contratos, persistência, concorrência e recuperação de falhas. |
| `selfstream-polimento-dados-animacoes` | Verificar sinais, métricas e alinhamento dos dados que dirigem movimento. |
| `selfstream-polimento-animacoes` | Refinar transições, timing e resposta a gestos ou eventos. |
| `selfstream-polimento-testes` | Transformar cenários de produto em testes e validar cobertura e regressões. |
| `selfstream-polimento-integracao` | Verificar pareamento, sincronização e integração entre apps, dispositivos e serviços. |

O loop tem **3 rodadas por padrão**, inclusive ao usar um perfil especializado. Para escolher outro total, inclua `rodadas: 5` ou peça “faça 5 rodadas”. Na retomada, a contagem continua de onde parou.

> Use `$selfstream-polimento` com os perfis de frontend e testes. Faça 5 rodadas na galeria e no editor. Pode delegar as duas superfícies em paralelo. Quero um conselho independente, um implementador para os achados e validação no app integrado, em web e Android.

Os briefings e resultados podem seguir o [modelo de rodada](../.agents/skills/selfstream-polimento/references/registro-de-rodada.md). O ciclo foi extraído das revisões do Muro e do Sarau, da avaliação visual e de câmera do Vitrola e da auditoria de UX e integração do Portal.

## Instalação e versionamento

Na raiz de um checkout permanente da Suite, execute:

```sh
python3 scripts/install-polimento-skills.py
python3 scripts/install-polimento-skills.py --check
```

O script instala links do usuário para os diretórios das skills. Ele pode rodar de novo e sinaliza caminhos ocupados por outra instalação. As skills ficam em `~/.agents/skills` para Codex, OpenCode e Gemini CLI, em `~/.claude/skills` para Claude Code (ou `CLAUDE_CONFIG_DIR`) e em `~/.gemini/config/skills` para Antigravity. Se uma sessão já tiver carregado seu catálogo, recarregue as skills quando o provedor oferecer esse recurso ou abra uma nova sessão. Um agente em andamento também pode ler o `SKILL.md` diretamente do checkout.

O Git reúne as skills em `.agents/skills/`, este guia e o instalador. Para distribuir para outro host sem o checkout, copie `.agents/skills/selfstream-*` e `scripts/install-polimento-skills.py` para um diretório persistente, preservando os caminhos relativos. Execute o instalador na conta que roda os provedores nesse ambiente.
