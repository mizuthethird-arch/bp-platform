# T049 Review of the gateway and identity flows

Scope: `bp-gateway` (routing, cookie check, CSRF, identity header, limits, upgrades) and `bp-identity` (staff and customer sign-in, magic links, password reset, invitations, devices and pairing, PINs, service tokens, Google sign-in). The full identity finding table with evidence is in `bp-identity/docs/security-review.md`.

## What was checked and held

| Area | Result |
|---|---|
| Enumeration | Staff login, magic link and forgot password, and customer login, forgot password and registration give the same status, body and a median time within 50 ms for known and unknown emails. |
| Cookies | `__Host-bp_s_at` and `__Host-bp_csrf` have Path `/`, no Domain and Secure; `bp_s_rt` has Path `/api/v1/staff/auth`, SameSite Strict and HttpOnly; `__Secure-bp_dev` is HttpOnly and SameSite Strict. Only the CSRF cookie is readable by scripts. |
| Stored secrets | Refresh, device, magic-link, reset, invitation and pairing secrets are stored as SHA-256 or HMAC; passwords and PINs as argon2. No raw refresh, device or reset token is found in any identity table. |
| Header spoofing | The gateway deletes a client `X-BP-Identity` on every route and upgrade and signs its own from a verified cookie. Identity never reads the header: a correctly signed header sent straight to it gets 401. |
| Internal routes | The gateway answers 404 to `sys` routes and to every path outside its table, so `/internal/*` is not reachable from outside. |
| Session fixation and refresh | New session id and CSRF value at every sign-in; refresh rotation is atomic and reuse revokes the family. |
| Tokens | ES256 only, issuer, audience and expiry checked; staff, customer and service audiences are separate; revoked sessions are refused at the gateway. |

## Findings

| # | Finding | Severity | Status |
|---|---|---|---|
| SR-01 | Invitations could grant the owner role or a role of another venue. | High | Fixed in bp-identity #17 and #24. |
| G-01 | Gateway body limit read only `Content-Length`; a chunked body skipped it. | Medium | Fixed in bp-gateway #8: a body without `Content-Length` answers 400. |
| G-02 | Gateway passed WebSocket upgrades from any Origin. | Low | Fixed in bp-gateway #8: 403 for an Origin outside the allow list. |
| SR-02 | Role administration could grant unheld permissions. | Medium | Closed: `staff.manage` is owner-locked, so only owners edit roles. |
| SR-03 | Staff password login had no per-account limit. | Medium | Fixed (#18–#20): 5 failures per email per 15 minutes. Automatic account lock still open: T049-F1. |
| SR-04 | PIN slow guessing and lockout abuse. | Medium | Escalating lock fixed (#20). Colleague switch lockout and longer PINs for sensitive roles open: T049-F2. |
| SR-05 | Magic-link code answers told known from unknown addresses. | Medium | Fixed (#21). Used or expired link and mail timing margin open: T049-F3. |
| SR-06 | Customer registration sets cookies only for a new email. | Medium | Open: T049-F4. Status and body are already the same. |
| SR-07 | Request logs held the client IP and CSRF header. | Medium | Fixed: both are redacted. |
| SR-08 | Audit gaps (magic link, Google, PIN unlock, refresh reuse, logout, service tokens). | Medium | Open: T049-F5. |
| SR-09 | Password reset kept remembered devices. | Medium | Fixed: reset unlinks them. |
| SR-10 | Service token endpoint had no throttle or audit. | Medium | Throttle fixed in this task (10 failures per client, 30 per address, 15 minutes). Audit open with T049-F5. |
| SR-11 | Magic-link code attempts are not counted atomically. | Low | Open: T049-F6. |
| SR-12 | Pairing codes have no global failure count. | Low | Global ceiling fixed (#18). Failure audit and longer codes open: T049-F6. |
| SR-13 | Accepting an invitation keeps earlier sessions of that user. | Low | Open: T049-F7. |
| SR-14 | `TRUST_PROXY` has a default. | Low | Open: T049-F7. Compose sets 2 for identity behind Caddy and the gateway. |
| SR-15 | The common password list is short. | Low | Open: T049-F7. |
| SR-16 | Per-email limits let anyone lock a known address. | Low | Accepted for Part 1; revisit with T274. |
| SR-17 | Two tabs refreshing at once log the user out. | Low | Accepted (safe failure); revisit with T274. |
| SR-18 | Logout with only the access cookie left the session live. | Low | Fixed (#19). |
| SR-19 | Google `state` and `nonce` are not issued by the server. | Low | Open: T049-F8, before T345 connects real Google. |

No high finding is open.

## Follow-up tasks proposed

| Key | Title |
|---|---|
| T049-F1 | Lock a staff account after repeated failed logins and audit the lock |
| T049-F2 | Stop the colleague switch from locking another person's PIN and require longer PINs for sensitive roles |
| T049-F3 | Answer used and expired magic links like unknown addresses and send the mail off the request |
| T049-F4 | Make customer registration look the same for existing emails |
| T049-F5 | Close the audit gaps in identity sign-in flows and service tokens |
| T049-F6 | Make magic-link code counting atomic and audit pairing failures |
| T049-F7 | Revoke sessions on invitation accept, require `TRUST_PROXY` in production and use a published password list |
| T049-F8 | Issue Google sign-in state and nonce from the server |

## Proof

- `bp-identity/test/security`: enumeration, cookie flags, stored secrets, header spoofing.
- `bp-identity/test/middleware/auth-limits.test.ts` and `test/routes/keys.test.ts`: service token limit.
- `bp-gateway/test/security/gateway-security.test.ts`: identity header, cookie filtering, chunked bodies, upgrade Origin.
