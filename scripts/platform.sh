#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
export COMPOSE_PARALLEL_LIMIT="${COMPOSE_PARALLEL_LIMIT:-2}"

REPOS="${BP_REPOS_DIR:-..}"
REAL_MENU="${REAL_MENU:-seed/real-menu/menu.csv}"
INFRA="caddy mysql rabbitmq valkey clickhouse seaweedfs mailpit oauth wiremock payments-sim push-sink printer-sim lgtm verdaccio legacy-migrate legacy panel"
FULL_EXTRA="stripe-mock print-bridge"
CORE="gateway identity venue realtime catalog ordering payments reports notify customers content ops inventory"
FULL="fiscal growth booking staffing hardware channels intel procurement"
WITH_DB="identity venue catalog ordering reports payments inventory customers content notify ops fiscal growth booking staffing hardware channels intel procurement"
SEED_ORDER="identity venue catalog ordering reports payments inventory customers content notify ops fiscal growth booking staffing hardware channels intel procurement"
ALL_PROFILES="--profile core --profile full"

run() {
  if [ -n "${PLATFORM_DRY_RUN:-}" ]; then echo "$*"; else "$@"; fi
}

fail() {
  echo "$1" >&2
  exit 1
}

is_in() {
  case " $2 " in *" $1 "*) return 0 ;; *) return 1 ;; esac
}

existing() {
  for name in "$@"; do
    if [ -d "$REPOS/bp-$name" ]; then echo "$name"; else echo "skipping $name: $REPOS/bp-$name does not exist yet" >&2; fi
  done
}

save_logs() {
  mkdir -p e2e/artifacts
  # shellcheck disable=SC2086
  docker compose $ALL_PROFILES logs --no-color --tail 500 > e2e/artifacts/service-logs.log || true
}

up() {
  run bash scripts/secrets.sh
  # shellcheck disable=SC2086
  run docker compose $1 up -d --build --wait $INFRA $(existing $2) ${3:-} || { save_logs; fail "A container did not start. Its log is in e2e/artifacts/service-logs.log"; }
  # shellcheck disable=SC2086
  run docker compose $1 up seaweedfs-init
  run docker compose exec -T mysql sh < scripts/outbox-view.sh
}

# specs "<profiles>" <arguments of Playwright>
specs() {
  profiles="$1"
  shift
  run mkdir -p e2e/artifacts
  # shellcheck disable=SC2086
  if ! run docker compose $profiles --profile e2e run --rm --build e2e sh e2e/run.sh "$@"; then
    save_logs
    exit 1
  fi
}

# menu <real|demo|sheet>
menu() {
  run docker compose --profile core --profile e2e run --rm --no-deps -e STAFF_EMAIL -e STAFF_PASSWORD e2e sh -c "pnpm install --frozen-lockfile --silent && node scripts/run-menu.ts $1"
}

trust_ca() {
  run docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt caddy/root.crt
  case "$(uname -s)" in
    MINGW* | MSYS* | CYGWIN*) run certutil -user -addstore Root "$(cygpath -w caddy/root.crt 2>/dev/null || echo caddy/root.crt)" ;;
    Darwin) run security add-trusted-cert -d -r trustRoot -k "$HOME/Library/Keychains/login.keychain-db" caddy/root.crt ;;
    *)
      run sudo cp caddy/root.crt /usr/local/share/ca-certificates/bp-caddy-root.crt
      run sudo update-ca-certificates
      ;;
  esac
  echo "Restart the browser. Firefox keeps its own store: import caddy/root.crt in Settings > Certificates."
}

export_ca() {
  run docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt caddy/bp-bar-root.crt
  echo "Tablet certificate: caddy/bp-bar-root.crt (public root only, safe to copy). Steps: docs/runbooks/console-tablet.md"
}

target="${1:-}"
service="${2:-}"

