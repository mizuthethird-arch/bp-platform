# Strangler routing through the gateway

Caddy sends every `https://bp.localhost/api/v1/*` request (and the console WebSocket) to `bp-gateway`. The gateway picks the upstream from `gateway/routes.yaml`. At the start every path goes to the monolith (`legacy`); each extraction moves one prefix to its service.

## gateway/routes.yaml

```yaml
upstreams:
  legacy: { url: http://legacy:3000, prefix: /api/v1 }
  venue: { url: http://venue:3000, prefix: /v1 }
routes:
  - { prefix: /venue, upstream: legacy, auth: staff }
```

- `prefix` is the path under `/api/v1`. The longest matching prefix wins and only whole segments match (`/venue` does not match `/venues`).
- The gateway rewrites `/api/v1` to the upstream `prefix`: the monolith keeps `/api/v1`, services serve `/v1`.
- `auth` is one of:
  - `pub`: no check at the gateway (sign-in, CSRF token, password reset).
  - `staff`: the `__Host-bp_s_at` cookie must verify with audience `staff`; state-changing methods need the CSRF token.
  - `customer`: the same with the customer cookie and audience `customer`.
  - `hook`: provider webhooks; no CSRF and the raw body is kept for the signature check.
  - `sys`: internal only; the gateway answers 404 and services call each other on the compose network.
- A path in no route answers `404 not_found` from the gateway.

Every forwarded request carries `X-Request-Id` and, on `staff` and `customer` routes, `X-BP-Identity` signed with `GATEWAY_INTERNAL_KEY`. Services still verify the JWT themselves.

## Flip a path to a service

1. Add the service to `upstreams` if it is not there (`{ url: http://<name>:3000, prefix: /v1 }`).
2. Set `ROUTE_OVERRIDES` in `env/gateway.env`, for example `ROUTE_OVERRIDES=/venue=venue`. Several flips are comma separated.
3. Recreate the gateway so it reads the new value: `docker compose --profile core up -d gateway`.
4. Run `make e2e` (and the frontend platform specs).
5. Green: move the change into `gateway/routes.yaml` (`upstream: venue`), clear the override and commit.
6. Red: flip back by clearing `ROUTE_OVERRIDES` and recreating the gateway again. The monolith still serves the path until its code is deleted.

## Keys during the strangler

Until identity serves `/.well-known/jwks.json` the gateway verifies tokens with `secrets/jwt_public_keys.txt`, the public half of the monolith signing keys written by `make secrets`. Identity's extraction (T041) sets `JWKS_URL=http://identity:3000/.well-known/jwks.json` in `env/gateway.env` instead. An older `secrets/` folder without `jwt_public_keys.txt` gets it on the next `make secrets`.
