import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const s3 = JSON.parse(readFileSync('seaweedfs/s3.json', 'utf8')) as {
  identities: { name: string; credentials: { accessKey: string; secretKey: string }[]; actions: string[] }[];
};
const opsEnv = readFileSync('env/ops.env.example', 'utf8');

describe('ops object storage', () => {
  it('has an S3 identity for ops that can read, write and list', () => {
    const ops = s3.identities.find((identity) => identity.name === 'ops');
    expect(ops?.credentials[0]).toEqual({ accessKey: 'bp-ops', secretKey: 'bp-ops-dev-only' });
    expect(ops?.actions).toEqual(['Read', 'Write', 'List']);
  });

  it.each([
    'PROVIDER_S3=mock',
    'S3_ENDPOINT=http://seaweedfs:8333',
    'S3_PUBLIC_ENDPOINT=http://127.0.0.1:8333',
    'S3_BUCKET=bp-exports',
    'S3_ACCESS_KEY=bp-ops',
    'S3_SECRET_KEY=bp-ops-dev-only',
  ])('env/ops.env.example sets %s', (line) => {
    expect(opsEnv.split('\n')).toContain(line);
  });
});
