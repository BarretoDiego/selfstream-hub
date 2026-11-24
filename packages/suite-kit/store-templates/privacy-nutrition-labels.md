# Template — Privacy Nutrition Labels (Apple) & Data Safety (Google Play)

Os apps da **Barreto Personal Suite** operam em arquitetura estritamente **client ↔ servidor privado do próprio usuário** (self-hosted), sem servidores centrais operados pelo desenvolvedor, sem telemetria e sem anúncios.

## 1. Apple App Privacy (App Store Connect)

| Pergunta no App Store Connect | Resposta Padrão da Suite |
|---|---|
| Do you or your third-party partners collect data from this app? | **No, we do not collect data from this app.** *(ver nota abaixo)* |
| Data Used to Track You | **None** |
| Data Linked to You | **None** |
| Data Not Linked to You | **None** |

> **Nota importante sobre a definição da Apple:** A Apple define "coleta" como transmissão de dados fora do dispositivo de forma que o desenvolvedor ou terceiros contratados possam acessá-los. Como todo tráfego ocorre exclusivamente entre o dispositivo e o servidor escolhido e controlado pelo próprio usuário (self-hosted), o desenvolvedor não coleta nenhum dado. Caso um app específico faça consultas opcionais a APIs externas de terceiros (ex.: capas/metadados via MusicBrainz/TMDB/OpenLibrary diretamente do cliente em vez do servidor), declare apenas essa interação ou realize-a exclusivamente pelo servidor do usuário.

## 2. Google Play Data Safety

| Seção | Resposta Padrão da Suite |
|---|---|
| Does your app collect or share any of the required user data types? | **No** |
| Is all of the user data collected by your app encrypted in transit? | **Yes** (HTTPS/TLS obrigatório no Pareamento v2 — Tailscale HTTPS ou LAN HTTPS com fingerprint SHA-256) |
| Third-party SDKs / Ads / Analytics | **None** |
| Account deletion | Não há contas gerenciadas pelo desenvolvedor; dados locais e tokens de dispositivo (Keystore) podem ser apagados a qualquer momento em **Ajustes → Desparear**. |

## 3. Regra de Engenharia para Manter o Selo "Data Not Collected"

1. **Nunca** embutir SDKs de analytics, crash reporting remoto (Sentry SaaS, Firebase Crashlytics) ou anúncios nos builds de loja.
2. **Consultas externas** (capas, metadados, letras, TMDB, MusicBrainz) devem preferencialmente rodar no **servidor do homelab** (não no app cliente).
3. Logs de diagnóstico ficam **somente locais** e só são exportados se o usuário acionar explicitamente **Exportar diagnóstico**.
