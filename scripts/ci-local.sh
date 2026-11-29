#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1

IMAGE="${BP_ACT_IMAGE:-catthehacker/ubuntu:act-24.04}"
PLATFORM_DIR="$PWD"

run() {
  if [ -n "${PLATFORM_DRY_RUN:-}" ]; then echo "$*"; else "$@"; fi
}

fail() {
  echo "$1" >&2
  exit 1
}

need() {
  command -v "$1" > /dev/null 2>&1 || fail "$1 is not installed: $2"
}

repo="${1:-}"
[ -n "$repo" ] || fail "usage: make ci-local REPO=<path to a repo>"
[ -d "$repo/.github/workflows" ] || fail "$repo has no .github/workflows"
repo="$(cd "$repo" && pwd)"

if [ -z "${PLATFORM_DRY_RUN:-}" ]; then
  need docker "install Docker and start it"
  need act "install it from https://nektosact.com/installation (winget install nektos.act)"
  if [ -z "${BP_READ_TOKEN:-}" ]; then
    need gh "set BP_READ_TOKEN or install gh and sign in"
    BP_READ_TOKEN="$(gh auth token)"
  fi
  export BP_READ_TOKEN
fi

event="$(mktemp -d)/event.json"
echo '{"pull_request":{"base":{"ref":"dev"},"labels":[{"name":"e2e"}]}}' > "$event"

found=""
for file in "$repo"/.github/workflows/*.yml; do
  grep -qE '^  pull_request:' "$file" || continue
  found=1
  echo "== $(basename "$file")"
  (
    cd "$repo"
    run act pull_request \
      -W ".github/workflows/$(basename "$file")" \
      -e "$event" \
      -P "ubuntu-latest=$IMAGE" \
      --local-repository "mizuthethird-arch/bp-platform@dev=$PLATFORM_DIR" \
      --secret BP_READ_TOKEN \
      --bind \
      --network host \
      --concurrent-jobs 1 \
      --container-options --memory=8g
  )
done

[ -n "$found" ] || fail "no workflow starts on a pull request in $repo/.github/workflows"
