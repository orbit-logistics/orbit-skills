#!/usr/bin/env bash
#
# render_and_download.sh — render an Orbit document template to a PDF and get a download URL.
#
# It makes exactly two documented Orbit v5 API calls and nothing else:
#   1) POST {base}/documenttemplates/{templateId}/render   → document metadata (incl. key)
#   2) POST {base}/storage/download                        → 15-minute presigned URL
#
# Credentials and environment come from environment variables — never from arguments, never
# hard-coded, and the key is never printed:
#   ORBIT_API_KEY   the tenant/environment API key (required)
#   ORBIT_BASE_URL  e.g. https://api.staging.orbit.do/v5  or  https://api.orbit.do/v5 (required)
#
# Requires: curl, jq.
#
# Usage:
#   export ORBIT_API_KEY="…"
#   export ORBIT_BASE_URL="https://api.staging.orbit.do/v5"
#   scripts/render_and_download.sh --template <templateId> \
#       --data '{"tour":"<tourId>","order":"<orderId>"}' \
#       [--language de] \
#       [--links '[{"targetEntityType":"tour","targetEntityId":"<id>","documentType":"delivery-note"}]'] \
#       [--upsert] \
#       [--out delivery-note.pdf]
#
# Prints the presigned download URL on stdout. With --out, also downloads the PDF to that path.

set -euo pipefail

die() { printf 'error: %s\n' "$1" >&2; exit 1; }

command -v curl >/dev/null 2>&1 || die "curl is required"
command -v jq   >/dev/null 2>&1 || die "jq is required"

[ -n "${ORBIT_API_KEY:-}" ]  || die "ORBIT_API_KEY is not set"
[ -n "${ORBIT_BASE_URL:-}" ] || die "ORBIT_BASE_URL is not set (staging or production v5 base URL)"

TEMPLATE=""
DATA=""
LANGUAGE="de"
LINKS=""
UPSERT="false"
OUT=""

while [ $# -gt 0 ]; do
  case "$1" in
    --template) TEMPLATE="${2:-}"; shift 2 ;;
    --data)     DATA="${2:-}";     shift 2 ;;
    --language) LANGUAGE="${2:-}"; shift 2 ;;
    --links)    LINKS="${2:-}";    shift 2 ;;
    --upsert)   UPSERT="true";     shift 1 ;;
    --out)      OUT="${2:-}";      shift 2 ;;
    *) die "unknown argument: $1" ;;
  esac
done

[ -n "$TEMPLATE" ] || die "--template <templateId> is required"
[ -n "$DATA" ]     || die "--data '<dataObjectIds JSON>' is required, e.g. '{\"tour\":\"<id>\"}'"
echo "$DATA" | jq empty 2>/dev/null || die "--data is not valid JSON"

# Build the render body with jq so quoting is safe.
BODY=$(jq -n \
  --argjson dataObjectIds "$DATA" \
  --arg language "$LANGUAGE" \
  --argjson upsert "$UPSERT" \
  --argjson links "${LINKS:-null}" \
  '{dataObjectIds:$dataObjectIds, language:$language}
   + (if $upsert then {upsert:true} else {} end)
   + (if $links != null then {documentLinks:$links} else {} end)')

# 1) render
RENDER=$(curl -sS -X POST "$ORBIT_BASE_URL/documenttemplates/$TEMPLATE/render" \
  -H "X-API-KEY: $ORBIT_API_KEY" \
  -H "Content-Type: application/json" \
  -d "$BODY")

KEY=$(printf '%s' "$RENDER" | jq -r '.document.key // empty')
if [ -z "$KEY" ]; then
  printf 'render failed or returned no document.key. Response:\n%s\n' "$RENDER" >&2
  exit 1
fi
printf 'rendered document: %s\n' "$(printf '%s' "$RENDER" | jq -r '.document.name // "?"')" >&2

# 2) download (pass document.key exactly as returned — the endpoint adds its own prefix)
DL=$(curl -sS -X POST "$ORBIT_BASE_URL/storage/download" \
  -H "X-API-KEY: $ORBIT_API_KEY" \
  -H "Content-Type: application/json" \
  -d "$(jq -n --arg key "$KEY" '{key:$key}')")

URL=$(printf '%s' "$DL" | jq -r '.url // empty')
[ -n "$URL" ] || { printf 'download failed. Response:\n%s\n' "$DL" >&2; exit 1; }

printf '%s\n' "$URL"

if [ -n "$OUT" ]; then
  curl -sS -o "$OUT" "$URL"
  printf 'saved: %s\n' "$OUT" >&2
fi
