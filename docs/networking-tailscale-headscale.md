# Rede Mesh da Suite: Modo Easy (Tailscale) e Modo Full Self-Hosted (Headscale + Caddy)

O padrão de integração da **Barreto Personal Suite** define **dois modos de rede mesh privada** usando o **mesmo cliente oficial do Tailscale** em Linux, macOS, Windows, Android e iOS, sem abrir portas públicas de aplicativos na internet.

| Aspecto | Modo Easy (**Tailscale**) | Modo Full Self-Hosted (**Headscale + Caddy**) |
|---|---|---|
| **Control Plane** | Tailscale gerenciado (`controlplane.tailscale.com`) | **Headscale** auto-hospedado em VPS/servidor próprio |
| **Cliente nos aparelhos** | App oficial Tailscale | Mesmo app oficial Tailscale, configurado com o servidor alternativo |
| **DNS da rede** | MagicDNS (`*.<tailnet>.ts.net`) | MagicDNS do Headscale (`*.<seu-dominio>`, ex.: `*.mesh.exemplo.com`) |
| **Certificado TLS (HTTPS)** | Automático via `tailscale serve --bg --https=<porta>` | **Caddy** (ou proxy reverso com Let's Encrypt) em `https://<host>.<seu-dominio>:<porta>` ou subdomínios (`https://<app>.<seu-dominio>`) |
| **Compartilhamento com amigos** | **Tailscale Sharing + Grants** | **Headscale HuJSON ACLs / Grants** |
| **Validação TLS no app** | Cadeia padrão do SO (`system-tls`) | Cadeia padrão do SO (`system-tls`) |
| **Serviços externos neste exemplo** | Control plane Tailscale | Autoridade ACME e provedor DNS |

---

## 1. Regra de Ouro para Todos os Apps (Zero Hardcode de `*.ts.net`)

1. **Nunca** assuma nem faça hardcode do sufixo `*.ts.net` no código de produção dos apps.
2. **Descoberta dinâmica de DNS**: sempre leia `MagicDNSSuffix` dinamicamente de `tailscale status --json` (helper oficial em `packages/suite-kit/discovery/client.ts` via `parseTailscaleNetworkInfo()` / `TailnetDiscoveryClient.getNetworkInfo()`).
3. **Bind interno exclusivo em `127.0.0.1`**: todos os servidores da suite continuam ouvindo apenas em loopback (`127.0.0.1:<porta_local>`). Quem termina TLS e controla acesso é `tailscale serve` (Modo Easy) ou **Caddy** (Modo Full Self-Hosted).
4. **Encaminhamento de IP real**: tanto `tailscale serve` quanto **Caddy** enviam `X-Forwarded-For`; o Pareamento v2 extrai o último salto (`extractClientIp` em `packages/suite-kit/pairing-v2/server.ts`) para rate limiting sem confiar em headers forjados.

---

## 2. Modo Easy — Tailscale (`tailscale serve` + Tailscale Sharing)

Ideal para subir a suite inteira em minutos sem gerenciar VPS, DNS externo nem proxy reverso.

### 2.1. Expor cada serviço no homelab

Use as portas canônicas de [ports-and-routes.md](ports-and-routes.md):

```bash
# Exemplos (sempre apontando para 127.0.0.1:<porta_local>)
tailscale serve --bg --https=8510 http://127.0.0.1:4510   # Núcleo (Hub & SSO)
tailscale serve --bg --https=8480 http://127.0.0.1:4880   # Fototeca
tailscale serve --bg --https=8490 http://127.0.0.1:4990   # Cinemateca
tailscale serve --bg --https=8500 http://127.0.0.1:4318   # Biblioteca
tailscale serve --bg --https=8520 http://127.0.0.1:4520   # Arquivoteca
tailscale serve --bg --https=8530 http://127.0.0.1:4530   # Caderno
tailscale serve --bg --https=8540 http://127.0.0.1:4540   # Hemeroteca
tailscale serve --bg --https=8550 http://127.0.0.1:4550   # Agenda
tailscale serve --bg --https=8460 http://127.0.0.1:3140   # Dita
```

### 2.2. Compartilhamento com amigos (Tailscale Sharing + Grants)

Compartilhe **apenas** o nó do homelab com o amigo e restrinja as portas no Policy File (HuJSON) do Tailscale para que amigos acessem somente portas voltadas a clientes (nunca SSH, Lidarr, FileBrowser ou workers internos):

```jsonc
{
  "grants": [
    {
      "src": ["autogroup:shared"],
      "dst": ["tag:homelab"],
      "ip": [
        "tcp:8470", // Discoteca (Navidrome)
        "tcp:8475", // Discoteca Web
        "tcp:8480", // Fototeca
        "tcp:8490", // Cinemateca
        "tcp:8500", // Biblioteca
        "tcp:8510", // Núcleo
        "tcp:8520", // Arquivoteca
        "tcp:8530", // Caderno
        "tcp:8540", // Hemeroteca
        "tcp:8550"  // Agenda
      ]
    }
  ]
}
```

---

## 3. Modo Full Self-Hosted — Headscale + Caddy

Ideal para soberania total, sem depender do control plane comercial da Tailscale.

### 3.1. Configurar MagicDNS no Headscale (`config.yaml`)

```yaml
server_url: https://headscale.seu-dominio.com
dns:
  magic_dns: true
  base_domain: mesh.seu-dominio.com
  override_local_dns: false
policy:
  mode: file
  path: /etc/headscale/policy.hujson
```

### 3.2. Conectar dispositivos (usando o app oficial Tailscale)

- **Linux / macOS / Windows**:
  ```bash
  tailscale up --login-server https://headscale.seu-dominio.com
  ```
- **Android**: abrir as configurações do Tailscale → *Accounts* → menu (`⋮`) → *Use an alternate server* → informar `https://headscale.seu-dominio.com`.
- **iOS / iPadOS**: siga as instruções para Apple em `https://headscale.seu-dominio.com/apple`.

Depois de conectado, `tailscale status --json` retornará automaticamente:
- `MagicDNSSuffix: "mesh.seu-dominio.com"`
- `DNSName: "homelab.mesh.seu-dominio.com."`

O `@barreto-suite/kit` detecta automaticamente `mode: "headscale"` e passa a sondar `https://<peer>.mesh.seu-dominio.com:<porta>` sem nenhuma configuração manual de `.ts.net`.

### 3.3. TLS automático com Caddy no Homelab

Como o Headscale não emite certificados `*.ts.net`, o **Caddy** termina TLS com **Let's Encrypt** (via desafio **DNS-01**, mantendo o homelab 100% fechado na internet pública!) escutando apenas na interface Tailscale/Headscale (`bind <IP_TAILSCALE_DO_HOMELAB>`):

Use uma build do Caddy com o módulo DNS do provedor e configure o token fora do Caddyfile. Para subdomínios por app, configure também a resolução privada para o IP mesh e informe essas URLs em `extraBaseUrls`.

#### Opção 3.3.A — Por porta canônica (`https://homelab.mesh.seu-dominio.com:<porta>`)

```caddyfile
{
  auto_https disable_redirects
  acme_dns cloudflare {env.CF_API_TOKEN}
}

homelab.mesh.seu-dominio.com:8510 {
  bind {$TAILSCALE_IP}
  reverse_proxy 127.0.0.1:4510
}

homelab.mesh.seu-dominio.com:8480 {
  bind {$TAILSCALE_IP}
  reverse_proxy 127.0.0.1:4880
}

homelab.mesh.seu-dominio.com:8490 {
  bind {$TAILSCALE_IP}
  reverse_proxy 127.0.0.1:4990
}

homelab.mesh.seu-dominio.com:8500 {
  bind {$TAILSCALE_IP}
  reverse_proxy 127.0.0.1:4318
}

homelab.mesh.seu-dominio.com:8520 {
  bind {$TAILSCALE_IP}
  reverse_proxy 127.0.0.1:4520
}

homelab.mesh.seu-dominio.com:8530 {
  bind {$TAILSCALE_IP}
  reverse_proxy 127.0.0.1:4530
}

homelab.mesh.seu-dominio.com:8540 {
  bind {$TAILSCALE_IP}
  reverse_proxy 127.0.0.1:4540
}

homelab.mesh.seu-dominio.com:8550 {
  bind {$TAILSCALE_IP}
  reverse_proxy 127.0.0.1:4550
}
```

#### Opção 3.3.B — Por subdomínio limpo (`https://<app>.mesh.seu-dominio.com` na porta 443)

```caddyfile
nucleo.mesh.seu-dominio.com {
  bind {$TAILSCALE_IP}
  reverse_proxy 127.0.0.1:4510
}
fototeca.mesh.seu-dominio.com {
  bind {$TAILSCALE_IP}
  reverse_proxy 127.0.0.1:4880
}
cinemateca.mesh.seu-dominio.com {
  bind {$TAILSCALE_IP}
  reverse_proxy 127.0.0.1:4990
}
biblioteca.mesh.seu-dominio.com {
  bind {$TAILSCALE_IP}
  reverse_proxy 127.0.0.1:4318
}
arquivoteca.mesh.seu-dominio.com {
  bind {$TAILSCALE_IP}
  reverse_proxy 127.0.0.1:4520
}
caderno.mesh.seu-dominio.com {
  bind {$TAILSCALE_IP}
  reverse_proxy 127.0.0.1:4530
}
hemeroteca.mesh.seu-dominio.com {
  bind {$TAILSCALE_IP}
  reverse_proxy 127.0.0.1:4540
}
agenda.mesh.seu-dominio.com {
  bind {$TAILSCALE_IP}
  reverse_proxy 127.0.0.1:4550
}
dita.mesh.seu-dominio.com {
  bind {$TAILSCALE_IP}
  reverse_proxy 127.0.0.1:3140
}
```

> Ambas as opções funcionam de imediato no Pareamento v2: basta colocar a URL HTTPS correspondente no QR (`url=https://...`).

### 3.4. Compartilhamento com Amigos via Headscale HuJSON ACLs / Grants

Em `/etc/headscale/policy.hujson`, separe os usuários donos (`group:owners`) dos amigos (`group:friends`) usando Grants (em versões que oferecem esse suporte) ou ACLs por porta:

```jsonc
{
  "groups": {
    "group:owners": ["diego@"],
    "group:friends": ["amigo1@", "amigo2@"]
  },
  "tagOwners": {
    "tag:homelab": ["group:owners"]
  },
  "grants": [
    {
      "src": ["group:owners"],
      "dst": ["*"],
      "ip": ["*"]
    },
    {
      "src": ["group:friends"],
      "dst": ["tag:homelab"],
      "ip": [
        "tcp:443",  // se usar subdomínios Caddy (Opção 3.3.B)
        "tcp:8470",
        "tcp:8475",
        "tcp:8480",
        "tcp:8490",
        "tcp:8500",
        "tcp:8510",
        "tcp:8520",
        "tcp:8530",
        "tcp:8540",
        "tcp:8550"
      ]
    }
  ]
}
```

---

## 4. Política Unificada de Validação TLS por Rota (`@barreto-suite/kit`)

Independentemente de estar no **Modo Easy (Tailscale)** ou **Modo Full Self-Hosted (Headscale + Caddy)**, a regra de validação TLS em `packages/suite-kit/pairing-v2/tls.ts` é idêntica:

| Tipo de Rota na URL HTTPS | Exemplos | Política TLS | Exige `fp` no QR? | Prioridade |
|---|---|---|---|---|
| **Tailscale MagicDNS** | `https://homelab.tailxxxx.ts.net:8480` | `system-tls` (cadeia do SO) | Não | 1 |
| **Headscale MagicDNS** (`MagicDNSSuffix` detectado dinamicamente) | `https://homelab.mesh.exemplo.com:8480` | `system-tls` (cadeia do SO) | Não | 1 |
| **Domínio HTTPS próprio (Caddy / Proxy Reverso)** | `https://fototeca.exemplo.com` | `system-tls` (cadeia do SO) | Não | 3 *(ou 1 se casar com `MagicDNSSuffix`)* |
| **LAN / IP privado / mDNS / CGNAT sem DNS** | `192.168.x.y`, `10.x.y.z`, `172.16-31.x.y`, `100.64.0.0/10`, `*.local`, `169.254/16`, `fe80::/10`, `fc00::/7`, loopback | `pinned-lan-fingerprint` (SHA-256 exato do DER folha) | **Sim (obrigatório)** | 2 |

> **Observação sobre CGNAT `100.64.0.0/10`:** usar um IP cru da Tailnet/Headscale (`https://100.64.0.20:8480`) sem nome DNS não permite validação de hostname Let's Encrypt e por isso exige `fp` explícito no QR. Sempre prefira o hostname DNS do Tailscale ou do Headscale + Caddy.

Referências: [clientes Headscale](https://headscale.net/stable/usage/getting-started/), [políticas Headscale](https://headscale.net/stable/ref/policy/) e [opções globais do Caddy](https://caddyserver.com/docs/caddyfile/options).
