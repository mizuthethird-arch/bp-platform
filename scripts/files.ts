import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** The buckets a backup holds. bp-exports is left out: its files are downloads that a service can make again. */
export const BUCKETS = ['bp-media', 'bp-photos', 'bp-invoices'];

export interface SavedFile {
  path: string;
  type: string;
  bytes: number;
  sha256: string;
}

interface Listing {
  Entries: { FullPath: string; Mime: string; Mode: number }[] | null;
  LastFileName: string;
  ShouldDisplayLoadMore: boolean;
}

const FOLDER_MODE = 2 ** 31;
const ROOT = '/buckets/';

const sha256 = (content: Buffer): string => createHash('sha256').update(content).digest('hex');
const addressOf = (filer: string, path: string): string => `${filer}${ROOT}${path.split('/').map(encodeURIComponent).join('/')}`;

async function ask(url: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${init.method ?? 'GET'} ${url} answered ${response.status}`);
  return response;
}

/** Every file under a folder of the store. Names that start with a dot belong to the store itself. */
async function listFiles(filer: string, folder: string): Promise<{ path: string; type: string }[]> {
  const files: { path: string; type: string }[] = [];
  let last = '';
  for (let hasMore = true; hasMore; ) {
    const url = `${addressOf(filer, folder)}/?limit=1000&lastFileName=${encodeURIComponent(last)}`;
    const page = (await (await ask(url, { headers: { Accept: 'application/json' } })).json()) as Listing;
    for (const { FullPath, Mime, Mode } of page.Entries ?? []) {
      const path = FullPath.slice(ROOT.length);
      if (path.includes('/.')) continue;
      if (Mode >= FOLDER_MODE) files.push(...(await listFiles(filer, path)));
      else files.push({ path, type: Mime });
    }
    last = page.LastFileName;
    hasMore = page.ShouldDisplayLoadMore;
  }
  return files;
}

async function listAll(filer: string): Promise<{ path: string; type: string }[]> {
  const files = [];
  for (const bucket of BUCKETS) files.push(...(await listFiles(filer, bucket)));
  return files;
}

const readIndex = (folder: string): SavedFile[] => JSON.parse(readFileSync(join(folder, 'files.json'), 'utf8')) as SavedFile[];

/** Copies every photo and invoice file into the folder of a backup. Fails when there are under half the files of the last backup. */
export async function saveFiles(filer: string, folder: string, lastFolder?: string): Promise<SavedFile[]> {
  const saved: SavedFile[] = [];
  for (const { path, type } of await listAll(filer)) {
    const response = await fetch(addressOf(filer, path));
    if (response.status === 404) continue;
    if (!response.ok) throw new Error(`${path} answered ${response.status}`);
    const content = Buffer.from(await response.arrayBuffer());
    const target = join(folder, 'files', path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
    saved.push({ path, type, bytes: content.length, sha256: sha256(content) });
  }
  const before = lastFolder && existsSync(join(lastFolder, 'files.json')) ? readIndex(lastFolder).length : 0;
  if (saved.length * 2 < before) throw new Error(`there are ${saved.length} files and the last backup had ${before}`);
  writeFileSync(join(folder, 'files.json'), JSON.stringify(saved, null, 2));
  return saved;
}

/** Puts the files of a backup into an empty store and reads each one back to compare it. */
export async function restoreFiles(filer: string, folder: string): Promise<SavedFile[]> {
  const files = readIndex(folder);
  const present = await listAll(filer);
  if (present.length > 0) throw new Error(`the store already has ${present.length} files. Restore only into an empty volume`);
  for (const { path, type, sha256: expected } of files) {
    const content = readFileSync(join(folder, 'files', path));
    if (sha256(content) !== expected) throw new Error(`${path} changed after the backup`);
    await ask(addressOf(filer, path), { method: 'PUT', headers: type ? { 'Content-Type': type } : {}, body: new Uint8Array(content) });
    const loaded = await ask(addressOf(filer, path));
    if (sha256(Buffer.from(await loaded.arrayBuffer())) !== expected) throw new Error(`${path} is not equal to its backup`);
  }
  return files;
}
