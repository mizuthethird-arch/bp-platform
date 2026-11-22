# ADR-003: Edge, sessions and defense in depth

Status: approved on 2026-11-22 by Eliuth Bompart (engineer).
Task: T004.03

## Context

Three surfaces (public PWA, staff console, owner panel) call one API. Sessions are cookies, so the browser must be protected against cross-site requests, and a mistake in one layer must not open the system.

## Decision

Request path: browser → Caddy → `bp-gateway` → service.

Caddy:

- Terminates TLS. In development it uses its internal CA so the site works on `https://bp.localhost` and `__Host-` cookies are accepted (they require HTTPS, `Path=/` and no `Domain`).
- Routes `/api/v1/*` to the gateway and serves the frontends.

Gateway:

- Verifies the access token in the cookie. The token is a JWT signed with ES256. The gateway gets the public keys from identity's JWKS endpoint and caches them.
- Checks CSRF with double submit: the `bp_csrf` cookie value must equal the `X-CSRF-Token` header on every request that changes state (POST, PUT, PATCH, DELETE).
- Applies rate limits stored in Valkey, adds a request id, and routes by a per-path table (a path can point to a service or to the old monolith).
- Forwards the verified identity to the service in a signed internal header (HMAC with a key from the environment). It strips any identity header sent by the client.

Services:

- Verify the access JWT again with `@barpraza/service-kit` (JWKS, audience, expiry) and check the permission key of the route. They do not trust the gateway header alone.
- Every staff route names its permission key and appears in the permission-matrix test.

Staff and customer sessions use different cookies and token audiences so one cannot be used as the other. Refresh tokens rotate on every use. Tokens are never put in localStorage or in URLs.

## Consequences

- If the gateway has a bug, services still reject bad tokens. If a service forgets a check, the gateway still blocks unauthenticated calls.
- Each request is verified twice. The cost is small because keys are cached.
- Local development needs Caddy's root certificate trusted once, documented in the platform README.
- A stolen signed header is useless outside the internal network because services also check the JWT.

## Trigger to revisit

- Verification latency shows up in traces as a measurable share of request time: consider trusting the signed header between the gateway and services in the same network.
- A native mobile client or a third-party API consumer appears: add bearer-token auth beside cookies.
