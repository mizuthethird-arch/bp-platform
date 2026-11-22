# bp-platform

Bar Praza platform.

Scope: read [docs/scope.md](docs/scope.md) before any task. Part 1 runs only in Docker with mocks.

Decisions: read the ADRs in [docs/adr](docs/adr) before any task.

- [ADR-001 One repo, image and database per service](docs/adr/001-one-repo-one-database-per-service.md)
- [ADR-002 Events over RabbitMQ with outbox and inbox](docs/adr/002-events-over-rabbitmq.md)
- [ADR-003 Edge, sessions and defense in depth](docs/adr/003-edge-and-sessions.md)
- [ADR-004 Data rules](docs/adr/004-data-rules.md)
- [ADR-005 Providers behind ports](docs/adr/005-providers-behind-ports.md)

Conversion plan: [docs/conversion-plan.md](docs/conversion-plan.md) lists every service with its repo, database, tables, events and extraction order.

Secrets in dev: [docs/secrets.md](docs/secrets.md) (`bash scripts/secrets.sh` or `make secrets`).
