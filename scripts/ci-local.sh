#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1

RUNNER="bp-ci-local"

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

# Docker Desktop reads D:/ paths, not the /d or /tmp paths of Git Bash.
host_path() {
  if command -v cygpath > /dev/null 2>&1; then cygpath -m "$1"; else echo "$1"; fi
}

repo="${1:-}"
[ -n "$repo" ] || fail "usage: make ci-local REPO=<path to a repo>"
[ -d "$repo/.github/workflows" ] || fail "$repo has no .github/workflows"
repo="$(cd "$repo" && pwd)"
[ -d "$repo/.git" ] || fail "$repo is not a git clone: ci-local checks a normal clone, not a worktree or a plain folder"

if [ -z "${PLATFORM_DRY_RUN:-}" ]; then
  need docker "install Docker and start it"
  docker info > /dev/null 2>&1 || fail "Docker is not running: start Docker Desktop"
  [ -z "$(docker ps -aq --filter "name=^${RUNNER}$")" ] ||
    fail "another ci-local run is active: wait for it, or remove the container $RUNNER"
fi

if [ -z "${BP_READ_TOKEN:-}" ]; then
  need gh "set BP_READ_TOKEN or install gh and sign in"
  BP_READ_TOKEN="$(gh auth token)" || fail "gh is not signed in: run gh auth login or set BP_READ_TOKEN"
fi
export BP_READ_TOKEN

[ -z "$(git -C "$(host_path "$repo")" status --porcelain)" ] ||
  echo "warning: uncommitted changes are not tested, ci-local checks the last commit, like GitHub" >&2

artifacts="$PWD/.ci-local/$(basename "$repo")"
run mkdir -p "$artifacts"
run docker build --quiet -t "$RUNNER" ci-local
run docker run --rm --init --privileged --name "$RUNNER" \
  --memory 8g --memory-swap 8g \
  -v "$(host_path "$repo"):/src/repo:ro" \
  -v "$(host_path "$PWD"):/src/bp-platform:ro" \
  -v "$(host_path "$artifacts"):/artifacts" \
  -v "$RUNNER-docker:/var/lib/docker" \
  -v "$RUNNER-cache:/root/.cache" \
  -e BP_READ_TOKEN \
  -e BP_ACT_IMAGE \
  "$RUNNER"
