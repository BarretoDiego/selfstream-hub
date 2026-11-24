# Store Templates — Barreto Personal Suite

Templates padronizados para publicar qualquer aplicativo da suite na **Apple App Store**, **Google Play Store**, **F-Droid / Obtainium** e **GitHub Releases**, mantendo conformidade com **GNU AGPL-3.0-or-later** e higiene de build público.

## Arquivos incluídos

| Arquivo | Finalidade |
|---|---|
| [app-store-connect.md](app-store-connect.md) | Checklist, metadados, Export Compliance, revisão Apple e TestFlight |
| [google-play-console.md](google-play-console.md) | Metadados, Data Safety, permissões sensíveis e faixas de publicação |
| [fdroid-obtainium.md](fdroid-obtainium.md) | Metadados Fastlane/F-Droid, builds reproduzíveis e receita Obtainium |
| [privacy-nutrition-labels.md](privacy-nutrition-labels.md) | Respostas padronizadas para App Privacy (Apple) e Data Safety (Google) |
| [demo-mode-guide.md](demo-mode-guide.md) | Implementação de `DEMO_MODE=1` para revisores sem homelab configurado |

## Pré-requisitos obrigatórios antes de qualquer submissão

1. `APP_FLAVOR=public` — zero referências a tailnets pessoais (`*.sua-tailnet.ts.net`), IPs domésticos ou contas privadas.
2. Tela **Sobre & Licenças** exibindo: GNU AGPL-3.0-or-later, atribuição a **Diego Barreto**, link do repositório no GitHub e `THIRD-PARTY-NOTICES.md`.
3. Política de Privacidade pública baseada em `../legal/PRIVACY_POLICY_TEMPLATE.md`.
4. **Modo Demonstração** acessível sem servidor para revisores das lojas.
5. **Pareamento v2** como fluxo principal, com campos manuais recolhidos em **Avançado**.
