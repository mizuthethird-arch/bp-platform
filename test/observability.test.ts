import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { SERVICES, generateSecrets } from '../scripts/gen-secrets.ts';

type Service = { command?: string[]; environment?: Record<string, string>; ports?: string[]; volumes?: string[]; secrets?: string[] };
const compose = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };
const lgtm = compose.services.lgtm as Service;

type Panel = { title: string; datasource?: { uid: string }; targets?: { expr: string }[] };
type Dashboard = { uid: string; title: string; panels: Panel[] };
const dashboard = (file: string) => JSON.parse(readFileSync(`grafana/dashboards/${file}.json`, 'utf8')) as Dashboard;
const exprs = (board: Dashboard) => board.panels.flatMap((panel) => (panel.targets ?? []).map((target) => target.expr)).join('\n');
const titles = (board: Dashboard) => board.panels.map((panel) => panel.title);

describe('lgtm container', () => {
  it('writes the warnings of Grafana to its log, so a failed start can be explained', () => {
    expect(lgtm.environment).toEqual({ ENABLE_LOGS_GRAFANA: 'true', GF_LOG_LEVEL: 'warn' });
  });

  it('publishes Grafana on 127.0.0.1:3001 and keeps the OTLP ports', () => {
    expect(lgtm.ports).toEqual(['127.0.0.1:3001:3000', '127.0.0.1:4317:4317', '127.0.0.1:4318:4318']);
  });

  it('mounts the dashboards, their provider and the collector config read-only', () => {
    expect(lgtm.volumes).toContain('./grafana/dashboards:/bp-dashboards:ro');
    expect(lgtm.volumes).toContain('./grafana/provisioning/dashboards.yaml:/otel-lgtm/grafana/conf/provisioning/dashboards/bar-praza.yaml:ro');
    expect(lgtm.volumes).toContain('./grafana/otelcol-config.yaml:/otel-lgtm/otelcol-config.yaml:ro');
  });

  it('reads the MySQL monitor password from a Docker secret', () => {
    expect(lgtm.secrets).toContain('db_password_monitor');
  });
});

describe('telemetry of the services', () => {
  it.each(SERVICES)('%s sends its traces, metrics and logs to lgtm', (service) => {
    const command = compose.services[service]?.command?.join(' ');
    expect(command).toContain('OTEL_EXPORTER_OTLP_ENDPOINT=http://lgtm:4318');
    expect(command).toContain('--import @barpraza/service-kit/dist/instrument.js src/main.ts');
  });
});

describe('dashboard provider', () => {
  it('loads every file in /bp-dashboards', () => {
    const provider = parse(readFileSync('grafana/provisioning/dashboards.yaml', 'utf8')) as {
      providers: { type: string; options: { path: string } }[];
    };
    expect(provider.providers).toHaveLength(1);
    expect(provider.providers[0]).toMatchObject({ type: 'file', options: { path: '/bp-dashboards' } });
  });
});

describe('alert rules', () => {
  type Rule = { title: string; for: string; data: { model: { expr?: string; conditions?: { evaluator: { params: number[] } }[] } }[] };
  const { groups } = parse(readFileSync('grafana/provisioning/alerts.yaml', 'utf8')) as { groups: { interval: string; rules: Rule[] }[] };
  const rules = groups.flatMap((group) => group.rules);

  it('are mounted read-only', () => {
    expect(lgtm.volumes).toContain('./grafana/provisioning/alerts.yaml:/otel-lgtm/grafana/conf/provisioning/alerting/bar-praza.yaml:ro');
  });

  it.each([
    ['Service down', 'httpcheck_status', 0],
    ['Message in a DLQ', 'rabbitmq_detailed_queue_messages', 0],
    ['Events waiting to be published', 'bp_outbox_lag_seconds', 60],
    ['Server errors', 'http_response_status_code=~"5.."', 0.05],
  ])('%s fires over its limit', (title, metric, limit) => {
    const rule = rules.find((candidate) => candidate.title === title);
    expect(rule?.data[0]?.model.expr).toContain(metric);
    expect(rule?.data[1]?.model.conditions?.[0]?.evaluator.params).toEqual([limit]);
  });

  it('are read every 30 seconds, so a stopped service shows within 2 minutes', () => {
    expect(groups.map((group) => group.interval)).toEqual(['30s']);
  });
});

