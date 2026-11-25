#!/bin/sh
# Publishes the @barpraza packages a service pins into the empty Verdaccio of a CI job.
# Usage: seed-verdaccio.sh <service-dir>. Needs GH_TOKEN (read access to bp-shared) and Verdaccio on 127.0.0.1:4873.
set -eu

service_dir="${1:?Usage: seed-verdaccio.sh <service-dir>}"
registry="http://127.0.0.1:4873"
work="$(mktemp -d)"

token=$(curl -fsS -X PUT -H 'content-type: application/json' "$registry/-/user/org.couchdb.user:ci-$$" \
  -d '{"name":"ci-'"$$"'","password":"ci-password-not-a-secret","email":"ci@localhost"}' | node -e "process.stdout.write(JSON.parse(require('fs').readFileSync(0,'utf8')).token)")
printf '//127.0.0.1:4873/:_authToken=%s\n' "$token" > "$HOME/.npmrc"
export NPM_REGISTRY="$registry"
export NPM_REGISTRY_HOST=127.0.0.1:4873
export NPM_TOKEN="$token"

pins=$(node -e "
const p = require('$service_dir/package.json');
const all = { ...p.dependencies, ...p.devDependencies };
for (const [name, version] of Object.entries(all)) if (name.startsWith('@barpraza/')) console.log(name + '@' + version);
")

git -c http.extraheader="Authorization: Basic $(printf 'x-access-token:%s' "$GH_TOKEN" | base64 -w0)" \
  clone --quiet https://github.com/mizuthethird-arch/bp-shared.git "$work/bp-shared"
cd "$work/bp-shared"

for pin in $pins; do
  if [ -n "$(npm view "$pin" version --registry "$registry" 2>/dev/null)" ]; then
    echo "Already in Verdaccio: $pin"
    continue
  fi
  echo "Publishing $pin"
  git checkout --quiet "$pin"
  pnpm install --frozen-lockfile
  pnpm -r build
  name="${pin%@*}"
  pnpm --filter "$name" publish --no-git-checks --registry "$registry"
done
