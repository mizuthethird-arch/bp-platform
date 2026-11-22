# Secrets in dev

Part 1 never holds a real key. Every dev secret is generated on your machine, ends up in git-ignored files and is read by the services through Docker secrets. See [credentials.md](credentials.md) for the rule.

## Run it

```bash
bash scripts/secrets.sh
```

`make secrets` runs the same script (make is not installed on every machine). It needs only Docker: the generator runs inside `node:22`.

The script does two things:

1. Runs `scripts/gen-secrets.ts`, which writes `secrets/*.txt` and `env/<service>.env`.
2. Creates the Verdaccio `publisher` user and saves `NPM_TOKEN` in `.env` (T013).

Running it again keeps every existing value. To rotate one secret, delete its file in `secrets/` and run the script again. To start from zero, delete `secrets/` and `env/*.env`.

## What it writes

| File | Content | Used by |
| --- | --- | --- |
| `secrets/db_password_<service>.txt` | One random DB password per service that has a database (19, not gateway or realtime) | that service and the MySQL init |
| `secrets/jwt_signing_keys.txt` | JWK set with one EC P-256 (ES256) key | identity |
| `secrets/jwt_active_kid.txt` | `kid` of the key used to sign | identity |
| `secrets/magic_link_code_pepper.txt` | 32 random bytes, base64url | identity |
| `secrets/gateway_internal_key.txt` | 32 random bytes, base64url, the HMAC key of the signed identity header | gateway and every service |
| `secrets/vapid_public_key.txt`, `secrets/vapid_private_key.txt` | Web Push VAPID pair (P-256) | notify, push-sink |
| `env/<service>.env` | Copy of `env/<service>.env.example` | that service |

`secrets/`, `env/*.env`, `.env` and `*.pem` are in `.gitignore` in every Bar Praza repo, and gitleaks scans every pull request (`.github/workflows/gitleaks.yml`). To run it by hand:

```bash
docker run --rm -v "$PWD:/repo" zricethezav/gitleaks:v8.30.1 git /repo --config /repo/.gitleaks.toml --redact --no-banner
```

## How a service reads them

The `.env` files hold no secret value. They hold the path of the secret file in a `<VAR>_FILE` variable, and `loadConfig()` from `@barpraza/service-kit` (0.3.0 and later) reads the file:

```env
DB_PASSWORD_FILE=/run/secrets/db_password
```

`compose.yaml` declares every secret file at top level. A service maps its own secret to the short name when T020 adds it:

```yaml
services:
  ordering:
    env_file: env/ordering.env
    secrets:
      - source: db_password_ordering
        target: db_password
      - source: gateway_internal_key
```

Setting `DB_PASSWORD` and `DB_PASSWORD_FILE` together is an error, and an error never shows a value or a path.

Every `env/<service>.env.example` lists all of its variables with a comment above each and `PROVIDER_<X>=mock` for each port (see [providers.md](providers.md)). `SECRETS_SOURCE=file` is the dev value.

## Part 2: AWS Secrets Manager (P20, T344)

`SECRETS_SOURCE=file|aws` switches where secrets come from. Part 1 supports only `file`. In T344 the `aws` value is added and the secrets are created in AWS Secrets Manager in an EU region:

- One secret per name in the table above, with the same name as the file without `.txt`, under a prefix per environment (for example `bp/prod/db_password_ordering`).
- Values are generated in AWS, never copied from a dev machine. The dev files are never reused in production.
- Each service role may read only its own secrets (its DB password, plus the shared gateway key). Only identity may read the signing keys and only notify the VAPID private key.
- Rotation: DB passwords and the gateway key rotate on a schedule. Signing keys rotate by adding a new key to the JWK set and moving `JWT_ACTIVE_KID`, so old tokens stay valid until they expire.

The exact secret names and the IAM policies are decided in T344; this page is the starting point.
