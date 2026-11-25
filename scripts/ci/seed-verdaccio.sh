#!/bin/sh
# Publishes every @barpraza package version in a service's lockfile into the empty Verdaccio of a CI job.
# The tarballs come unchanged from the bp-shared release of each tag, so their integrity matches the lockfile.
# Usage: seed-verdaccio.sh <service-dir>. Needs GH_TOKEN (read access to bp-shared) and Verdaccio on 127.0.0.1:4873.
# NPM_TOKEN, when set, is the publish token of an existing user instead of a new one.
set -eu

service_dir="${1:?Usage: seed-verdaccio.sh <service-dir>}"
registry="http://127.0.0.1:4873"
work="$(mktemp -d)"

token="${NPM_TOKEN:-}"
if [ -z "$token" ]; then
  token=$(curl -fsS -X PUT -H 'content-type: application/json' "$registry/-/user/org.couchdb.user:ci-$$" \
    -d '{"name":"ci-'"$$"'","password":"ci-password-not-a-secret","email":"ci@localhost"}' | node -e "process.stdout.write(JSON.parse(require('fs').readFileSync(0,'utf8')).token)")
fi
printf '//127.0.0.1:4873/:_authToken=%s\n' "$token" > "$HOME/.npmrc"

pins=$(sed -n "s/^  '\(@barpraza\/[a-z-]*@[0-9.]*\)':.*/\1/p" "$service_dir/pnpm-lock.yaml" | sort -u)

for pin in $pins; do
  if [ -n "$(npm view "$pin" version --prefer-online --registry "$registry" 2>/dev/null)" ]; then
    echo "Already in Verdaccio: $pin"
    continue
  fi
  echo "Publishing $pin"
  rm -f "$work"/*.tgz
  gh release download "$pin" -R mizuthethird-arch/bp-shared -p '*.tgz' -D "$work"
  tarball="$(ls "$work"/*.tgz)"
  npm publish "$tarball" --registry "$registry" --@barpraza:registry="$registry"
done
