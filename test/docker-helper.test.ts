import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cutNetwork, restartContainer } from '../e2e/helpers/docker.ts';

let server: Server | undefined;
let folder = '';

async function listen(status: number, seen: string[], answer = ''): Promise<void> {
  folder = mkdtempSync(join(tmpdir(), 'docker-'));
  const socket = join(folder, 'docker.sock');
  process.env.DOCKER_SOCKET = socket;
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      seen.push(`${req.method} ${req.url} ${body}`.trim());
      res.statusCode = status;
      res.end(answer);
    });
  });
  await new Promise<void>((resolve) => server?.listen(socket, resolve));
}

afterEach(async () => {
  delete process.env.DOCKER_SOCKET;
  if (server) await new Promise((resolve) => server?.close(resolve));
  server = undefined;
  rmSync(folder, { recursive: true, force: true });
});

describe('restartContainer', () => {
  it('asks the Docker socket to restart the container and waits for the answer', async () => {
    const seen: string[] = [];
    await listen(204, seen);
    await restartContainer('bp-platform-realtime-1');
    expect(seen).toEqual(['POST /containers/bp-platform-realtime-1/restart?t=2']);
  });

  it('fails with the status when the container is unknown', async () => {
    await listen(404, []);
    await expect(restartContainer('nope')).rejects.toThrow('restart?t=2 nope answered 404');
  });

  it('fails when the socket cannot be reached', async () => {
    process.env.DOCKER_SOCKET = '/nonexistent/docker.sock';
    await expect(restartContainer('x')).rejects.toThrow();
  });

  it('uses /var/run/docker.sock when no socket is set', async () => {
    delete process.env.DOCKER_SOCKET;
    await expect(restartContainer('x')).rejects.toThrow();
  });
});

describe('cutNetwork', () => {
  const inspected = JSON.stringify({ NetworkSettings: { Networks: { edge: {}, core: {} } } });

  it('leaves every network of the container and joins them again', async () => {
    const seen: string[] = [];
    await listen(200, seen, inspected);
    const restore = await cutNetwork('runner');
    const body = JSON.stringify({ Container: 'runner' });
    expect(seen).toEqual([
      'GET /containers/runner/json',
      `POST /networks/edge/disconnect ${body}`,
      `POST /networks/core/disconnect ${body}`,
    ]);
    await restore();
    expect(seen.slice(3)).toEqual([`POST /networks/edge/connect ${body}`, `POST /networks/core/connect ${body}`]);
  });

  it('fails when the container is unknown', async () => {
    await listen(404, []);
    await expect(cutNetwork('nope')).rejects.toThrow('inspect nope answered 404');
  });
});
