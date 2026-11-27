#!/usr/bin/env bash
# Gera os ícones de cada app da Suite a partir das artes canônicas em
# packages/suite-kit/brand/icons/<slug>.png (1024 px, sangria total).
#
#   scripts/suite-icons.sh web     <slug> <dir>        # PWA: apple-touch-icon, 192, 512, maskable
#   scripts/suite-icons.sh icns    <slug> <saida.icns> # macOS (gabarito 824 px com cantos arredondados)
#   scripts/suite-icons.sh rounded <slug> <saida.png> [tamanho]  # launcher de desktop (Linux)
#   scripts/suite-icons.sh appicon <slug> <dir>        # macOS 26+: Assets.car + AppIcon.icns (Icon Composer)
#   scripts/suite-icons.sh desktop <slug> <dir>        # conjunto do shell desktop (Tauri): appicon + PNG + .ico
#
# `appicon` é o formato que o macOS 26+ mostra sem a moldura de ícone legado. Copie os dois
# arquivos para Contents/Resources e defina CFBundleIconName=AppIcon e CFBundleIconFile=AppIcon.
#
# Requer ImageMagick 7 (`magick`) e, para `icns`/`appicon`, as ferramentas do Xcode.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
masters="$root/packages/suite-kit/brand/icons"

master() {
  local file="$masters/$1.png"
  [[ -f "$file" ]] || { echo "arte canônica ausente: $file" >&2; exit 1; }
  printf '%s\n' "$file"
}

# Gabarito de ícone do macOS: corpo de 824 px centrado em 1024, raio 185, sombra leve.
rounded_1024() {
  local src="$1" out="$2"
  magick \( "$src" -resize 824x824 \) \
    \( -size 824x824 xc:none -fill white -draw "roundrectangle 0,0 823,823 185,185" \) \
    -compose DstIn -composite \
    \( +clone -background black -shadow 30x10+0+10 \) +swap \
    -background none -compose Over -layers merge +repage \
    -gravity center -extent 1024x1024 "$out"
}

cmd="${1:-}"; slug="${2:-}"; out="${3:-}"
[[ -n "$cmd" && -n "$slug" && -n "$out" ]] || { sed -n '2,10p' "$0" >&2; exit 2; }
src="$(master "$slug")"

case "$cmd" in
  web)
    mkdir -p "$out"
    magick "$src" -resize 180x180 -strip "$out/apple-touch-icon.png"
    magick "$src" -resize 192x192 -strip "$out/icon-192.png"
    magick "$src" -resize 512x512 -strip "$out/icon-512.png"
    # A arte já deixa o símbolo dentro da zona segura (80 %); o fundo sangra até a borda.
    magick "$src" -resize 512x512 -strip "$out/icon-maskable-512.png"
    ;;
  icns)
    tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
    rounded_1024 "$src" "$tmp/base.png"
    set="$tmp/icon.iconset"; mkdir -p "$set"
    for size in 16 32 128 256 512; do
      magick "$tmp/base.png" -resize "${size}x${size}" "$set/icon_${size}x${size}.png"
      magick "$tmp/base.png" -resize "$((size * 2))x$((size * 2))" "$set/icon_${size}x${size}@2x.png"
    done
    iconutil -c icns "$set" -o "$out"
    ;;
  appicon)
    tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
    mkdir -p "$tmp/AppIcon.icon/Assets" "$out"
    out="$(cd "$out" && pwd)"  # o actool não resolve caminhos relativos ao diretório atual
    cp "$src" "$tmp/AppIcon.icon/Assets/art.png"
    cat > "$tmp/AppIcon.icon/icon.json" <<'JSON'
{
  "groups" : [
    {
      "layers" : [ { "image-name" : "art.png", "name" : "art" } ],
      "shadow" : { "kind" : "neutral", "opacity" : 0.5 },
      "translucency" : { "enabled" : false, "value" : 0.5 }
    }
  ],
  "supported-platforms" : { "squares" : "shared" }
}
JSON
    xcrun actool "$tmp/AppIcon.icon" --compile "$out" --platform macosx \
      --minimum-deployment-target 11.0 --app-icon AppIcon \
      --output-partial-info-plist "$tmp/partial.plist" >/dev/null
    ;;
  rounded)
    size="${4:-512}"
    tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
    rounded_1024 "$src" "$tmp/base.png"
    magick "$tmp/base.png" -resize "${size}x${size}" "$out"
    ;;
  desktop)
    # Linux/Windows usam o gabarito arredondado; o macOS usa o Assets.car do Icon Composer
    # (gerado só no Mac, por isso os arquivos ficam versionados no repositório do app).
    mkdir -p "$out"
    "$0" appicon "$slug" "$out"
    tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
    rounded_1024 "$src" "$tmp/base.png"
    magick "$tmp/base.png" -resize 32x32 "$out/32x32.png"
    magick "$tmp/base.png" -resize 128x128 "$out/128x128.png"
    magick "$tmp/base.png" -resize 256x256 "$out/128x128@2x.png"
    magick "$tmp/base.png" -resize 512x512 "$out/icon.png"
    magick "$tmp/base.png" -define icon:auto-resize=256,128,64,48,32,16 "$out/icon.ico"
    ;;
  *) echo "comando desconhecido: $cmd" >&2; exit 2 ;;
esac
