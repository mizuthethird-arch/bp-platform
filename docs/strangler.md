# Routing through the gateway

Caddy sends every `https://bp.localhost/api/v1/*` request (and the console WebSocket) to `bp-gateway`. The gateway picks the upstream from `gateway/routes.yaml`. Every path goes to one of the 21 services.

## gateway/routes.yaml

```yaml
upstreams:
  venue: { url: http://venue:3000, prefix: /api/v1 }
routes:
  - { prefix: /venue, upstream: venue, auth: staff }
```

- `prefix` is the path under `/api/v1`. The longest matching prefix wins and only whole segments match (`/venue` does not match `/venues`).
- A `*` segment matches any one segment: `/orders/*/payments` sends `/orders/{id}/payments` to payments while the rest of `/orders` stays on ordering. The same goes for `/orders/*/bill`, `/orders/*/split`, `/orders/*/comps` and `/payments/*/refunds`. All of `/shifts` goes to payments.
- The gateway rewrites `/api/v1` to the upstream `prefix`. Every service serves `/api/v1`.
- `auth` is one of:
  - `pub`: no check at the gateway (sign-in, CSRF token, password reset).
  - `staff`: the `__Host-bp_s_at` cookie must verify with audience `staff`; state-changing methods need the CSRF token.
  - `customer`: the same with the customer cookie and audience `customer`.
  - `hook`: provider webhooks; no CSRF and the raw body is kept for the signature check.
  - `sys`: internal only; the gateway answers 404 and services call each other on the compose network.
- A path in no route answers `404 not_found` from the gateway.

Every forwarded request carries `X-Request-Id` and, on `staff` and `customer` routes, `X-BP-Identity` signed with `GATEWAY_INTERNAL_KEY`. Services still verify the JWT themselves.

## Move a path to another service

1. Add the service to `upstreams` if it is not there.
2. Set `ROUTE_OVERRIDES` in `env/gateway.env`, for example `ROUTE_OVERRIDES=/venue=catalog`. Several are comma separated.
3. Recreate the gateway so it reads the new value: `docker compose --profile core up -d gateway`.
4. Run `make e2e`.
5. Green: move the change into `gateway/routes.yaml`, clear the override and commit. Red: clear the override and recreate the gateway to flip back.

## Keys and issuer

Identity signs every access and service token with issuer `https://identity.barpraza.test` and publishes its public keys at `/.well-known/jwks.json`. The gateway reads them through `JWKS_URL`. `secrets/jwt_public_keys.txt` stays as a fallback: clear `JWKS_URL` and set `JWT_PUBLIC_KEYS_FILE=/run/secrets/jwt_public_keys` to verify without identity.

## Identity paths

`/staff/auth`, `/staff/me`, `/staff`, `/roles` and `/devices` go to bp-identity (`/devices/pair` and `/devices/heartbeat` are `pub`: a tablet has no staff cookie there). Identity keeps the `/api/v1` prefix, because its cookie paths are browser paths.

Sessions live in identity. When one ends, identity writes its id to Valkey (`revoked:sid:<id>`, ADR-006), and the gateway and the services refuse its tokens at once with 401 `session_expired`. If Valkey cannot be read the request fails instead of passing.

## The monolith is gone (T291)

The system started as one app, and each extraction moved one prefix from it to a service. No path goes to it any more: it is not in `compose.yaml`, and a test fails when a route or an upstream is not one of the 21 services. Its repo, `dasboard-backend-bar-praza-project`, is only history. An older MySQL volume keeps the `legacy` database, which nothing reads; `make reset` removes it with all the other data.
