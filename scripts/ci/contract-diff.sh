#!/bin/sh
# Compares the service contract in the @barpraza/contracts version of the base branch with the one of the head.
# Usage: contract-diff.sh <base-dir> <head-dir>. Needs the two versions in Verdaccio on 127.0.0.1:4873.
# Fails on a breaking change unless info.version has a major bump.
set -eu

base_dir="${1:?Usage: contract-diff.sh <base-dir> <head-dir>}"
head_dir="${2:?Usage: contract-diff.sh <base-dir> <head-dir>}"
registry="${REGISTRY:-http://127.0.0.1:4873}"
work="$(mktemp -d)"

if grep -q '"name": "@barpraza/service-template"' "$head_dir/package.json"; then
  echo "The template has no contract: nothing to compare."
  exit 0
fi

[ -f "$head_dir/openapi.link" ] || { echo "openapi.link is missing in $head_dir"; exit 1; }
contract="$(basename "$(cat "$head_dir/openapi.link")")"

# Prints the @barpraza/contracts version of a checkout, or nothing when it has no package.json yet (a new repo).
version_of() {
  node -e "
const { existsSync, readFileSync } = require('node:fs');
const file = require('node:path').join(process.argv[1], 'package.json');
const p = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
process.stdout.write({ ...p.dependencies, ...p.devDependencies }['@barpraza/contracts'] ?? '');
" "$1"
}

base_version="$(version_of "$base_dir")"
head_version="$(version_of "$head_dir")"
[ -n "$head_version" ] || { echo "@barpraza/contracts is not a dependency of $head_dir"; exit 1; }

if [ "$base_version" = "$head_version" ] || [ -z "$base_version" ]; then
  echo "Contracts stay at ${head_version}: nothing to compare."
  exit 0
fi

for side in base head; do
  version="$base_version"
  [ "$side" = head ] && version="$head_version"
  mkdir -p "$work/$side"
  (cd "$work/$side" && npm pack "@barpraza/contracts@$version" --registry "$registry" --silent >/dev/null && tar -xzf ./*.tgz)
done

echo "== $contract: $base_version -> $head_version"
docker run --rm -v "$work/base/package/openapi:/base:ro" -v "$work/head/package/openapi:/new:ro" \
  tufin/oasdiff@sha256:e6afae33552b0c2cbd1d00883cdbf03b8b9b05ebb4d2f8d8cb8392ddb48837d5 \
  breaking "/base/$contract" "/new/$contract" --fail-on MISSING-VERSION-BUMP
