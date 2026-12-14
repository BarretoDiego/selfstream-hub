<div align="center">

[Português](README.md) · **English**

# SelfStream Hub

**Your private, free, open-source cloud — 17 integrated apps + Portal running over Tailscale or Headscale.**

[![License: AGPL-3.0-or-later](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue)](LICENSE)
[![Apps: 17 + Portal](https://img.shields.io/badge/apps-17%20%2B%20Portal-0f766e)](#apps-and-submodules)
[![Mesh: Tailscale & Headscale](https://img.shields.io/badge/mesh-Tailscale%20%7C%20Headscale-6366f1)](docs/networking-tailscale-headscale.md)
[![Platforms: macOS · Windows · Linux · Mobile](https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20Mobile-111827)](#downloads--quick-start)

</div>

**SelfStream Hub** is a complete self-hosted suite of **17 free, open-source apps** (plus the **[selfsuite.diegobarreto.dev](https://selfsuite.diegobarreto.dev)** website and docs in [BarretoDiego/selfstream-portal](https://github.com/BarretoDiego/selfstream-portal)) built to run on your own computer or homelab — zero router port-forwarding, zero subscriptions, zero telemetry.

This repository (`BarretoDiego/selfstream-hub`) is the **umbrella superproject**: it houses the shared specifications, common kits (`packages/suite-kit`, `packages/kit-go`, `packages/kit-rs`, `packages/desktop-shell`), compliance scripts, and links each app as an independent **Git submodule** under `apps/<slug>`.

## How It Works

1. **Encrypted Private Mesh (no open router ports):**
   - **Easy Mode (Tailscale):** automatic HTTPS (`*.ts.net`) via `tailscale serve` and scoped friend sharing via Tailscale Grants.
   - **Full Self-Hosted Mode (Headscale + Caddy):** 100% self-hosted control plane on your own domain with Caddy Let's Encrypt TLS and HuJSON ACLs.
2. **Lobby — Central Hub & Unified Pairing:**
   - Every service exposes `GET /.well-known/suite-service.json` and `GET /healthz`.
   - **[Lobby](https://github.com/BarretoDiego/lobby)** discovers active services on your mesh automatically and pairs devices via **QR Code + 6-digit HMAC-SHA256 verification code** — no secrets in QR codes, per-device revocable tokens.
3. **Modular by Default, Connected Together:**
   - Run a single app or the entire suite. Built-in bridges link apps seamlessly (e.g. **Folio → Lume Books** EPUB export, **Dita → Nota Bene** voice capture, **Vitrola → Sarau** DJ/Studio library, **Enxame → media app inboxes**).

## Apps and Submodules

| Category | App | Submodule | GitHub Repo | Tailnet Port |
|---|---|---|---|---|
| **Hub & Infra** | **Lobby** | `apps/lobby` | [BarretoDiego/lobby](https://github.com/BarretoDiego/lobby) | `8510` |
| **Hub & Infra** | **Engine Room** | `apps/engine-room` | [BarretoDiego/engine-room](https://github.com/BarretoDiego/engine-room) | Agent |
| **Hub & Infra** | **Home Lab** | `apps/homelab-controller` | [BarretoDiego/homelab-controller](https://github.com/BarretoDiego/homelab-controller) | SSH / RDP |
| **Hub & Infra** | **Enxame** | `apps/enxame` | [BarretoDiego/enxame](https://github.com/BarretoDiego/enxame) | `8640–8649` |
| **Hub & Infra** | **Esteira** | `apps/esteira` | [BarretoDiego/esteira](https://github.com/BarretoDiego/esteira) | `8580–8582` |
| **Media & Culture** | **Revela Photos** | `apps/revela-photos` | [BarretoDiego/revela-photos](https://github.com/BarretoDiego/revela-photos) | `8480–8482` |
| **Media & Culture** | **Matinê** | `apps/matine` | [BarretoDiego/matine](https://github.com/BarretoDiego/matine) | `8490–8492` |
| **Media & Culture** | **Vitrola** | `apps/vitrola` | [BarretoDiego/vitrola](https://github.com/BarretoDiego/vitrola) | `8470–8475` |
| **Media & Culture** | **Lume Books** | `apps/lume-books` | [BarretoDiego/lume-books](https://github.com/BarretoDiego/lume-books) | `8500–8502` |
| **Media & Culture** | **Folio** | `apps/folio` | [BarretoDiego/folio](https://github.com/BarretoDiego/folio) | `8540–8542` |
| **Productivity** | **Baú Drive** | `apps/bau-drive` | [BarretoDiego/bau-drive](https://github.com/BarretoDiego/bau-drive) | `8520–8522` |
| **Productivity** | **Nota Bene** | `apps/nota-bene` | [BarretoDiego/nota-bene](https://github.com/BarretoDiego/nota-bene) | `8530–8532` |
| **Productivity** | **Almanaque** | `apps/almanaque` | [BarretoDiego/almanaque](https://github.com/BarretoDiego/almanaque) | `8550–8552` |
| **Productivity** | **Dita Keyboard** | `apps/dita` | [BarretoDiego/dita](https://github.com/BarretoDiego/dita) | `8460` |
| **Productivity** | **AltSpace** | `apps/altspace` | [BarretoDiego/altspace](https://github.com/BarretoDiego/altspace) | `8590–8592` |
| **Creative** | **Sarau** | `apps/sarau` | [BarretoDiego/sarau](https://github.com/BarretoDiego/sarau) | `8560–8562` |
| **Creative** | **Muro** | `apps/muro` | [BarretoDiego/muro](https://github.com/BarretoDiego/muro) | `8570–8572` |
| **Website & Docs** | **Portal** | `apps/portal` | [BarretoDiego/selfstream-portal](https://github.com/BarretoDiego/selfstream-portal) | Static site |

## Downloads & Quick Start

Clone the full suite with all submodules:

```bash
git clone --recurse-submodules https://github.com/BarretoDiego/selfstream-hub.git
cd selfstream-hub
```

Or clone only specific apps:

```bash
git clone https://github.com/BarretoDiego/selfstream-hub.git
cd selfstream-hub
git submodule update --init apps/lobby apps/revela-photos
```

Every app includes a `.github/workflows/release-binaries.yml` workflow producing downloadable executables for **macOS (arm64/amd64)**, **Windows (amd64)**, and **Linux (amd64/arm64)** on its GitHub Releases page, alongside Docker multi-arch images and Web PWA / mobile builds.

## License

All original code in SelfStream Hub is licensed under **GNU Affero General Public License v3.0 or later (`AGPL-3.0-or-later`)**. See [LICENSE](LICENSE) and [NOTICE](NOTICE). Created by **Diego Barreto** ([github.com/BarretoDiego](https://github.com/BarretoDiego)).
