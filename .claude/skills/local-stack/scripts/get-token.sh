#!/usr/bin/env bash
# Bash counterpart of get-token.ps1: fetch an access token from the local auth server (dev only).
# Token metadata goes to stderr and the raw JWT to stdout, so `t=$(./get-token.sh)` captures it.
#
#   ./get-token.sh                 # user 1 (testemail@email.com), read scope
#   ./get-token.sh --user 2        # second seeded user (testemail2@email.com)
#   ./get-token.sh --convert       # converter daemon token (client_credentials)
#   ./get-token.sh --scope "openid tbdancedanceapi.read" --auth-url https://localhost:7259
set -euo pipefail

USER_NO=1
SCOPE=""
AUTH_URL="https://localhost:7259"
CONVERT=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --user) USER_NO="$2"; shift 2 ;;
    --scope) SCOPE="$2"; shift 2 ;;
    --auth-url) AUTH_URL="$2"; shift 2 ;;
    --convert) CONVERT=true; shift ;;
    -h|--help) sed -n '2,9p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

command -v curl >/dev/null || { echo "curl is required" >&2; exit 1; }
command -v jq >/dev/null || { echo "jq is required" >&2; exit 1; }

if [[ "$CONVERT" == true ]]; then
  SCOPE="${SCOPE:-tbdancedanceapi.convert}"
  WHO="tbdancedanceconverter (client_credentials)"
  ARGS=(--data-urlencode grant_type=client_credentials --data-urlencode client_id=tbdancedanceconverter
        --data-urlencode client_secret=Other)
else
  case "$USER_NO" in
    1) USERNAME="testemail@email.com" ;;
    2) USERNAME="testemail2@email.com" ;;
    *) echo "--user must be 1 or 2" >&2; exit 1 ;;
  esac
  SCOPE="${SCOPE:-openid profile tbdancedanceapi.read}"
  WHO="$USERNAME"
  ARGS=(--data-urlencode grant_type=password --data-urlencode client_id=tbdancedancehttpclient
        --data-urlencode "username=$USERNAME" --data-urlencode password=1234)
fi

RESPONSE="$(curl -s -k -X POST "$AUTH_URL/connect/token" -H 'Accept: application/json' \
  "${ARGS[@]}" --data-urlencode "scope=$SCOPE")" || true

if [[ -z "$RESPONSE" ]]; then
  echo "No response from $AUTH_URL/connect/token. Is the auth server (tbauthserver) running?" >&2
  exit 1
fi
TOKEN="$(jq -r '.access_token // empty' <<<"$RESPONSE" 2>/dev/null)" || {
  echo "Unexpected (non-JSON) response: $RESPONSE" >&2; exit 1; }
if [[ -z "$TOKEN" ]]; then
  echo "Token request failed: $RESPONSE" >&2
  exit 1
fi

{
  echo "User:       $WHO"
  echo "Scope:      $SCOPE"
  echo "Expires in: $(jq -r '.expires_in' <<<"$RESPONSE")s"
  echo
} >&2
echo "$TOKEN"
