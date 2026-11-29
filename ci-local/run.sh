#!/usr/bin/env bash
# Runs inside the ci-local runner: a throwaway Docker daemon that plays the part of a new GitHub runner.
set -euo pipefail

SRC="${BP_CI_SRC:-/src}"
WORK="${BP_CI_WORK:-/work}"
SOCKET="${BP_CI_SOCKET:-/var/run/docker.sock}"
DOCKER_WAIT="${BP_CI_DOCKER_WAIT:-60}"
JOB_IMAGE="bp-ci-job"
HERE="$(cd "$(dirname "$0")" && pwd)"
ON_PULL_REQUEST='^(on:[[:space:]]*(\[.*)?|[[:space:]]+(-[[:space:]]+)?)pull_request([]:,[:space:]]|$)'
daemon=""

run() {
  if [ -n "${PLATFORM_DRY_RUN:-}" ]; then echo "$*"; else "$@"; fi
}

fail() {
  echo "$1" >&2
  exit 1
}

# The cleanup below removes every container and volume, so it must never reach a daemon this script did not start.
if [ -z "${PLATFORM_DRY_RUN:-}" ]; then
  [ "${BP_CI_RUNNER:-}" = "1" ] || fail "run.sh runs only inside the ci-local runner: use make ci-local REPO=<path>"
  [ ! -e "$SOCKET" ] || fail "run.sh runs only inside the ci-local runner: $SOCKET already belongs to another Docker daemon"
fi

clone_repo() {
  origin="$(git -C "$SRC/repo" config --get remote.origin.url)" ||
    fail "the repo has no origin remote, so act cannot tell which GitHub repository it is"
  name="$(basename "$origin" .git)"
  dir="$WORK/$name"
  git clone --quiet "$SRC/repo" "$dir"
  git -C "$dir" remote set-url origin "$origin"
}

find_workflows() {
  workflows=()
  for file in "$dir"/.github/workflows/*.yml "$dir"/.github/workflows/*.yaml; do
    if [ -f "$file" ] && grep -qE "$ON_PULL_REQUEST" "$file"; then workflows+=("$(basename "$file")"); fi
  done
  [ "${#workflows[@]}" -gt 0 ] || fail "no workflow starts on a pull request in $name/.github/workflows"
}

start_daemon() {
  if [ -n "${PLATFORM_DRY_RUN:-}" ]; then
    echo "dind dockerd --host=unix://$SOCKET"
    return
  fi
  dind dockerd --host="unix://$SOCKET" > /tmp/bp-ci-dockerd.log 2>&1 &
  daemon=$!
  for _ in $(seq 1 "$DOCKER_WAIT"); do
    if docker info > /dev/null 2>&1; then return; fi
    sleep 1
  done
  cat /tmp/bp-ci-dockerd.log >&2
  fail "the Docker daemon of the runner did not start"
}

stop_daemon() {
  [ -n "$daemon" ] || return 0
  docker ps -q | xargs -r docker stop > /dev/null 2>&1 || true
  kill "$daemon" 2> /dev/null || true
  wait "$daemon" 2> /dev/null || true
}

# A GitHub runner starts empty, so only the pulled images stay from the last run.
clean_daemon() {
  run bash -c 'docker ps -aq | xargs -r docker rm -f -v > /dev/null'
  run docker volume prune --all --force
  run docker network prune --force
  run docker builder prune --all --force
  run bash -c 'docker image ls -q --filter label=com.docker.compose.project | xargs -r docker rmi -f > /dev/null'
}

run_workflow() {
  local log
  log="$(mktemp)"
  (
    cd "$dir"
    run act pull_request \
      -W ".github/workflows/$1" \
      -e "$WORK/event.json" \
      -P "ubuntu-latest=$JOB_IMAGE" \
      -P "ubuntu-24.04=$JOB_IMAGE" \
      --pull=false \
      --local-repository "mizuthethird-arch/bp-platform@dev=$SRC/bp-platform" \
      --secret BP_READ_TOKEN \
      --secret GITHUB_TOKEN \
      --artifact-server-path /artifacts \
      --rm --bind --network host --concurrent-jobs 1 \
      --container-options "-v $WORK:$WORK -v /tmp:/tmp"
  ) 2>&1 | tee "$log" || return 1
  if grep -q 'Skipping unsupported platform' "$log"; then
    echo "$1: a job did not run, because ci-local/run.sh has no image for its runs-on" >&2
    return 1
  fi
}

export GITHUB_TOKEN="${BP_READ_TOKEN:?BP_READ_TOKEN is not set}"
clone_repo
find_workflows
start_daemon
trap stop_daemon EXIT
clean_daemon
run docker build --quiet -t "$JOB_IMAGE" --build-arg "BASE=${BP_ACT_IMAGE:-catthehacker/ubuntu:act-24.04}" \
  -f "$HERE/job.Dockerfile" "$HERE"
echo '{"pull_request":{"base":{"ref":"dev"},"labels":[{"name":"e2e"}]}}' > "$WORK/event.json"

passed=""
failed=""
for workflow in "${workflows[@]}"; do
  echo "== $workflow"
  if run_workflow "$workflow"; then passed="$passed $workflow"; else failed="$failed $workflow"; fi
done

echo "== ci-local $name"
echo "passed:${passed:- none}"
echo "failed:${failed:- none}"
if [ -r /sys/fs/cgroup/memory.peak ]; then
  echo "peak memory of the run: $(($(cat /sys/fs/cgroup/memory.peak) / 1048576)) MiB of 8192 MiB, file cache included"
fi
[ -z "$failed" ]
