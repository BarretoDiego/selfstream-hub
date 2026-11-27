#!/usr/bin/env bash
# Cria a identidade de assinatura de código local "SelfStream Local Signing" no Keychain de login.
#
# Com ela, os apps desktop da Suite têm um requisito designado estável (`certificate leaf = H"…"`),
# então o Keychain deixa de pedir a senha a cada atualização (docs/desktop-shell.md §5).
# Não substitui o Developer ID: apps assinados assim só são confiáveis nas máquinas do dono.
#
# Rode você mesmo: o último passo (confiar no certificado para assinatura de código) abre o
# diálogo do macOS pedindo a sua senha.
set -euo pipefail

name="SelfStream Local Signing"
keychain="$HOME/Library/Keychains/login.keychain-db"

if security find-identity -v -p codesigning | grep -q "\"$name\""; then
  echo "identidade \"$name\" já existe e é válida"
  exit 0
fi

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/req.cnf" <<EOF
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = $name
O = SelfStream Hub (local)
[ext]
basicConstraints = critical, CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
subjectKeyIdentifier = hash
EOF

# /usr/bin/openssl (LibreSSL) gera PKCS#12 que o `security import` lê sem ajustes.
/usr/bin/openssl req -x509 -newkey rsa:3072 -nodes -days 3650 -sha256 \
  -config "$tmp/req.cnf" -keyout "$tmp/key.pem" -out "$tmp/cert.pem" 2>/dev/null
pass="$(/usr/bin/openssl rand -hex 16)"
/usr/bin/openssl pkcs12 -export -inkey "$tmp/key.pem" -in "$tmp/cert.pem" \
  -name "$name" -out "$tmp/id.p12" -passout "pass:$pass"

# -T: o codesign usa a chave sem pedir permissão a cada build.
security import "$tmp/id.p12" -k "$keychain" -P "$pass" -T /usr/bin/codesign
# Confiança só para assinatura de código (pede a senha do macOS).
security add-trusted-cert -r trustRoot -p codeSign -k "$keychain" "$tmp/cert.pem"

security find-identity -v -p codesigning | grep "\"$name\"" \
  && echo "pronto: os próximos builds de scripts/desktop-build.sh usam \"$name\""
