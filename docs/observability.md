# Observability

Traces, metrics and logs of every service go to the `lgtm` container (Grafana, Tempo, Loki and Prometheus in one image). Grafana: http://127.0.0.1:3001 (no login in dev).

## Turn it on in a service

`@barpraza/service-kit` 0.5.0 sends the three signals over OTLP. A service sets two variables and starts Node with the instrument file, so express and mysql2 are patched before the service imports them:

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://lgtm:4318 SERVICE_NAME=venue \
  node --import @barpraza/service-kit/dist/instrument.js dist/main.js
```

Without `OTEL_EXPORTER_OTLP_ENDPOINT` nothing is sent, so tests and local runs stay quiet. `SERVICE_NAME` is the name that appears in Grafana.

The `legacy` monolith is not instrumented yet. It has no service-kit, so it needs its own change in its repo before it shows up here.

## Turn it on in the stack

The services of `compose.yaml` send nothing, to save memory: each one takes about 110 MiB more when it does. `compose.telemetry.yaml` turns it on. Name the services you want to look at:

```bash
docker compose -f compose.yaml -f compose.telemetry.yaml --profile core --profile full up -d --no-deps lgtm gateway reports
```

Without names it turns on all 21, and the stack needs more than 8 GB. Numbers reach Grafana once a minute, so a new panel stays empty for the first two. Run the same command without `-f compose.telemetry.yaml` to turn it off.

## Read the logs of a service

```bash
make logs s=<svc>
```

This follows the container output (JSON lines, each with `trace_id` and `span_id` when a request is running). The same lines are also in Loki, so they stay after the container restarts.

## Find a request by its X-Request-Id

Every response carries `X-Request-Id` (a service keeps the one it received when it is a UUID, otherwise it creates one).

1. Open Grafana, then **Explore**, and pick the **Loki** data source.
2. Run `{service_name="venue"} | req_id = "<X-Request-Id>"`. Each line shows its `trace_id`.
3. Click the `trace_id` link (**Trace**) to open the trace in **Tempo**. It shows the HTTP request, the database calls and, when the request wrote an event, the `publish` and `process` spans of the consumers on the same trace.
4. From a span, **Logs for this span** goes back to the log lines of that trace.

## Dashboards

Provisioned from `grafana/dashboards`, in the folder **Bar Praza**:

| Dashboard | Shows |
| --- | --- |
| Services | Request rate, error rate (5xx) and p95 latency per route, filtered by service |
| RabbitMQ | Queue depth, DLQ messages (`*.dlq`) and consumer lag |
| MySQL | Connections, queries per second and slow queries |
| Funnel | Steps of the public web, from the page view to the order, per hour and language |
| Errors by service | 5xx answers per service, browser errors per app, and every error line with its trace |

To change one, edit it in Grafana, export the JSON and replace the file in `grafana/dashboards`.

## How the data gets there

- `grafana/otelcol-config.yaml` replaces the collector config of the image. It keeps OTLP in and adds two receivers: the RabbitMQ Prometheus plugin on `rabbitmq:15692` (per-queue metrics) and the MySQL receiver.
- The MySQL receiver signs in as `otel_monitor`, a read-only user that `make secrets` creates in `mysql/init/01-databases.sql` with the secret `db_password_monitor`. MySQL runs that file only on an empty volume, so on an existing stack run `make reset` (it deletes the data) or create the user by hand with the three lines at the end of that file.
- The monolith, the gateway and the services do not need to know about any of this: they only need the OTLP endpoint.

## Page counter and browser errors

The public web sends the steps of the visit to `POST /api/v1/analytics/events` and its errors to `POST /api/v1/analytics/errors`. `bp-reports` counts them (`bp_app_events_total`, `bp_app_errors_total`), keeps the steps in `analytics.app_events` in ClickHouse and writes each error to its log.

The browser sends no cookie and keeps no identifier for this, and the service stores no IP address, so it needs no consent banner. The same person can count twice.
