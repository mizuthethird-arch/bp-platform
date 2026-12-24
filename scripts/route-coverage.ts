import { parse } from 'yaml';

const API_PREFIX = '/api/v1';

interface Route {
  prefix: string;
  upstream: string;
  exact?: boolean;
  methods?: string[];
}
interface Call {
  method: string;
  path: string;
}

/** The successful API calls in the JSON log of the gateway. Other lines are skipped. */
function readCalls(log: string): Call[] {
  const calls: Call[] = [];
  for (const line of log.split('\n')) {
    if (!line.includes(`"url":"${API_PREFIX}/`)) continue;
    const { req, res } = JSON.parse(line.slice(line.indexOf('{'))) as { req: { method: string; url: string }; res?: { statusCode: number } };
    if (res && res.statusCode < 400) calls.push({ method: req.method, path: req.url.slice(API_PREFIX.length).split('?')[0] ?? '' });
  }
  return calls;
}

function covers(route: Route, { method, path }: Call): boolean {
  const want = route.prefix.split('/');
  const have = path.split('/');
  if (route.methods && !route.methods.includes(method)) return false;
  if (have.length < want.length || (route.exact && have.length !== want.length)) return false;
  return want.every((part, index) => part === have[index] || part === '*');
}

/** Finds the route of a call like the gateway does: the longest prefix, then the one limited to some methods. */
function routeOf(routes: Route[], call: Call): Route | undefined {
  return routes.filter((route) => covers(route, call)).sort((a, b) => b.prefix.length - a.prefix.length || Number(Boolean(b.methods)) - Number(Boolean(a.methods)))[0];
}

const label = ({ prefix, methods }: Route) => `${methods ? `${methods.join('/')} ` : ''}${prefix}`;

/** A markdown table with the routes of gateway/routes.yaml that got a successful answer, by service, and the ones that did not. */
export function routeCoverage(table: string, log: string): string {
  const { routes } = parse(table) as { routes: Route[] };
  const used = new Set(readCalls(log).map((call) => routeOf(routes, call)));
  const services = [...new Set(routes.map((route) => route.upstream))].sort();
  const rows = services.map((service) => {
    const own = routes.filter((route) => route.upstream === service);
    const missing = own.filter((route) => !used.has(route)).map(label);
    return `| ${service} | ${own.length - missing.length} of ${own.length} | ${missing.join(', ')} |`;
  });
  const total = routes.filter((route) => used.has(route)).length;
  return ['| Service | Routes used | Not used |', '| --- | --- | --- |', ...rows, `| **All** | **${total} of ${routes.length}** | |`, ''].join('\n');
}
