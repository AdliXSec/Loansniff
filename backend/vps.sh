#!/usr/bin/env bash
# Installs or updates the API of LoanSniff on a server that already runs PromptWall, and shares its Caddy (ports 80 and 443).
#   bash ~/loansniff/backend/vps.sh https://loansniff.vercel.app    the address of the page that may use the API
#   bash ~/loansniff/backend/vps.sh                                 the next times: the address was saved in .env
# The API gets the address loansniff.<address of the PromptWall backend>. To use another one that already points to
# this server, put API_DOMAIN=api.example.com before the command.
# Safe to run again. Run it again after PromptWall was updated: that puts its Caddyfile back without LoanSniff.
set -euo pipefail

HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
PROMPTWALL="${PROMPTWALL:-$HOME/promptwall}"
CADDY="${CADDY:-promptwall-backend-caddy-1}"
FOLDER="$PROMPTWALL/backend/deploy"
NEEDED=1100  # MB of free memory for the model, with some room to spare

step() { printf '\n==> %s\n' "$1"; }
stop() { printf '\nSTOP: %s\n' "$1" >&2; exit 1; }
running() { [ "$(docker inspect --format '{{.State.Running}}' "$1" 2>/dev/null)" = true ]; }

cd "$HERE"
if [ ! -f model/model.onnx ] && [ -f ../model/model.onnx ]; then mv ../model model; fi  # its place before the page moved to Vercel
[ -f model/model.onnx ] || stop "$HERE/model/model.onnx is missing. Copy the folder model to $HERE first."
docker info >/dev/null 2>&1 || stop "Docker cannot be used. Log out and in again, or check that it runs."
running "$CADDY" || stop "PromptWall's Caddy ($CADDY) is not running. Check it with: docker ps"
[ -f "$FOLDER/Caddyfile" ] || stop "No Caddyfile in $FOLDER. Give the folder: PROMPTWALL=/path/to/promptwall bash vps.sh"

if [ -n "${1:-}" ]; then
  PAGE="${1%/}"
  [[ "$PAGE" =~ ^https://[A-Za-z0-9.-]+$ ]] || stop "The page needs an address such as https://loansniff.vercel.app, not: $1"
  printf 'ALLOWED_ORIGINS=%s\n' "$PAGE" > .env
fi
PAGE="$(sed -n 's/^ALLOWED_ORIGINS=//p' .env 2>/dev/null | tail -n 1)" || true
[ -n "$PAGE" ] || stop "Which page may use the API? bash vps.sh https://loansniff.vercel.app"

DOMAIN="${API_DOMAIN:-}"
if [ -z "$DOMAIN" ]; then
  API="$(sed -n 's/^API_DOMAIN=//p' "$PROMPTWALL/backend/.env" | tail -n 1 | tr -d "\"' \r")"
  [ -n "$API" ] || stop "API_DOMAIN was not found. Give it yourself: API_DOMAIN=api.example.com bash vps.sh"
  DOMAIN="loansniff.$API"
fi
[[ "$DOMAIN" =~ ^[A-Za-z0-9.-]+$ ]] || stop "This is not a valid address: $DOMAIN"

step "Building (the first time takes a few minutes)"
docker compose build

# The first version had another name. Its parts would keep the memory and the port.
if [ -n "$(docker ps --all --quiet --filter label=com.docker.compose.project=bongkar)" ]; then
  step "Removing the version with the old name"
  docker network disconnect bongkar_outside "$CADDY" 2>/dev/null || true
  docker compose --project-name bongkar down --remove-orphans
fi
rm -f "$FOLDER/sites/bongkar.caddy"

step "Memory"
docker compose stop model >/dev/null 2>&1 || true  # an update must not hold two models at once; the page goes on with its fixed patterns
free -m
FREE="$(free -m | awk '/^Mem:/ {print $7}')"
[ "$FREE" -ge "$NEEDED" ] || stop "Only $FREE MB of memory is free and the model needs $NEEDED MB. Nothing of PromptWall was changed."

step "Comparing the model with the training"
docker compose run --rm --no-deps model python /app/serve.py --check /model/model-samples.json ||
  echo "WARNING: the answers differ more than expected. Please look at the line above."

step "Starting"
docker compose up --detach --wait --wait-timeout 240 web model

step "Address https://$DOMAIN"
docker network inspect loansniff_outside --format '{{range .Containers}}{{.Name}} {{end}}' | grep -qw -- "$CADDY" ||
  docker network connect loansniff_outside "$CADDY"
mkdir -p "$FOLDER/sites"
cat > "$FOLDER/sites/loansniff.caddy" <<SITE
$DOMAIN {
	request_body {
		max_size 100KB
	}
	header {
		-Server
	}
	reverse_proxy loansniff-web-1:8080
}
SITE
BEFORE="$(mktemp)"
cp "$FOLDER/Caddyfile" "$BEFORE"
grep -qxF 'import sites/*.caddy' "$FOLDER/Caddyfile" || printf '\nimport sites/*.caddy\n' >> "$FOLDER/Caddyfile"
if ! docker exec "$CADDY" caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1 ||
   ! docker exec "$CADDY" caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1; then
  cat "$BEFORE" > "$FOLDER/Caddyfile"
  rm -f "$FOLDER/sites/loansniff.caddy" "$BEFORE"
  stop "Caddy refused the new address. Its settings were put back, so PromptWall is unchanged."
fi
rm -f "$BEFORE"

step "Checking"
OK=
for _ in $(seq 24); do  # the certificate is requested at the first visit
  if curl --fail --silent --max-time 10 "https://$DOMAIN/health" >/dev/null; then OK=1; break; fi
  sleep 5
done
ANSWER="$(curl --silent --max-time 60 -H "Origin: ${PAGE%%,*}" -H 'Content-Type: application/json' --data '{"parts":["Transfer the $50 fee first, then your loan is paid out."]}' "https://$DOMAIN/api/check" || true)"
echo "Model:      ${ANSWER:-no answer}"
curl --fail --silent --max-time 10 http://127.0.0.1:8000/health >/dev/null && echo "PromptWall: ok" || echo "PromptWall: NOT OK, look at: docker ps"
docker stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}'
[ -n "$OK" ] || stop "https://$DOMAIN does not answer yet. Look at: docker logs --tail 40 $CADDY"
printf '\n==> The API is online. Only %s may use it.\n    In Vercel: VITE_API_URL=https://%s\n' "$PAGE" "$DOMAIN"
