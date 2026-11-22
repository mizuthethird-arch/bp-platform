import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { readFileSync } from 'node:fs';
import nodemailer from 'nodemailer';
import { describe, expect, it } from 'vitest';

const s3Config = JSON.parse(readFileSync('seaweedfs/s3.json', 'utf8')) as {
  identities: { name: string; credentials: { accessKey: string; secretKey: string }[] }[];
};
const WIREMOCK = 'http://127.0.0.1:8081';
const OAUTH = 'http://127.0.0.1:8082';
const MAILPIT = 'http://127.0.0.1:8025';

describe('mailpit', () => {
  it('receives SMTP on 1025 and returns the message through the API', async () => {
    const subject = `smoke ${Date.now()}`;
    const transport = nodemailer.createTransport({ host: '127.0.0.1', port: 1025, secure: false });
    await transport.sendMail({ from: 'a@barpraza.test', to: 'b@barpraza.test', subject, text: 'hola' });
    const list = (await (await fetch(`${MAILPIT}/api/v1/messages`)).json()) as { messages: { Subject: string }[] };
    expect(list.messages.map((message) => message.Subject)).toContain(subject);
  });
});

describe('seaweedfs s3', () => {
  const catalog = s3Config.identities.find((identity) => identity.name === 'catalog');
  const client = new S3Client({
    endpoint: 'http://127.0.0.1:8333',
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId: catalog?.credentials[0]?.accessKey ?? '', secretAccessKey: catalog?.credentials[0]?.secretKey ?? '' },
  });

  it.each(['bp-photos', 'bp-exports', 'bp-invoices'])('puts and gets an object in %s', async (Bucket) => {
    await client.send(new PutObjectCommand({ Bucket, Key: 'smoke.txt', Body: 'hola' }));
    const out = await client.send(new GetObjectCommand({ Bucket, Key: 'smoke.txt' }));
    expect(await out.Body?.transformToString()).toBe('hola');
  });
});

describe('mock-oauth2-server', () => {
  it('serves the google issuer discovery document', async () => {
    const doc = (await (await fetch(`${OAUTH}/google/.well-known/openid-configuration`)).json()) as { issuer: string; jwks_uri: string };
    expect(doc.issuer).toBe(`${OAUTH}/google`);
    expect(doc.jwks_uri).toBe(`${OAUTH}/google/jwks`);
  });

  it.each(['owner@barpraza.test', 'cliente@barpraza.test'])('issues a verified-email token for %s', async (email) => {
    const response = await fetch(`${OAUTH}/google/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: 'bp', client_secret: 'dev', scope: email }),
    });
    const { access_token } = (await response.json()) as { access_token: string };
    const claims = JSON.parse(Buffer.from(access_token.split('.')[1] ?? '', 'base64url').toString()) as Record<string, unknown>;
    expect(claims.email).toBe(email);
    expect(claims.email_verified).toBe(true);
  });
});

describe('wiremock', () => {
  const stubs: [string, string, string][] = [
    ['sms-whatsapp', 'POST', '/sms-whatsapp/twilio/2010-04-01/Accounts/AC00000000000000000000000000000000/Messages.json'],
    ['aeat', 'POST', '/aeat/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP'],
    ['aggregators', 'GET', '/aggregators/uber-eats/v2/eats/order/dev-order'],
    ['google-business', 'GET', '/google-business/v4/accounts/dev/locations/dev/reviews'],
    ['instagram', 'POST', '/instagram/v21.0/dev/media'],
    ['weather', 'GET', '/weather/opendata/api/prediccion/especifica/municipio/diaria/15030'],
    ['fixtures', 'GET', '/fixtures/matches'],
    ['ocr', 'POST', '/ocr/extract'],
    ['claude-api', 'POST', '/claude-api/v1/messages'],
  ];

  it.each(stubs)('answers a happy stub for %s', async (_provider, method, path) => {
    const response = await fetch(`${WIREMOCK}${path}`, { method, body: method === 'POST' ? '<x/>' : undefined });
    expect(response.status).toBeLessThan(400);
  });

  it.each([
    ['POST', '/aeat/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP', 500],
    ['POST', '/claude-api/v1/messages', 529],
    ['POST', '/sms-whatsapp/whatsapp/v21.0/dev-phone-id/messages', 400],
    ['GET', '/aggregators/glovo/orders/error-case', 404],
    ['GET', '/weather/opendata/api/prediccion/especifica/municipio/diaria/00000', 404],
  ] as const)('answers the error stub for %s %s', async (method, path, status) => {
    const response = await fetch(`${WIREMOCK}${path}`, { method, body: method === 'POST' ? 'error-case' : undefined });
    expect(response.status).toBe(status);
  });

  it('follows the AEMET two-step answer to the forecast data', async () => {
    const first = await fetch(`${WIREMOCK}/weather/opendata/api/prediccion/especifica/municipio/diaria/15030`);
    const { datos } = (await first.json()) as { datos: string };
    expect(datos).toBe(`${WIREMOCK}/weather/datos/prediccion-15030`);
    const data = (await (await fetch(datos)).json()) as { prediccion: unknown }[];
    expect(data[0]?.prediccion).toBeDefined();
  });

  it('records requests for e2e on /__admin/requests', async () => {
    const { requests } = (await (await fetch(`${WIREMOCK}/__admin/requests`)).json()) as { requests: unknown[] };
    expect(requests.length).toBeGreaterThan(0);
  });
});
