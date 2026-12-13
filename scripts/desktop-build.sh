#!/usr/bin/env bash
# Build (e opcionalmente instala/publica) o app desktop de um app da Suite, a partir do
# workspace suite/ (o shell compartilhado vive em packages/desktop-shell).
#
#   scripts/desktop-build.sh <pasta> [--bundles a,b] [--install] [--publish <destino>]
#
#   <pasta>      pasta em apps/ (caderno, fototeca, …) com desktop/src-tauri
#   --bundles    padrão: app,dmg no macOS; appimage,deb no Linux
#   --install    macOS: /Applications/SelfStream Hub/<App>.app
#                Linux: ~/Applications/SelfStream Hub/<App>.AppImage + .desktop na pasta GNOME "SelfStream Hub"
#   --replace    com --install: move para o Lixo um app de mesmo nome que não seja deste build
#   --publish    copia artefatos assinados + latest.json para <destino>/<slug>/stable/
#                (ex.: homelab:/srv/suite-data/lobby/desktop-updates); servido pelo Lobby
#
# Variáveis: APPLE_SIGNING_IDENTITY (padrão: "SelfStream Local Signing" se existir, senão ad hoc "-"),
#            SELFSTREAM_UPDATER_KEY (padrão ~/.config/selfstream/desktop/updater.key).
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
folder="${1:-}"; shift || true
[[ -n "$folder" && -d "$root/apps/$folder/desktop/src-tauri" ]] || { sed -n '2,16p' "$0" >&2; exit 2; }

bundles=""; install=0; replace=0; publish=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --bundles) bundles="$2"; shift 2 ;;
    --install) install=1; shift ;;
    --replace) replace=1; shift ;;
    --publish) publish="$2"; shift 2 ;;
    *) echo "opção desconhecida: $1" >&2; exit 2 ;;
  esac
done

app_root="$root/apps/$folder"
tauri_dir="$app_root/desktop/src-tauri"
conf="$tauri_dir/tauri.conf.json"
json() { python3 -c "import json,sys; print(json.load(open(sys.argv[1]))$1)" "$conf"; }
product="$(json "['productName']")"
version="$(json "['version']")"
identifier="$(json "['identifier']")"
slug="${identifier#org.selfstream.}"

os="$(uname -s)"
case "$os" in
  Darwin) bundles="${bundles:-app,dmg}" ;;
  Linux) bundles="${bundles:-appimage,deb}" ;;
  *) echo "sistema não suportado: $os" >&2; exit 2 ;;
esac

# Dependências da UI (npm workspaces na raiz do app).
if [[ -f "$app_root/package.json" && ! -d "$app_root/node_modules" ]]; then (cd "$app_root" && npm ci --no-audit --no-fund); fi

# Chave do updater: única da Suite, fora do repositório.
key_file="${SELFSTREAM_UPDATER_KEY:-$HOME/.config/selfstream/desktop/updater.key}"
pubkey="$(cat "$root/packages/desktop-shell/updater.key.pub")"
updater_artifacts=false
if [[ -f "$key_file" ]]; then
  export TAURI_SIGNING_PRIVATE_KEY="$(cat "$key_file")"
  # Senha em arquivo 0600 ao lado da chave (o bundler não aceita chave sem senha).
  [[ -f "$key_file.password" ]] && export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$(cat "$key_file.password")"
  updater_artifacts=true
else
  echo "aviso: sem $key_file; gerando sem artefatos de atualização" >&2
fi
overlay="{\"bundle\":{\"createUpdaterArtifacts\":$updater_artifacts},\"plugins\":{\"updater\":{\"pubkey\":\"$pubkey\",\"endpoints\":[]}}}"

if [[ "$os" == Darwin && -z "${APPLE_SIGNING_IDENTITY:-}" ]]; then
  # Identidade local estável (scripts/macos-local-signing.sh) quando existir; senão ad hoc.
  if security find-identity -v -p codesigning | grep -q '"SelfStream Local Signing"'; then
    export APPLE_SIGNING_IDENTITY="SelfStream Local Signing"
  else
    export APPLE_SIGNING_IDENTITY="-"
    echo "aviso: assinatura ad hoc; o Keychain vai pedir a senha a cada versão (rode scripts/macos-local-signing.sh)" >&2
  fi
fi

if cargo tauri --version >/dev/null 2>&1; then tauri=(cargo tauri); else tauri=(npx --yes @tauri-apps/cli@2); fi
(cd "$tauri_dir" && "${tauri[@]}" build --bundles "$bundles" --config "$overlay")

bundle_dir="$tauri_dir/target/release/bundle"
echo "artefatos em $bundle_dir"

