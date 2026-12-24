#!/usr/bin/env bash
# Lighthouse against the public site inside the compose network: SEO 90+, mobile performance 90+, accessibility 95+. Each page counts with the median of 3 runs.
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
mkdir -p e2e/artifacts/lighthouse
docker run --rm --memory 2g --network bp-platform_default -v "$(pwd)/scripts:/scripts:ro" -v "$(pwd)/e2e/artifacts/lighthouse:/out" \
  node:22-bookworm-slim@sha256:4b150b48b4116e2a22f2c39cc27025fbf4f153e2078fd3b14d159fdb5c7279da sh -c '
    apt-get update -qq && apt-get install -y -qq --no-install-recommends chromium >/dev/null
    npm install --global lighthouse@12.8.2 >/dev/null 2>&1
    for page in "" carta hoy visitanos agenda historia gl/ gl/carta gl/agenda gl/historia; do
      name="$(echo "${page:-inicio}" | tr "/" "-")"
      for run in 1 2 3; do
        lighthouse "http://public-site/$page" --chrome-flags="--headless --no-sandbox" --only-categories=performance,seo,accessibility,best-practices --output=json --output-path="/out/$name.$run.json" --quiet
      done
    done
    node /scripts/lighthouse-check.mjs /out
  '
