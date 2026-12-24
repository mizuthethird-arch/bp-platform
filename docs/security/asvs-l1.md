# Security check against OWASP ASVS level 1 (T274)

Checked on `dev` on 2026-12-24, and the outside images again on 2026-12-25. No high finding is open in our own code or images. The points that stay open are in the last table.

## What runs by itself

| Check | Command | What it fails on |
| --- | --- | --- |
| Packages of every repo | `make scan` (`pnpm audit`) | A high or critical finding |
| Every image, ours and from outside | `make scan` (Trivy) | A high or critical finding that has a fix. An outside image may wait in `security/accepted-images.txt` until its review date |
| List of parts of every image (SBOM) | `make scan` (Syft) | It can not be written. The lists go to `security/sbom/` and to the `scan-report` artifact of the run. They are not in git, because they change with every build |
| Panel, public site and API from outside | `make zap` (ZAP baseline) | Any finding that `security/zap.conf` does not explain |

All of them run in `.github/workflows/system.yml`.

## The chapters

| Chapter | Result | Proof |
| --- | --- | --- |
| V2 Sign-in | argon2 for passwords and PINs, limits per account and address, the same answer for known and unknown emails | [identity-review.md](identity-review.md) |
| V3 Sessions | `__Host-` cookies, HttpOnly and SameSite, 15 minutes, a refresh token used once, sign-out ends the session | [identity-review.md](identity-review.md), [../legal/cookies.md](../legal/cookies.md) |
| V4 Access | Every guarded route answers 401 without a session, 403 without the permission and 403 without the CSRF token | `e2e/security-matrix.spec.ts` |
| V5 Input | zod on every body, SQL only with parameters, text shown by React without raw HTML, body limit of 100 KB | The unit tests of each service, [p15-review.md](p15-review.md) |
| V6 Stored secrets | Docker secrets in files, tokens stored as a hash, no secret in git (gitleaks on every pull request) | `docs/secrets.md` |
| V7 Errors and logs | One error format without internals, cookies, tokens and addresses redacted from the log | bp-shared `redact.ts` and its tests |
| V8 Personal data | Export and erasure over every service, searched in every table | `docs/privacy.md` |
| V9 Transport | HTTPS on every host, one HSTS header, HTTP redirects | `make zap` |
| V10 Outside code | No script of another company on any page, packages wait before they are used | `e2e/panel-headers.spec.ts` |
| V12 Files | Type and size checked, private buckets, no list from outside | `docs/providers.md` |
| V13 API | Service calls need a token with a scope, `/internal` is not reachable from outside, webhooks are signed | [p15-review.md](p15-review.md), [identity-review.md](identity-review.md) |
| V14 Configuration | Services run as `node`, not as root, ports only on 127.0.0.1, strict CSP | `compose.yaml`, `Dockerfile` of each service |

## Service tokens, internal headers and database users

- Each service has its own client and only the scopes of `SERVICE_CLIENT_SCOPES`. Tokens last 5 minutes.
- The gateway deletes any identity header that comes from outside and signs its own.
- Each service has its own database user that sees only its own database. It could also change tables; now it can only read, write and delete rows, and lock tables. The migrations use another user. Fiscal can not change or delete an invoice. **A database that already exists keeps the old grants until `make reset`.**

## Fixed by this check

| Finding | Severity | Fix |
| --- | --- | --- |
| mysql2 3.24.6 (CVE-2026-139877) in the gateway and the mocks | High | 3.25.0 |
| Old outside images with critical findings | High | Newest versions |
| ClickHouse 25.8, without updates since August | High | 26.8, which has no high finding and keeps the data of 25.8 |
| Service database users could change and drop tables | Medium | Rows only |
| The Google sign-in did not send the page to come back to, so Google would refuse it. The new version of the test provider showed it | Medium | `GOOGLE_REDIRECT_URI` is set |
| Two HSTS headers on the API | Low | Caddy sends one |
| The CSP of the panel did not name `form-action` and `base-uri` | Low | Both are `'self'` |
| The public site showed the version of nginx | Low | Hidden |

## Open

| Point | Severity | Task |
| --- | --- | --- |
| 11 outside images wait for a fix of their makers | Medium | Look again on 2027-02-01, or when `make scan` fails |
| `grafana/k6:2.4.0` has high findings and `make scan` does not look at it. It is the newest version and only runs the load test | Low | Look again on 2027-02-01 |
| Follow-ups of the identity review | Medium | T049-F1 to T049-F8 in [identity-review.md](identity-review.md) |
| One RabbitMQ user per service, with rights only for its own events | Medium | Part 2, see [T139-money-paths-review.md](T139-money-paths-review.md) |
| The rate limit counts per address, so everybody on the Wi-Fi of the bar shares it | Low | Before opening to the public |
