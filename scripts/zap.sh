#!/usr/bin/env bash
# Runs the ZAP baseline against the panel, the public site and the API through Caddy. Fails on any finding that security/zap.conf does not explain.
set -uo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1

ZAP="ghcr.io/zaproxy/zaproxy:2.17.0"
caddy="$(docker compose exec -T caddy hostname -i | tr -d '\r')"
failed=0

mkdir -p e2e/artifacts
chmod 777 e2e/artifacts
cp security/zap.conf e2e/artifacts/zap.conf

for target in https://bp.localhost/ https://public.bp.localhost/ https://bp.localhost/api/v1/menu; do
  name="zap-$(echo "$target" | tr -cs 'a-z0-9\n' '-' | sed 's/^https-//; s/-$//')"
  docker run --rm --network bp-platform_default --add-host "bp.localhost:$caddy" --add-host "public.bp.localhost:$caddy" -v "$PWD/e2e/artifacts:/zap/wrk" "$ZAP" \
    zap-baseline.py -t "$target" -c zap.conf -w "$name.md" || failed=1
done

exit "$failed"
