# Protocolo de Pareamento

Todos os apps do **SelfStream Hub** (Lobby, Vitrola, Matinê, Revela Photos, Lume Books, Folio, Nota Bene, Baú Drive, Almanaque, Dita Keyboard e Engine Room) compartilham o mesmo contrato de pareamento para garantir configuração simples, segura e consistente entre Mac, Linux, Windows, Android, iOS e Web.

## 1. Princípio de UX (Configuração Simples + "Avançado")

- **Tela inicial de conexão**:
  1. Botão principal: **Parear com QR Code** (ou **Conectar via link de convite**).
  2. Lista automática de servidores descobertos na Tailnet (quando disponível).
  3. Seção recolhida por padrão: **Avançado** (permite inserir URL manual, porta customizada, token mestre/manual, fingerprint TLS e diagnósticos de rota).
- O usuário comum nunca precisa copiar IP, porta ou token manualmente.

## 2. Formato do QR Code

```text
<app>://pair?v=2&name=<nome>&pair=<segredo>&url=<https1>&url=<https2>&fp=<sha256>
```

- `<app>`: esquema do app (`lobby`, `dita`, `vitrola`, `revela-photos`, `matine`, `lume-books`, `bau-drive`, `nota-bene`, `folio`, `almanaque`, `engine-room`, `suite`).
- `v`: `2` (versão do protocolo no contrato de URI e `pairing.version: 2` no manifesto).
- `name`: nome legível do servidor (`encodeURIComponent`, ex.: `SelfStream HomeLab`).
- `pair`: segredo efêmero de **32 caracteres hex** (16 bytes aleatórios), uso único, validade de **10 minutos**. **Nunca** incluir o token mestre no QR.
- `url`: pode repetir várias vezes em ordem de preferência:
  1. **Mesh HTTPS** (Modo Easy Tailscale `https://<host>.<tailnet>.ts.net:<porta>` **ou** Modo Full Self-Hosted Headscale + Caddy `https://<host>.<seu-dominio>:<porta>` / `https://<app>.<seu-dominio>`) — nunca fazer hardcode de `*.ts.net`; ler `MagicDNSSuffix` dinamicamente de `tailscale status --json`.
  2. **Rede local HTTPS** (`https://192.168.x.y:<porta>`)
  3. **URL HTTPS própria** (proxy reverso)
- `fp`: obrigatório apenas quando há rota de rede local ou IP cru sem DNS (incluindo CGNAT `100.64.0.0/10`); SHA-256 em hex minúsculo (sem `:`) do DER do certificado folha.

## 3. Validação TLS por Rota

Implementação de referência em `packages/suite-kit/pairing-v2/tls.ts` (`@selfstream/kit/pairing/tls` ou `@selfstream/kit/pairing-v2/tls`; veja também [networking-tailscale-headscale.md](networking-tailscale-headscale.md)):

- **Qualquer domínio HTTPS válido** — seja **Tailscale (`*.ts.net`)**, domínio customizado **Headscale + Caddy (`*.<MagicDNSSuffix>`)** ou **domínio público próprio** com certificado válido: validação padrão do sistema operacional (`system-tls`: cadeia TLS + hostname), **sem pinagem manual** e sem exigir `fp`.
- **IPs privados / LAN / sem DNS** (RFC1918 `10/8`, `172.16/12`, `192.168/16`, mDNS `*.local`, link-local `169.254/16`, `fe80::/10`, CGNAT `100.64/10` sem DNS, IPv6 ULA `fc00::/7`, loopback): **exige** correspondência exata com `fp` (`pinned-lan-fingerprint`).

## 4. Fluxo de Aprovação (4 passos)

1. **Claim (Cliente → Servidor)**:
   `POST <url>/v1/pair/claim` (sem `Authorization`):
   ```json
   { "secret": "<pair>", "device": "Galaxy S24+", "platform": "android", "nonce": "<16 hex aleatórios>" }
   ```
   Resposta `202 Accepted`:
   ```json
   { "requestId": "<32 hex>", "code": "625877", "expiresInSec": 120 }
   ```
   **Cálculo do código de 6 dígitos**:
   `code = String(uint32_be(HMAC_SHA256(key = hex_decode(secret), msg = utf8(nonce))[0..4]) % 1_000_000).padStart(6, "0")`
   - **Vetor de teste obrigatório**:
     - `secret = "00112233445566778899aabbccddeeff"`
     - `nonce = "0123456789abcdef"`
     - `code = "625877"`
   - O cliente calcula o código localmente e aborta imediatamente se divergir do servidor.

2. **Aprovação no Servidor/Desktop**:
   Exibe: `"‘Galaxy S24+’ quer conectar — código 625 877"` com **Recusar** (foco padrão) e **Aprovar** (com escolha de perfil/permissão, ex.: Dono vs Amigo).

3. **Polling & Entrega de Token (Cliente → Servidor)**:
   `GET <url>/v1/pair/claim/<requestId>` com header `X-Pair-Secret: <pair>` a cada `1.5s`:
   - `{"status": "pending"}`
   - `{"status": "denied"}` / `{"status": "expired"}`
   - `{"status": "approved", "token": "<64 hex exclusivo do aparelho>", "deviceId": "...", "role": "owner|friend", "user": {...}}`
   - O servidor mantém cópia de reentrega por até **60s** caso a resposta se perca na rede.
   - Assim que persiste o token em armazenamento seguro (`Keychain` / `Android Keystore` / `expo-secure-store`), o cliente chama `POST <url>/v1/pair/claim/<requestId>/ack` com `X-Pair-Secret: <pair>`, e o servidor apaga a cópia em memória.

4. **Uso autenticado**:
   - Todas as chamadas subsequentes usam `Authorization: Bearer <token>`.
   - `GET <url>/v1/pair` (Bearer) confirma o pareamento e devolve `{ name, app, version, deviceId, role, capabilities }`.

## 5. Regras de Segurança e Rate Limiting

- Máximo de **5 claims** por segredo (`429 too_many_claims`); aprovação única invalida o segredo (`410 secret_used`) e nega demais claims pendentes.
- Rate limit por IP nas rotas públicas `/v1/pair/claim*`: 10 claims/min e 90 consultas/min (respeitando o último salto de `X-Forwarded-For` atrás do `tailscale serve`).
- O servidor grava **apenas o hash SHA-256** dos tokens em `devices.json` (permissão `0600`, gravação atômica).
- Rotas administrativas (`/v1/admin/pair/*`, `/v1/admin/devices*`) aceitam apenas `127.0.0.1` ou autenticação de administrador (`owner`).