if [[ "$install" == 1 ]]; then
  if [[ "$os" == Darwin ]]; then
    dest="/Applications/SelfStream Hub"
    mkdir -p "$dest"
    if [[ -d "$dest/$product.app" ]]; then
      existing="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$dest/$product.app/Contents/Info.plist" 2>/dev/null || true)"
      if [[ "$existing" != "$identifier" ]]; then
        # Outro app com o mesmo nome (ex.: web app do Safari): nunca substituir sem pedido explícito.
        if [[ "$replace" != 1 ]]; then
          echo "erro: $dest/$product.app é outro app ($existing); use --replace para movê-lo para o Lixo" >&2
          exit 1
        fi
        mv "$dest/$product.app" "$HOME/.Trash/$product ($existing).app"
        echo "app anterior movido para o Lixo: $product ($existing).app"
      else
        rm -rf "$dest/$product.app"
      fi
    fi
    ditto "$bundle_dir/macos/$product.app" "$dest/$product.app"
    echo "instalado em $dest/$product.app"
  else
    dest="$HOME/Applications/SelfStream Hub"
    mkdir -p "$dest" "$HOME/.local/share/applications" "$HOME/.local/share/icons/hicolor/512x512/apps"
    appimage="$(ls -t "$bundle_dir"/appimage/*.AppImage | head -1)"
    install -m 0755 "$appimage" "$dest/$product.AppImage"
    install -m 0644 "$tauri_dir/icons/icon.png" "$HOME/.local/share/icons/hicolor/512x512/apps/selfstream-$slug.png"
    schemes="$(python3 -c "import json,sys; print(';'.join('x-scheme-handler/'+s for s in json.load(open(sys.argv[1]))['plugins']['deep-link']['desktop']['schemes']))" "$conf")"
    desktop_file="$HOME/.local/share/applications/selfstream-$slug.desktop"
    cat > "$desktop_file" <<EOF
[Desktop Entry]
Type=Application
Name=$product
Comment=$(json ".get('bundle',{}).get('shortDescription','')")
Exec="$dest/$product.AppImage" %u
Icon=selfstream-$slug
Terminal=false
Categories=Office;
MimeType=$schemes;
StartupWMClass=$identifier
EOF
    update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
    # Pasta "SelfStream Hub" do GNOME (id SelfStream): acrescenta sem duplicar.
    folder_path="org.gnome.desktop.app-folders.folder:/org/gnome/desktop/app-folders/folders/SelfStream/"
    if gsettings get "$folder_path" apps >/dev/null 2>&1; then
      python3 - "$folder_path" "selfstream-$slug.desktop" <<'PY'
import ast, subprocess, sys
path, entry = sys.argv[1], sys.argv[2]
apps = ast.literal_eval(subprocess.check_output(["gsettings", "get", path, "apps"], text=True).replace("@as ", ""))
if entry not in apps:
    apps.append(entry)
    subprocess.check_call(["gsettings", "set", path, "apps", str(apps)])
PY
    fi
    echo "instalado em $dest/$product.AppImage"
  fi
fi

if [[ -n "$publish" ]]; then
  [[ "$updater_artifacts" == true ]] || { echo "publicar exige a chave do updater" >&2; exit 1; }
  stage="$(mktemp -d)"; trap 'rm -rf "$stage"' EXIT
  arch="$(uname -m)"; [[ "$arch" == arm64 ]] && arch=aarch64
  if [[ "$os" == Darwin ]]; then
    platform_keys="darwin-$arch"
    artifact="$(ls "$bundle_dir"/macos/*.app.tar.gz | head -1)"
  else
    platform_keys="linux-$arch"
    artifact="$(ls -t "$bundle_dir"/appimage/*.AppImage | head -1)"
  fi
  name="$(basename "$artifact")"
  cp "$artifact" "$artifact.sig" "$stage/"
  # Um latest-<os>.json por sistema; o Lobby funde os arquivos ao responder.
  python3 - "$stage/latest-$(uname -s | tr A-Z a-z).json" "$version" "$name" "$artifact.sig" $platform_keys <<'PY'
import datetime, json, sys
out, version, name, sig_file, *keys = sys.argv[1:]
sig = open(sig_file).read().strip()
data = {
    "version": version,
    "pub_date": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "platforms": {k: {"signature": sig, "url": name} for k in keys},
}
json.dump(data, open(out, "w"), indent=2)
PY
  target="$publish/$slug/stable"
  case "$target" in
    *:*) ssh "${target%%:*}" "mkdir -p '${target#*:}'" ;;
    *) mkdir -p "$target" ;;
  esac
  rsync -a "$stage/" "$target/"
  echo "publicado $version em $target"
fi
