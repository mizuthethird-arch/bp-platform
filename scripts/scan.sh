#!/usr/bin/env bash
# Audits the packages of every repo, scans every image with Trivy and writes its SBOM with Syft. Fails on a high or critical finding that has a fix, except in the outside images of security/accepted-images.txt until their review date.
set -uo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1

REPOS="${BP_REPOS_DIR:-..}"
TRIVY="aquasec/trivy:0.67.2"
SYFT="anchore/syft:v1.33.0"
SERVICES="gateway identity venue realtime catalog ordering payments reports notify customers content ops inventory fiscal growth booking staffing hardware channels intel procurement"
REPORT="e2e/artifacts/scan.md"
failed=0

mkdir -p e2e/artifacts security/sbom
printf '| What | Check | Result |\n| --- | --- | --- |\n' > "$REPORT"

record() {
  echo "| $1 | $2 | $3 |" | tee -a "$REPORT"
  [ "$3" = fail ] && failed=1
}

accepted() {
  while read -r image until _; do
    if [ "$image" = "$1" ] && [[ "$(date +%F)" < "$until" ]]; then return 0; fi
  done < security/accepted-images.txt
  return 1
}

audit() {
  if (cd "$1" && pnpm audit --audit-level high); then record "$(basename "$(cd "$1" && pwd)")" "pnpm audit" pass; else record "$(basename "$(cd "$1" && pwd)")" "pnpm audit" fail; fi
}

scan() {
  if docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v bp-trivy:/root/.cache "$TRIVY" image --quiet --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 "$2"; then record "$1" Trivy pass; elif accepted "${2%%@*}"; then record "$1" Trivy accepted; else record "$1" Trivy fail; fi
  docker run --rm -v /var/run/docker.sock:/var/run/docker.sock "$SYFT" --quiet --output spdx-json "docker:$2" > "security/sbom/$1.spdx.json" || record "$1" Syft fail
}

for repo in . mocks/payments-sim mocks/push-sink mocks/printer-sim "$REPOS"/bp-public-pwa $(for name in $SERVICES; do echo "$REPOS/bp-$name"; done); do
  audit "$repo"
done

for name in $SERVICES; do
  docker build --quiet --target runtime --network "${BUILD_NETWORK:-default}" --build-arg "NPM_REGISTRY=${NPM_REGISTRY:-http://host.docker.internal:4873}" -t "bp-scan-$name" "$REPOS/bp-$name" || record "$name" build fail
  scan "$name" "bp-scan-$name"
done

for image in $(docker compose --profile core --profile full config --images | grep -v '^bp-platform' | sort -u); do
  docker pull --quiet "$image" > /dev/null
  scan "$(echo "${image%%@*}" | tr '/:' '--')" "$image"
done

exit "$failed"
