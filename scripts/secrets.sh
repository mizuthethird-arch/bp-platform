#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
REGISTRY="http://127.0.0.1:4873"
USER_NAME="publisher"

docker run --rm -e CI=true -v "$PWD:/app" -w /app node:22 sh -c "corepack enable && pnpm install --frozen-lockfile --silent && pnpm gen-secrets"

if [ -f .env ] && grep -q '^NPM_TOKEN=' .env; then
  echo ".env already has NPM_TOKEN, nothing to do"
  exit 0
fi

PASSWORD="$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9')"

touch verdaccio/htpasswd
docker run --rm httpd:2.4-alpine htpasswd -nbB "$USER_NAME" "$PASSWORD" | tr -d '\r' > verdaccio/htpasswd
docker compose up -d --force-recreate verdaccio

for _ in $(seq 1 30); do
  curl -fs "$REGISTRY/-/ping" >/dev/null && break
  sleep 1
done

TOKEN="$(curl -fs -X PUT "$REGISTRY/-/user/org.couchdb.user:$USER_NAME" \
  -u "$USER_NAME:$PASSWORD" -H 'Content-Type: application/json' \
  -d "{\"name\":\"$USER_NAME\",\"password\":\"$PASSWORD\"}" \
  | sed -n 's/.*"token": *"\([^"]*\)".*/\1/p')"

[ -n "$TOKEN" ] || { echo "Could not get a token from Verdaccio"; exit 1; }

printf 'NPM_TOKEN=%s\n' "$TOKEN" >> .env
echo "Publish user created, token saved in .env"