case "$target" in
  up) up "--profile core" "$CORE" ;;
  up-full) up "$ALL_PROFILES" "$CORE $FULL" "$FULL_EXTRA" ;;
  down) run docker compose $ALL_PROFILES down ;;
  reset) run docker compose $ALL_PROFILES down -v --remove-orphans ;;
  ps) run docker compose $ALL_PROFILES ps ;;
  logs)
    [ -n "$service" ] || fail "usage: make logs s=<service>"
    is_in "$service" "$INFRA seaweedfs-init $FULL_EXTRA $CORE $FULL" || fail "unknown service: $service"
    run docker compose $ALL_PROFILES logs -f --tail 100 "$service"
    ;;
  migrate)
    [ -n "$service" ] || fail "usage: make migrate s=<service>"
    is_in "$service" "$WITH_DB" || fail "$service has no database to migrate"
    run docker compose $ALL_PROFILES run --rm -e "DB_USER=${service}_migrator" -e DB_PASSWORD_FILE=/run/secrets/db_migrator_password "$service" pnpm migrate up
    ;;
  reports-rebuild)
    run docker compose $ALL_PROFILES run --rm reports pnpm rebuild:dev
    ;;
  hook)
    [ -n "$service" ] && [ -n "${3:-}" ] || fail "usage: make hook p=<provider> e=<event> (set HOOK_URL to the receiver)"
    run node scripts/run-hook.ts "$service" "$3"
    ;;
  simulate-aggregator)
    [ -n "$service" ] || fail "usage: make simulate-aggregator p=<glovo|uber_eats|just_eat> [s=<store id>] [k=<key typed in Canales>]"
    run docker compose --profile core --profile e2e run --rm --no-deps e2e node scripts/run-simulate.ts "$service" "${3:-praza-1}" "${4:-dev-integration-key}"
    ;;
  trust-ca) trust_ca ;;
  export-ca) export_ca ;;
  public-build) run docker compose --profile core up -d --force-recreate --wait public-site ;;
  secrets) run bash scripts/secrets.sh ;;
  test-platform)
    run env CI=true pnpm install --frozen-lockfile
    run pnpm test-platform
    ;;
  backup) run bash scripts/backup.sh ;;
  restore) run bash scripts/restore.sh ${service:+"$service"} ;;
  seed)
    run docker compose exec -T legacy sh /opt/with-secrets.sh pnpm exec tsx scripts/seed-reference.ts
    for name in $(existing $SEED_ORDER); do
      run docker compose $ALL_PROFILES run --rm --build "$name" pnpm seed
    done
    if [ -f "$REAL_MENU" ]; then menu real; fi
    ;;
  seed-demo)
    menu demo
    run docker compose $ALL_PROFILES run --rm reports pnpm rebuild:dev
    ;;
  allergen-sheet) menu sheet ;;
  e2e)
    specs "--profile core" --project=core
    ;;
  e2e-full)
    specs "$ALL_PROFILES" --repeat-each="${service:-1}"
    [ -n "${PLATFORM_DRY_RUN:-}" ] || docker compose $ALL_PROFILES logs --no-color --no-log-prefix gateway > e2e/artifacts/gateway.log
    run docker compose $ALL_PROFILES --profile e2e run --rm --no-deps e2e node scripts/run-route-coverage.ts
    ;;
  smoke)
    specs "$ALL_PROFILES" smoke/
    ;;
  scan) run bash scripts/scan.sh ;;
  zap) run bash scripts/zap.sh ;;
  memory) run node scripts/run-memory.ts ;;
  contracts) run node scripts/run-contract-suites.ts ;;
  handover) run node scripts/run-handover.ts ;;
  load) run env "LOAD=${service:-1}" docker compose --profile load run --rm k6 ;;
  *) fail "usage: platform.sh up | up-full | down | reset | ps | logs <svc> | migrate <svc> | trust-ca | export-ca | secrets | hook <provider> <event> | simulate-aggregator <platform> [store id] [key] | test-platform | public-build | seed | seed-demo | allergen-sheet | e2e | e2e-full [times] | smoke | load [times] | memory | contracts | handover | scan | zap | backup | restore [folder]" ;;
esac
