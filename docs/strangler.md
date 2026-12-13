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
- A `*` segment matches any one segment: `/orders/*/payments` sends `/orders/{id}/payments` to payments while the rest of `/orders` stays on ordering. The same goes for `/orders/*/bill`, `/orders/*/split`, `/orders/*/comps` and `/payments/*/refunds`. All of `/shifts` goes to payments.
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

## Keys and issuer

Identity signs every access and service token with issuer `https://identity.barpraza.test` and publishes its public keys at `/.well-known/jwks.json`. The gateway reads them through `JWKS_URL`; the monolith still verifies the same keys locally with the same issuer. `secrets/jwt_public_keys.txt` stays as a fallback: clear `JWKS_URL` and set `JWT_PUBLIC_KEYS_FILE=/run/secrets/jwt_public_keys` to verify without identity.

## Identity paths (T041)

`/staff/auth`, `/staff/me`, `/staff`, `/roles` and `/devices` go to bp-identity (`/devices/pair` and `/devices/heartbeat` are `pub`: a tablet has no staff cookie there). Identity keeps the `/api/v1` prefix, because its cookie paths are browser paths. To flip back, set `ROUTE_OVERRIDES=/staff/auth=legacy,/staff/auth/me=legacy,/staff/me=legacy` and recreate the gateway; sessions made by identity are not in the monolith database, so people sign in again.

Sessions live in identity. When one ends, identity writes its id to Valkey (`revoked:sid:<id>`, ADR-006), and the gateway, the services and the monolith refuse its tokens at once with 401 `session_expired`. If Valkey cannot be read the request fails instead of passing.

To copy the monolith's staff, sessions and devices into identity instead of using the seeded accounts, run `bash scripts/copy-identity-from-legacy.sh` on an empty identity database (before `make seed`).

## Venue paths (T050)

`/venue` goes to bp-venue, which keeps the `/api/v1` prefix. The monolith no longer has these routes, so this path cannot be flipped back.

## Console stream (T055)

`/console/stream` goes to bp-realtime. The monolith no longer serves it.

## Orders

`/orders` goes to bp-ordering. To copy the monolith orders once, run `bash scripts/copy-orders-from-legacy.sh` after the ordering migrations. To flip back, set `ROUTE_OVERRIDES=/orders=legacy` and recreate the gateway.
