import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Identity = { name: string; credentials: { accessKey: string; secretKey: string }[]; actions: string[] };
const config = JSON.parse(readFileSync('seaweedfs/s3.json', 'utf8')) as { identities: Identity[] };
const services = config.identities.filter((identity) => identity.name !== 'anonymous');
const S3_SERVICES = ['catalog', 'content', 'reports', 'fiscal', 'procurement', 'ops', 'customers'];

describe('seaweedfs/s3.json', () => {
  it('has one identity per service that uses object storage', () => {
    expect(services.map((identity) => identity.name).sort()).toEqual([...S3_SERVICES].sort());
  });

  it('gives every identity its own access key and secret', () => {
    const keys = services.map((identity) => identity.credentials[0]?.accessKey);
    expect(new Set(keys).size).toBe(S3_SERVICES.length);
    for (const identity of services) {
      expect(identity.credentials).toHaveLength(1);
      expect(identity.credentials[0]?.secretKey).toBeTruthy();
    }
  });

  it('lets a visitor without keys only read the dish photos', () => {
    const anonymous = config.identities.find((identity) => identity.name === 'anonymous');
    expect(anonymous).toEqual({ name: 'anonymous', actions: ['Read:bp-media'] });
  });

  it('lets each identity read, write and list', () => {
    for (const identity of services) expect(identity.actions).toEqual(['Read', 'Write', 'List']);
  });
});
