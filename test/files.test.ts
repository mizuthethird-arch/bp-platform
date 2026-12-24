import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { restoreFiles, saveFiles } from '../scripts/files.ts';

type Stored = { type: string; content: Buffer };
const PAGE = 2;

let store: Map<string, Stored>;
let answer: (method: string, path: string) => number;
let damage: (content: Buffer) => Buffer;
let server: Server;
let filer = '';
let dir = '';

/** One page of a folder, as the filer of SeaweedFS lists it. */
function listing(folder: string, last: string) {
  const inside = [...store.keys()].filter((path) => path.startsWith(`${folder}/`)).map((path) => path.slice(folder.length + 1));
  const names = [...new Set(inside.map((path) => path.split('/')[0] ?? ''))].sort().filter((name) => name > last);
  const page = names.slice(0, PAGE);
  const Entries = page.map((name) => {
    const file = store.get(`${folder}/${name}`);
    return { FullPath: `/buckets/${folder}/${name}`, Mime: file?.type ?? '', Mode: file ? 432 : 2147484153 };
  });
  return { Entries: Entries.length > 0 ? Entries : null, LastFileName: page.at(-1) ?? '', ShouldDisplayLoadMore: names.length > PAGE };
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'bp-files-'));
  store = new Map();
  answer = () => 200;
  damage = (content) => content;
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '', 'http://filer');
    const path = decodeURIComponent(url.pathname).slice('/buckets/'.length);
    const status = answer(req.method ?? '', path);
    if (status !== 200) return res.writeHead(status).end();
    if (req.method === 'PUT') {
      const content = Buffer.concat(await req.toArray());
      store.set(path, { type: req.headers['content-type'] ?? '', content: damage(content) });
      return res.writeHead(201).end();
    }
    if (path.endsWith('/')) return res.end(JSON.stringify(listing(path.slice(0, -1), url.searchParams.get('lastFileName') ?? '')));
    res.end(store.get(path)?.content);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  filer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  rmSync(dir, { recursive: true, force: true });
});

function fill(): Map<string, Stored> {
  for (const name of ['a', 'b', 'c']) store.set(`bp-media/products/${name}/800.webp`, { type: 'image/webp', content: Buffer.from([0, 255, name.charCodeAt(0)]) });
  store.set('bp-media/content/día 1.jpg', { type: 'image/jpeg', content: Buffer.from('photo') });
  store.set('bp-invoices/invoices/1', { type: 'application/pdf', content: Buffer.from('invoice') });
  store.set('bp-invoices/invoices/2', { type: '', content: Buffer.alloc(0) });
  return new Map(store);
}

describe('saveFiles and restoreFiles', () => {
  it('bring back every file with its type and bytes after the store is lost', async () => {
    const before = fill();
    expect(await saveFiles(filer, dir)).toHaveLength(6);
    store.clear();
    expect(await restoreFiles(filer, dir)).toHaveLength(6);
    expect(store).toEqual(before);
  });

  it('leave out the downloads and the working files of the store', async () => {
    store.set('bp-exports/privacy/ana.zip', { type: 'application/zip', content: Buffer.from('ana') });
    store.set('bp-media/.uploads/part', { type: '', content: Buffer.from('part') });
    expect(await saveFiles(filer, dir)).toEqual([]);
  });
});

describe('saveFiles', () => {
  it('skips a file that was deleted during the backup', async () => {
    fill();
    answer = (_method, path) => (path === 'bp-invoices/invoices/1' ? 404 : 200);
    expect((await saveFiles(filer, dir)).map(({ path }) => path)).not.toContain('bp-invoices/invoices/1');
  });

  it.each([
    ['a file', 'bp-invoices/invoices/1', 'bp-invoices/invoices/1 answered 500'],
    ['a list', 'bp-invoices/', 'bp-invoices/?limit=1000&lastFileName= answered 500'],
  ])('fails and writes no index when the store cannot read %s', async (_case, broken, message) => {
    fill();
    answer = (_method, path) => (path === broken ? 500 : 200);
    await expect(saveFiles(filer, dir)).rejects.toThrow(message);
    expect(() => readFileSync(join(dir, 'files.json'))).toThrow();
  });

  it('fails with under half the files of the last backup, and accepts half', async () => {
    const last = join(dir, 'last');
    mkdirSync(last);
    fill();
    await saveFiles(filer, last);
    for (const name of ['a', 'b', 'c']) store.delete(`bp-media/products/${name}/800.webp`);
    expect(await saveFiles(filer, dir, last)).toHaveLength(3);
    store.delete('bp-invoices/invoices/2');
    await expect(saveFiles(filer, dir, last)).rejects.toThrow('there are 2 files and the last backup had 6');
  });

  it('accepts a last backup made before files were saved', async () => {
    fill();
    expect(await saveFiles(filer, dir, join(dir, 'old'))).toHaveLength(6);
  });
});

describe('restoreFiles', () => {
  it('refuses a store that has files, and touches nothing', async () => {
    fill();
    await saveFiles(filer, dir);
    store = new Map([['bp-media/newer.webp', { type: 'image/webp', content: Buffer.from('newer') }]]);
    await expect(restoreFiles(filer, dir)).rejects.toThrow('the store already has 1 files');
    expect([...store.keys()]).toEqual(['bp-media/newer.webp']);
  });

  it('fails when a saved file changed after the backup', async () => {
    fill();
    await saveFiles(filer, dir);
    writeFileSync(join(dir, 'files', 'bp-invoices/invoices/1'), 'other');
    store.clear();
    await expect(restoreFiles(filer, dir)).rejects.toThrow('bp-invoices/invoices/1 changed after the backup');
  });

  it('fails when the store does not give back the same bytes, or refuses a file', async () => {
    fill();
    await saveFiles(filer, dir);
    store.clear();
    damage = () => Buffer.from('damaged');
    await expect(restoreFiles(filer, dir)).rejects.toThrow('is not equal to its backup');
    store.clear();
    answer = (method) => (method === 'PUT' ? 507 : 200);
    await expect(restoreFiles(filer, dir)).rejects.toThrow(/^PUT .* answered 507$/);
  });
});
