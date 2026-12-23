import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WIREMOCK_PROVIDERS } from './mock-providers.ts';

type Mapping = { request: { method: string; url?: string; urlPath?: string; urlPattern?: string; urlPathPattern?: string }; response: { status: number } };

function mappingsOf(provider: string): { file: string; mapping: Mapping }[] {
  const dir = `mocks/wiremock/${provider}/mappings`;
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .map((file) => ({ file, mapping: JSON.parse(readFileSync(`${dir}/${file}`, 'utf8')) as Mapping }));
}

describe('mocks/wiremock', () => {
  it.each(WIREMOCK_PROVIDERS)('%s has a happy and an error stub under its own path prefix', (provider) => {
    const found = mappingsOf(provider);
    expect(found.length).toBeGreaterThanOrEqual(2);
    expect(found.some(({ mapping }) => mapping.response.status < 400)).toBe(true);
    expect(found.some(({ mapping }) => mapping.response.status >= 400)).toBe(true);
    for (const { file, mapping } of found) {
      const path = mapping.request.url ?? mapping.request.urlPath ?? mapping.request.urlPattern ?? mapping.request.urlPathPattern ?? '';
      expect(path.startsWith(`/${provider}/`), file).toBe(true);
    }
  });

  it('has a happy and an error stub for each of Glovo, Uber Eats and Just Eat', () => {
    const files = mappingsOf('aggregators').map(({ file }) => file);
    for (const name of ['glovo', 'uber-eats', 'just-eat']) {
      expect(files.filter((file) => file.startsWith(name)).length, name).toBeGreaterThanOrEqual(2);
    }
  });

  it('answers AEAT with SOAP bodies that use the published element names', () => {
    const bodies = readdirSync('mocks/wiremock/aeat/__files').map((file) => readFileSync(`mocks/wiremock/aeat/__files/${file}`, 'utf8'));
    expect(bodies.some((body) => body.includes('RespuestaRegFactuSistemaFacturacion') && body.includes('<sfR:EstadoEnvio>Correcto</sfR:EstadoEnvio>'))).toBe(true);
    expect(bodies.some((body) => body.includes('<faultcode>env:Client</faultcode>'))).toBe(true);
    for (const state of ['Correcto', 'AceptadoConErrores', 'Incorrecto']) {
      expect(bodies.some((body) => body.includes(`<sfR:EstadoRegistro>${state}</sfR:EstadoRegistro>`)), state).toBe(true);
    }
  });
});
