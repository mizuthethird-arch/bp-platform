#!/bin/sh
# Runs a command with the monolith secrets from /run/secrets, because the monolith reads secrets from plain variables.
DB_PASSWORD=$(cat /run/secrets/db_password)
JWT_ACTIVE_KID=$(cat /run/secrets/jwt_active_kid)
MAGIC_LINK_CODE_PEPPER=$(cat /run/secrets/magic_link_code_pepper)
JWT_SIGNING_KEYS=$(node -e 'process.stdout.write(JSON.stringify(JSON.parse(require("fs").readFileSync("/run/secrets/jwt_signing_keys", "utf8")).keys))')
export DB_PASSWORD JWT_ACTIVE_KID MAGIC_LINK_CODE_PEPPER JWT_SIGNING_KEYS
exec "$@"
