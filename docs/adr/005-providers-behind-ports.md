# ADR-005: Providers behind ports, mocks in Part 1

Status: approved on 2026-11-22 by Eliuth Bompart (engineer).
Task: T004.05

## Context

Services need mail, file storage, Google sign-in, payments, push, printers, messaging and more. In Part 1 everything must run on one laptop with `make up` and no external account, and no agent may create an account or hold a real key.

## Decision

- Each external account sits behind a port: a small interface in the service (`src/domain` defines it, `src/adapters/providers` implements it). The domain never imports a provider SDK.
- Each port has a mock adapter and a real adapter. The environment variable `PROVIDER_<X>=mock|real` chooses one, for example `PROVIDER_MAIL=mock`. Part 1 always uses `mock`. The default in every `.env` is `mock`.
- Real adapters are written and switched on in Part 2, one provider per task.
- No real keys, tokens or accounts appear in code, compose files, CI or docs.

Mocks used in Part 1 (all run in Docker from `bp-platform`):

| Need | Mock |
| --- | --- |
| Email | Mailpit |
| File storage (S3 API) | SeaweedFS |
| Google sign-in | mock-oauth2-server |
| Online payments | payments-sim (and stripe-mock for the Stripe API) |
| Other HTTP providers (AEAT, messaging, aggregators, weather, AI, OCR) | WireMock, one mappings folder per provider |
| Web Push | push-sink (real protocol, local VAPID keys) |
| Receipt printers | printer-sim (TCP 9100) |
| npm registry for `@barpraza/*` | Verdaccio |

Not used: LocalStack and MinIO. SeaweedFS is the S3 mock, so no tool with a restrictive licence or a cloud account sits in the dev stack.

## Consequences

- Tests and demos are repeatable and offline.
- Each port must have a contract test that both the mock and the real adapter pass, so switching to `real` in Part 2 does not change behaviour.
- A mock can hide a real-provider detail (limits, delays, errors). Part 2 tasks must test each real provider before the switch.
- Adding a provider means adding its port, its mock in `bp-platform` and a row in the provider table (task T005).

## Trigger to revisit

- A mock is missing a behaviour that causes a bug in Part 2: improve the mock and its contract test.
- SeaweedFS or another mock changes licence or stops being maintained: replace it behind the same port.
