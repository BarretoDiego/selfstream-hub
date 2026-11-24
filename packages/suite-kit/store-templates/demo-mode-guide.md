# Guia de Implementação — Modo Demonstração (`DEMO_MODE=1`) para Revisores de Loja

Revisores da **Apple App Store** e da **Google Play** não possuem uma tailnet Tailscale nem um homelab rodando os serviços da Suite. Sem um Modo Demonstração autocontido, apps self-hosted frequentemente são rejeitados (ex.: Apple Guideline 2.1 — *App Completeness*).

## 1. Requisitos do Modo Demonstração

1. **Acesso em 1 toque** na tela de boas-vindas / pareamento:
   - Botão principal: **Parear com QR Code**
   - Link discreto abaixo: **Explorar Modo Demonstração**
   - Seção recolhida: **Avançado** (URL manual / token / diagnóstico)
2. **100% offline / local**:
   - Ativável em runtime pelo botão da tela inicial ou em build-time via `DEMO_MODE=1` (para geração automática de screenshots de loja).
   - Não tenta conectar em nenhum servidor externo nem em `*.ts.net`.
3. **Dados sintéticos ou domínio público (zero dados pessoais)**:
   - **Fototeca**: 6–12 fotos de amostra em domínio público/CC0 com datas, álbuns e simulação de barra de sincronização.
   - **Cinemateca**: 1 mostra curada fictícia com 4 filmes de domínio público (ex.: Chaplin, Méliès, Keaton), fichas técnicas, caderno de cinema e simulação de sala de projeção.
   - **Discoteca**: 2–3 faixas curtas livres de royalties (CC0) para demonstrar player, fila, letras e offline.
   - **Biblioteca**: 2 EPUBs de domínio público (ex.: Machado de Assis) demonstrando leitor, progresso e notas.
   - **Dita**: simulação de ditado, reescrita e histórico local sem exigir relay ativo.
4. **Banner claro de estado**:
   - Exibir faixa discreta no topo: `"Modo Demonstração (dados locais de exemplo) — Conectar servidor"`.
   - Ao sair do Modo Demonstração, limpar o estado temporário sem afetar configurações reais.

## 2. Variáveis de Ambiente Padronizadas

| Variável | Valores | Efeito |
|---|---|---|
| `APP_FLAVOR` | `public` *(padrão)* \| `personal` | Em `public`, proíbe qualquer URL/credencial pessoal; em `personal`, permite presets locais do autor. |
| `DEMO_MODE` | `0` *(padrão)* \| `1` | Em `1`, inicia direto no modo demonstração (útil para E2E e screenshots automatizados). |

## 3. Verificação em CI

Inclua um teste automatizado que inicializa o cliente com `DEMO_MODE=1` (sem rede) e valida que as telas principais renderizam sem erros nem chamadas HTTP bloqueantes.