describe('collector', () => {
  const config = readFileSync('grafana/otelcol-config.yaml', 'utf8');

  it.each(SERVICES)('asks the /readyz of %s', (service) => {
    expect(config).toContain(`endpoint: http://${service}:3000/readyz`);
  });

  it('reads the outbox lag from the monitor view, not from the tables of a service', () => {
    expect(config).toContain('@tcp(mysql:3306)/monitor');
  });
});

describe('Services dashboard', () => {
  const board = dashboard('services');

  it('is called Services and has its own uid', () => {
    expect(board).toMatchObject({ uid: 'bp-services', title: 'Services' });
  });

  it('shows rate, errors and p95 per route for each service', () => {
    expect(titles(board)).toEqual(['Request rate', 'Error rate', 'p95 latency per route']);
    const queries = exprs(board);
    expect(queries).toContain('http_server_request_duration_seconds_count');
    expect(queries).toContain('http_response_status_code=~"5.."');
    expect(queries).toContain('histogram_quantile(0.95');
    expect(queries).toContain('by (le, job, http_route)');
  });

  it('can be filtered by service', () => {
    expect(exprs(board)).toContain('job=~"$service"');
    expect(JSON.stringify(board)).toContain('"name":"service"');
  });
});

describe('RabbitMQ dashboard', () => {
  const board = dashboard('rabbitmq');

  it('shows queue depth, DLQ messages and consumer lag', () => {
    expect(board).toMatchObject({ uid: 'bp-rabbitmq', title: 'RabbitMQ' });
    expect(titles(board)).toEqual(['Queue depth', 'DLQ messages', 'Consumer lag']);
    const queries = exprs(board);
    expect(queries).toContain('rabbitmq_detailed_queue_messages_ready');
    expect(queries).toContain('queue=~".*\\\\.dlq"');
    expect(queries).toContain('rabbitmq_detailed_queue_consumers');
  });
});

describe('MySQL dashboard', () => {
  const board = dashboard('mysql');

  it('shows connections, queries and slow queries', () => {
    expect(board).toMatchObject({ uid: 'bp-mysql', title: 'MySQL' });
    expect(titles(board)).toEqual(['Connections', 'Queries per second', 'Slow queries']);
    expect(exprs(board)).toContain('mysql_');
  });
});

describe('Funnel dashboard', () => {
  const board = dashboard('funnel');

  it('shows every step of the public web in order', () => {
    expect(board).toMatchObject({ uid: 'bp-funnel', title: 'Funnel' });
    const steps = (board.panels[0]?.targets ?? []).map(({ expr }) => /name="(\w+)"/.exec(expr)?.[1]);
    expect(steps).toEqual(['page_view', 'menu_view', 'product_view', 'cart_add', 'checkout_start', 'order_placed']);
    expect(titles(board)).toContain('Orders per checkout');
    expect(exprs(board)).toContain('by (lang)');
  });
});

describe('Errors by service dashboard', () => {
  const board = dashboard('errors');

  it('shows the failed requests, the browser errors and the error lines with their trace', () => {
    expect(board).toMatchObject({ uid: 'bp-errors', title: 'Errors by service' });
    expect(titles(board)).toEqual(['Failed requests by service', 'Browser errors by app', 'Error lines']);
    const queries = exprs(board);
    expect(queries).toContain('http_response_status_code=~"5.."');
    expect(queries).toContain('bp_app_errors_total');
    expect(board.panels[2]?.datasource?.uid).toBe('loki');
  });
});

describe('every dashboard', () => {
  it.each(['services', 'rabbitmq', 'mysql', 'funnel'])('%s reads from the Prometheus data source with a query per panel', (file) => {
    for (const panel of dashboard(file).panels) {
      expect(panel.datasource?.uid, panel.title).toBe('prometheus');
      expect(panel.targets?.length, panel.title).toBeGreaterThan(0);
    }
  });
});

