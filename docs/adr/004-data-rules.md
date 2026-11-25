# ADR-004: Data rules

Status: approved on 2026-11-22 by Eliuth Bompart (engineer).
Task: T004.04

## Context

21 databases written by different agents drift quickly unless money, time, ids and migrations follow the same rules everywhere.

## Decision

| Topic | Rule |
| --- | --- |
| Money | Integer cents in EUR (`amount_cents`, `total_cents`). Never floats or decimals in code, JSON or events |
| Time | Stored as UTC `datetime(3)`. The business timezone is `Europe/Madrid` |
| Business date | A moment belongs to the business date in Madrid whose day has not closed yet. Past midnight until the 02:00 close (`docs/scope.md`) belongs to the previous day. Counters, reports and shifts use the business date |
| Ids | `CHAR(36)` UUID created by the service, not by the database |
| Languages | `es` and `gl`; text that customers read is stored per language |
| Migrations | Numbered SQL files, each with an `up` and a `down`, in the service repo. A one-off `migrate` job runs them before the service starts. CI runs up, down, up |
| Schema changes | expand → migrate → contract: first add the new column or table (old code still works), then move data and switch the code, then remove the old one in a later release |
| Constraints | Nullability, uniqueness, indexes and character sets are declared in the schema, not left to code |
| Access | Raw SQL with mysql2 and parameters only. No string-built SQL |

The business-date rule is one shared function in `@barpraza/service-kit` so every service computes it the same way, including on the days when the clocks change. It starts from the monolith's `src/venue/business-clock.ts`.

## Consequences

- Sums and comparisons of money are exact and easy to test.
- A Saturday-night order at 01:30 appears in Saturday's report.
- A destructive migration step (drop, truncate, narrowing a type) is only allowed in the contract phase and needs the engineer's written approval.
- Rollback of a release is safe because the previous code still works with the expanded schema.

## Trigger to revisit

- The bar sells in a currency other than EUR, or opens in another timezone.
- The close time changes (the 02:00 value comes from the scope, not from this ADR).
- A service needs sequential ids for a legal reason (for example invoice numbers); that service documents its own exception.
