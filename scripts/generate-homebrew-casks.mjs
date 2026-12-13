#!/usr/bin/env node
/**
 * Generates Homebrew Cask definitions for all SelfStream Hub apps
 * targeting github.com/BarretoDiego/homebrew-tap (Casks/<slug>.rb).
 *
 * Usage:
 *   node scripts/generate-homebrew-casks.mjs [output-dir]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2] || 'dist/homebrew-casks';
mkdirSync(OUT, { recursive: true });

const APPS = [
  ['lobby', 'Lobby', 'Central hub, single QR pairing (SSO) and Tailscale/Headscale discovery'],
  ['revela-photos', 'Revela Photos', 'Private self-hosted photo and video library'],
  ['matine', 'Matine', 'Curated private cinema with HLS streaming and Watch Party'],
  ['vitrola', 'Vitrola', 'Lossless personal music streaming, podcasts and radio'],
  ['lume-books', 'Lume Books', 'Personal EPUB/PDF book and audiobook catalog'],
  ['dita', 'Dita Keyboard', 'Voice dictation relay and mesh clipboard'],
  ['bau-drive', 'Bau Drive', 'Private cloud drive and document archive with OCR'],
  ['nota-bene', 'Nota Bene', 'Local-first Markdown notes, tasks and Ollama Q&A'],
  ['folio', 'Folio', 'Read-it-later, RSS/Atom feeds and offline videos'],
  ['almanaque', 'Almanaque', 'Private CalDAV/CardDAV calendar and contacts server'],
  ['engine-room', 'Engine Room', 'Mesh node telemetry, disk cleanup and Wake-on-LAN agent'],
  ['enxame', 'Enxame', 'Distributed torrent and download manager across mesh nodes'],
  ['sarau', 'Sarau', 'Rust audio engine for DJ decks, MPC pads and DAW studio'],
  ['muro', 'Muro', 'Drawing, painting and graffiti studio with .muro sync'],
  ['esteira', 'Esteira', 'Personal CI/CD over Tailscale git push HTTPS'],
];

for (const [slug, name, desc] of APPS) {
  const rb = `cask "${slug}" do
  version :latest
  sha256 :no_check

  url "https://github.com/BarretoDiego/${slug}/releases/latest/download/${slug}-macos.dmg"
  name "${name}"
  desc "${desc}"
  homepage "https://selfsuite.diegobarreto.dev/apps/${slug}"

  livecheck do
    url "https://github.com/BarretoDiego/${slug}/releases"
    strategy :github_latest
  end

  app "${name}.app"
end
`;
  writeFileSync(join(OUT, `${slug}.rb`), rb, 'utf8');
}

console.log(`Generated ${APPS.length} Homebrew casks in ${OUT}`);
