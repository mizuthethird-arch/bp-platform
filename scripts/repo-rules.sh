#!/bin/sh
# Prints the rules for every repo; with --apply it sets them on GitHub.
exec node "$(dirname "$0")/run-repo-rules.ts" "$@"