describe('collector config', () => {
  const config = parse(readFileSync('grafana/otelcol-config.yaml', 'utf8')) as {
    receivers: Record<string, Record<string, unknown>>;
    exporters: Record<string, unknown>;
    service: { pipelines: Record<string, { receivers: string[]; exporters: string[] }> };
  };

  it('keeps OTLP in and the LGTM exporters out', () => {
    expect(config.receivers.otlp).toBeDefined();
    expect(Object.keys(config.exporters)).toEqual(expect.arrayContaining(['otlphttp/metrics', 'otlphttp/traces', 'otlphttp/logs']));
    expect(config.service.pipelines.traces?.receivers).toEqual(['otlp']);
    expect(config.service.pipelines.logs?.receivers).toEqual(['otlp']);
  });

  it('scrapes the per-queue RabbitMQ metrics', () => {
    const scrape = (config.receivers['prometheus/rabbitmq'] as { config: { scrape_configs: Record<string, unknown>[] } }).config.scrape_configs[0];
    expect(scrape).toMatchObject({
      metrics_path: '/metrics/detailed',
      params: { family: ['queue_coarse_metrics', 'queue_consumer_count'] },
      static_configs: [{ targets: ['rabbitmq:15692'] }],
    });
  });

  it('reads MySQL with the monitor user and a password from the secret file', () => {
    expect(config.receivers.mysql).toMatchObject({
      endpoint: 'mysql:3306',
      username: 'otel_monitor',
      password: '${file:/run/secrets/db_password_monitor}',
    });
  });

  it('sends the extra receivers through the metrics pipeline', () => {
    expect(config.service.pipelines.metrics?.receivers).toEqual(expect.arrayContaining(['otlp', 'prometheus/rabbitmq', 'mysql']));
    expect(config.service.pipelines.metrics?.exporters).toEqual(['otlphttp/metrics']);
  });
});

describe('MySQL monitor user', () => {
  it('gets its own secret and a read-only user in the init SQL', () => {
    const root = mkdtempSync(join(tmpdir(), 'bp-observability-'));
    mkdirSync(join(root, 'env'));
    for (const service of SERVICES) writeFileSync(join(root, 'env', `${service}.env.example`), '');
    generateSecrets(root);
    const password = readFileSync(join(root, 'secrets/db_password_monitor.txt'), 'utf8');
    const sql = readFileSync(join(root, 'mysql/init/01-databases.sql'), 'utf8');
    rmSync(root, { recursive: true, force: true });

    expect(password.length).toBeGreaterThanOrEqual(24);
    expect(sql).toContain(`CREATE USER IF NOT EXISTS 'otel_monitor'@'%' IDENTIFIED BY '${password}';`);
    expect(sql).toContain("GRANT PROCESS, REPLICATION CLIENT ON *.* TO 'otel_monitor'@'%';");
    expect(sql).toContain("GRANT SELECT ON performance_schema.* TO 'otel_monitor'@'%';");
    expect(sql).not.toMatch(/GRANT ALL[^;]*TO 'otel_monitor'/);
  });
});

describe('git ignore', () => {
  it('keeps the monitor secret out of git with the other secrets', () => {
    expect(existsSync('.gitignore')).toBe(true);
    expect(readFileSync('.gitignore', 'utf8')).toMatch(/secrets/);
  });
});

describe('compose.telemetry.yaml', () => {
  type Telemetry = { services: Record<string, { environment: Record<string, string> }> };
  const { services } = parse(readFileSync('compose.telemetry.yaml', 'utf8'), { merge: true }) as Telemetry;

  it('turns on the telemetry of the 21 services', () => {
    const ours = Object.entries(compose.services)
      .filter(([name, service]) => !/-(migrate|bridge)$/.test(name) && service.volumes?.some((volume) => /^\.\.\/bp-[a-z]+\/src:/.test(volume)))
      .map(([name]) => name);
    expect(ours).toHaveLength(21);
    expect(Object.keys(services).sort()).toEqual(ours.sort());
  });

  it('sends it to Grafana and patches the libraries before the service starts', () => {
    for (const { environment } of Object.values(services)) {
      expect(environment).toEqual({
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://lgtm:4318',
        NODE_OPTIONS: '--import=@barpraza/service-kit/dist/instrument.js',
      });
    }
  });
});
