import { check, sleep } from 'k6';
import exec from 'k6/execution';
import http from 'k6/http';
import { Counter } from 'k6/metrics';
import { WebSocket } from 'k6/websockets';

const BASE = 'https://bp.localhost';
const API = `${BASE}/api/v1`;
const LOAD = Number(__ENV.LOAD || 1);
const DURATION = __ENV.DURATION || '3m';
const STAFF = { email: 'encargado@example.com', password: 'Str0ng!Pass#1', remember_device: false };
const DAY_MS = 86_400_000;

const serverErrors = new Counter('server_errors');
const orders = new Counter('orders_collected');
const messages = new Counter('console_messages');

/** A Saturday night: 300 menu views a minute, 120 orders an hour and 3 consoles, times LOAD. */
export const options = {
  insecureSkipTLSVerify: true,
  scenarios: {
    menu: { executor: 'constant-arrival-rate', exec: 'browseMenu', rate: 300 * LOAD, timeUnit: '1m', duration: DURATION, preAllocatedVUs: 20 * LOAD, maxVUs: 100 * LOAD },
    orders: { executor: 'constant-arrival-rate', exec: 'placeOrder', rate: 2 * LOAD, timeUnit: '1m', duration: DURATION, preAllocatedVUs: 3 * LOAD, maxVUs: 20 * LOAD },
    consoles: { executor: 'per-vu-iterations', exec: 'watchConsole', vus: 3, iterations: 1, maxDuration: DURATION, gracefulStop: '5s' },
  },
  thresholds: {
    http_req_duration: ['p(95)<500'],
    server_errors: ['count==0'],
    checks: ['rate==1'],
    dropped_iterations: ['count==0'],
    orders_collected: ['count>0'],
    console_messages: ['count>0'],
  },
};

const staff = new http.CookieJar();
const staffCookies = () => staff.cookiesForURL(BASE);
const guest = {};

function call(method, path, body, headers = {}, session = guest) {
  const response = http.request(method, `${API}${path}`, body ? JSON.stringify(body) : null, {
    headers: { 'Content-Type': 'application/json', Origin: BASE, ...headers },
    ...session,
    tags: { name: `${method} ${path.replace(/[0-9a-f-]{36}/, '{id}').replace(/\?.*/, '')}` },
  });
  if (response.status >= 500 || response.status === 0) serverErrors.add(1);
  check(response, { 'answers 2xx': (answer) => answer.status >= 200 && answer.status < 300 });
  return response;
}

/** Signs in as the owner once per virtual user. */
let isSignedIn = false;
function callAsStaff(method, path, body) {
  return call(method, path, body, { 'X-CSRF-Token': staffCookies()['__Host-bp_csrf'][0] }, { jar: staff });
}
function signIn() {
  if (isSignedIn) return;
  call('GET', '/staff/auth/csrf', null, {}, { jar: staff });
  callAsStaff('POST', '/staff/auth/login', STAFF);
  isSignedIn = true;
}

/** Finds a dish and every free pickup place of the coming week before the clock starts. */
export function setup() {
  const variant = call('GET', '/menu')
    .json('categories')
    .flatMap((category) => category.items)
    .find((item) => item.is_available).variants[0].id;
  const places = [];
  for (let ahead = 1; ahead <= 7; ahead += 1) {
    const day = new Date(Date.now() + ahead * DAY_MS).toISOString().slice(0, 10);
    for (const slot of call('GET', `/pickup-slots?date=${day}`).json('slots')) {
      for (let place = 0; place < slot.remaining; place += 1) places.push(slot.starts_at);
    }
  }
  return { variant, places };
}

export function browseMenu() {
  call('GET', '/menu');
}

/** A guest quotes and places an order, and the staff takes it to collected. */
export function placeOrder({ variant, places }) {
  const pickup = places[exec.scenario.iterationInTest % places.length];
  const cart = { items: [{ variant_id: variant, qty: 2 }], pickup };
  call('POST', '/orders/quote', cart);
  const order = call('POST', '/orders', { ...cart, customer_name: 'Carga' }, { 'Idempotency-Key': `load-${exec.vu.idInTest}-${Date.now()}` });
  sleep(2);
  signIn();
  for (const to of ['preparing', 'ready', 'collected']) {
    callAsStaff('POST', `/orders/${order.json('id')}/status`, { to });
    sleep(1);
  }
  orders.add(1);
}

/** Keeps the live console open for the whole run. */
export function watchConsole() {
  signIn();
  const cookies = staffCookies();
  const Cookie = Object.keys(cookies).map((name) => `${name}=${cookies[name][0]}`).join('; ');
  const socket = new WebSocket('wss://bp.localhost/api/v1/console/stream', null, { headers: { Origin: BASE, Cookie } });
  socket.onmessage = () => messages.add(1);
  socket.onerror = () => serverErrors.add(1);
}

export function handleSummary({ metrics }) {
  const value = (name, key) => (metrics[name] ? Math.round(metrics[name].values[key]) : 0);
  const passed = Object.values(metrics).every((metric) => Object.values(metric.thresholds || {}).every((threshold) => threshold.ok));
  const cells = [
    `${LOAD}x`,
    value('http_reqs', 'count'),
    value('orders_collected', 'count'),
    value('http_req_duration', 'med'),
    value('http_req_duration', 'p(95)'),
    value('http_req_duration', 'max'),
    value('server_errors', 'count'),
    value('dropped_iterations', 'count'),
    passed ? 'pass' : 'fail',
  ];
  return { stdout: `\n| Load | Requests | Orders | Median ms | p95 ms | Max ms | 5xx | Dropped | Result |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |\n| ${cells.join(' | ')} |\n` };
}
