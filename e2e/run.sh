#!/bin/sh
# Trusts the local CA of Caddy in Chromium, installs the dependencies and runs the suite headless.
set -e
mkdir -p "$HOME/.pki/nssdb" e2e/artifacts
certutil -d "sql:$HOME/.pki/nssdb" -N --empty-password
certutil -d "sql:$HOME/.pki/nssdb" -A -t "C,," -n bp-caddy -i /caddy-data/caddy/pki/authorities/local/root.crt
pnpm install --frozen-lockfile
exec pnpm exec playwright test -c e2e/playwright.config.ts "$@"
