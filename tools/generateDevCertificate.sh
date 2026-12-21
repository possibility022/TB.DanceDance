#!/usr/bin/env bash
# Linux/macOS counterpart of the `dotnet dev-certs https -ep ...` step (see README).
# Creates the TLS certificate the api and authserver containers mount, for localhost and
# host.docker.internal, as ~/.aspnet/https/aspnetapp.pfx with the password the compose
# file expects.
#
#   tools/generateDevCertificate.sh            # create (refuses to overwrite)
#   tools/generateDevCertificate.sh --force    # overwrite an existing certificate
set -euo pipefail

PASSWORD='2918379123298173918273861'   # ASPNETCORE_Kestrel__Certificates__Default__Password in the compose file
OUT_DIR="${HOME}/.aspnet/https"
OUT_FILE="${OUT_DIR}/aspnetapp.pfx"
FORCE=false
[[ "${1:-}" == "--force" ]] && FORCE=true

command -v openssl >/dev/null || { echo "openssl is required" >&2; exit 1; }

if [[ -e "$OUT_FILE" && "$FORCE" != true ]]; then
  echo "File already exists: $OUT_FILE. Rerun with --force to overwrite." >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
  -keyout "$WORK/tls.key" -out "$WORK/tls.crt" -subj "/CN=localhost" \
  -addext "subjectAltName=DNS:localhost,DNS:host.docker.internal" \
  -addext "extendedKeyUsage=serverAuth" 2>/dev/null
# AES/SHA-256 so .NET (and OpenSSL 3) read it without the legacy provider.
openssl pkcs12 -export -out "$OUT_FILE" -inkey "$WORK/tls.key" -in "$WORK/tls.crt" \
  -passout "pass:${PASSWORD}" -certpbe AES-256-CBC -keypbe AES-256-CBC -macalg SHA256

# The containers run as a different user ('app'): the bind-mounted file must be readable.
chmod 644 "$OUT_FILE"

echo "Wrote $OUT_FILE"
echo "Browsers don't trust it: accept the warning once for https://localhost:7259 and https://localhost:7068,"
echo "or trust tls.crt in your system/browser store if you need to."
