#!/usr/bin/env bash
# Linux/macOS counterpart of tools/generateAuthSigningCert.ps1.
# Generates the four auth server certificates (server/client signing and encryption) as
# PFX files, writes their base64 and password to .env.authserver-certs (read by Docker
# Compose) and, if src/authserver/appsettings.Local.json exists, updates it too.
#
#   tools/generateAuthSigningCert.sh [--password <pw>] [--output-dir <dir>] [--force] [--skip-appsettings]
#
# Without --password you are asked for one.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUTPUT_DIR="${HOME}/.aspnet/https"
ENV_FILE="${REPO_ROOT}/.env.authserver-certs"
APPSETTINGS="${REPO_ROOT}/src/authserver/appsettings.Local.json"
PASSWORD=""
FORCE=false
SKIP_APPSETTINGS=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --password) PASSWORD="$2"; shift 2 ;;
    --output-dir) OUTPUT_DIR="$2"; shift 2 ;;
    --force) FORCE=true; shift ;;
    --skip-appsettings) SKIP_APPSETTINGS=true; shift ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

command -v openssl >/dev/null || { echo "openssl is required" >&2; exit 1; }

if [[ -z "$PASSWORD" ]]; then
  read -r -s -p "Password for all generated AuthServer certificates (written to $ENV_FILE): " PASSWORD
  echo
fi
[[ -n "$PASSWORD" ]] || { echo "The password must not be empty." >&2; exit 1; }

mkdir -p "$OUTPUT_DIR"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# name|subject|keyUsage|env prefix (same set as the PowerShell script)
CERTS=(
  "authserver-server-signing|/CN=TB DanceDance Auth Server Signing|digitalSignature|ServerSigning"
  "authserver-server-encryption|/CN=TB DanceDance Auth Server Encryption|keyEncipherment,dataEncipherment|ServerEncryption"
  "authserver-client-signing|/CN=TB DanceDance Auth Client Signing|digitalSignature|ClientSigning"
  "authserver-client-encryption|/CN=TB DanceDance Auth Client Encryption|keyEncipherment,dataEncipherment|ClientEncryption"
)

for entry in "${CERTS[@]}"; do
  IFS='|' read -r name _ _ _ <<<"$entry"
  if [[ -e "$OUTPUT_DIR/$name.pfx" && "$FORCE" != true ]]; then
    echo "File already exists: $OUTPUT_DIR/$name.pfx. Rerun with --force to overwrite." >&2
    exit 1
  fi
done

: > "$WORK/env"
declare -A BASE64
for entry in "${CERTS[@]}"; do
  IFS='|' read -r name subject usage key <<<"$entry"
  openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
    -keyout "$WORK/$name.key" -out "$WORK/$name.crt" -subj "$subject" \
    -addext "keyUsage=critical,$usage" 2>/dev/null
  openssl pkcs12 -export -out "$OUTPUT_DIR/$name.pfx" -inkey "$WORK/$name.key" -in "$WORK/$name.crt" \
    -passout "pass:${PASSWORD}" -certpbe AES-256-CBC -keypbe AES-256-CBC -macalg SHA256
  BASE64[$key]="$(base64 -w0 "$OUTPUT_DIR/$name.pfx" 2>/dev/null || base64 "$OUTPUT_DIR/$name.pfx" | tr -d '\n')"
  printf 'AuthServer__%sCertificateBase64=%s\nAuthServer__%sCertificatePassword=%s\n' \
    "$key" "${BASE64[$key]}" "$key" "$PASSWORD" >> "$WORK/env"
  echo "- $OUTPUT_DIR/$name.pfx"
done

cp "$WORK/env" "$ENV_FILE"
echo "Wrote Docker env vars to: $ENV_FILE"

if [[ "$SKIP_APPSETTINGS" == true ]]; then
  exit 0
fi
if [[ ! -f "$APPSETTINGS" ]]; then
  echo "No $APPSETTINGS: skipped (Docker Compose only needs $ENV_FILE)."
  exit 0
fi
if ! command -v jq >/dev/null; then
  echo "jq is not installed: $APPSETTINGS was not updated." >&2
  exit 0
fi

jq --arg pw "$PASSWORD" \
   --arg ss "${BASE64[ServerSigning]}" --arg se "${BASE64[ServerEncryption]}" \
   --arg cs "${BASE64[ClientSigning]}" --arg ce "${BASE64[ClientEncryption]}" \
   '.AuthServer = ((.AuthServer // {}) + {
      ServerSigningCertificateBase64: $ss, ServerSigningCertificatePassword: $pw,
      ServerEncryptionCertificateBase64: $se, ServerEncryptionCertificatePassword: $pw,
      ClientSigningCertificateBase64: $cs, ClientSigningCertificatePassword: $pw,
      ClientEncryptionCertificateBase64: $ce, ClientEncryptionCertificatePassword: $pw })' \
   "$APPSETTINGS" > "$WORK/appsettings.json"
cp "$WORK/appsettings.json" "$APPSETTINGS"
echo "Updated appsettings: $APPSETTINGS"
