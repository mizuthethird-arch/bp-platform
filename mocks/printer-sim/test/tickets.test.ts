import { connect } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRegistry, parsePrinters } from '../src/domain/printers.ts';
import { escpos, readPng, sendRaw, startSim } from './helpers.ts';

let sim: Awaited<ReturnType<typeof startSim>>;

beforeEach(async () => {
  sim = await startSim();
});

afterEach(() => {
  sim.close();
});

const receipt = (title = 'BAR PRAZA') =>
  Buffer.concat([escpos.init, escpos.bold(true), escpos.text(title), escpos.bold(false), escpos.text('1 x Pulpo'), escpos.cut]);

describe('TCP listener', () => {
  it('accepts an ESC/POS stream and stores the ticket as text with its lines and a cut', async () => {
    await sendRaw(sim.barPort, receipt());
    const [job] = await sim.waitForJobs(1);
    expect(job).toMatchObject({ printer: 'bar', text: 'BAR PRAZA\n1 x Pulpo\n[cut]', cut: true });
    expect(job?.lines[0]).toMatchObject({ kind: 'text', text: 'BAR PRAZA', bold: true });
    expect(typeof job?.id).toBe('string');
    expect(typeof job?.received_at).toBe('string');
  });

  it('keeps the tickets of each printer apart', async () => {
    await sendRaw(sim.barPort, receipt('barra'));
    await sendRaw(sim.kitchenPort, receipt('cocina'));
    expect((await sim.waitForJobs(1, '?printer=bar')).map((job) => job.text.split('\n')[0])).toEqual(['barra']);
    expect((await sim.waitForJobs(1, '?printer=kitchen')).map((job) => job.text.split('\n')[0])).toEqual(['cocina']);
    expect(await sim.jobs()).toHaveLength(2);
  });

  it('stores one ticket per connection', async () => {
    await sendRaw(sim.barPort, receipt('uno'));
    await sendRaw(sim.barPort, receipt('dos'));
    expect((await sim.waitForJobs(2)).map((job) => job.text.split('\n')[0])).toEqual(['dos', 'uno']);
  });

  it('does not store a ticket for a connection that sent nothing', async () => {
    await sendRaw(sim.barPort, Buffer.alloc(0));
    await sim.waitForJobs(1);
    expect(await sim.jobs()).toEqual([]);
  });
});

describe('TCP listener errors', () => {
  it('survives a client that resets the connection and keeps printing', async () => {
    await new Promise<void>((resolve) => {
      const socket = connect(sim.barPort, '127.0.0.1', () => {
        socket.write(Buffer.from('partial'));
        socket.resetAndDestroy();
      });
      socket.on('error', () => undefined);
      socket.on('close', () => resolve());
    });
    await sendRaw(sim.barPort, receipt('despues'));
    const found = await sim.waitForJobs(1);
    expect(found.some((job) => job.text.startsWith('despues'))).toBe(true);
  });
});

describe('GET /jobs', () => {
  it('lists the newest ticket first and keeps only the last 50 per printer', async () => {
    const registry = createRegistry(['bar'], 3);
    for (const name of ['uno', 'dos', 'tres', 'cuatro']) registry.addJob('bar', receipt(name));
    expect(registry.jobs('bar').map((job) => job.lines[0])).toMatchObject([
      { text: 'cuatro' },
      { text: 'tres' },
      { text: 'dos' },
    ]);
    const full = createRegistry(['bar']);
    for (let index = 0; index < 51; index += 1) full.addJob('bar', receipt(String(index)));
    expect(full.jobs('bar')).toHaveLength(50);
  });

  it('answers 400 when the printer query is repeated', async () => {
    expect((await sim.get('/jobs?printer=bar&printer=kitchen')).status).toBe(400);
  });

  it('is ready', async () => {
    expect((await sim.get('/readyz')).status).toBe(200);
  });

  it('answers 404 for a printer that does not exist', async () => {
    expect((await sim.get('/jobs?printer=nope')).status).toBe(404);
  });

  it('is emptied by DELETE /jobs', async () => {
    await sendRaw(sim.barPort, receipt());
    await sim.waitForJobs(1);
    expect((await fetch(`${sim.base}/jobs`, { method: 'DELETE' })).status).toBe(204);
    expect(await sim.jobs()).toEqual([]);
  });
});

describe('GET /jobs/:id.png', () => {
  it('returns the ticket as a PNG', async () => {
    await sendRaw(sim.barPort, receipt());
    const [job] = await sim.waitForJobs(1);
    const response = await sim.get(`/jobs/${job?.id}.png`);
    expect(response.headers.get('content-type')).toBe('image/png');
    const image = readPng(Buffer.from(await response.arrayBuffer()));
    expect(image.width).toBe(384);
    expect(image.darkCount()).toBeGreaterThan(0);
    expect(job?.png_url).toBe(`/jobs/${job?.id}.png`);
  });

  it('answers 404 for an unknown ticket', async () => {
    expect((await sim.get('/jobs/nope.png')).status).toBe(404);
  });
});

describe('GET / web view', () => {
  it('lists every printer with its tickets as text and PNG', async () => {
    await sendRaw(sim.barPort, receipt('Ticket <b>'));
    const [job] = await sim.waitForJobs(1);
    const html = await (await sim.get('/')).text();
    expect(html).toContain('bar');
    expect(html).toContain('kitchen');
    expect(html).toContain('1 x Pulpo');
    expect(html).toContain(`src="/jobs/${job?.id}.png"`);
    expect(html).toContain('Ticket &lt;b&gt;');
    expect(html).not.toContain('Ticket <b>');
  });

  it('says when a printer has no tickets', async () => {
    expect(await (await sim.get('/')).text()).toContain('Sin tickets');
  });
});

describe('GET /printers', () => {
  it('lists the printers with their state', async () => {
    expect(await (await sim.get('/printers')).json()).toEqual([
      { name: 'bar', state: 'online' },
      { name: 'kitchen', state: 'online' },
    ]);
  });
});

describe('parsePrinters', () => {
  it('reads name:port pairs', () => {
    expect(parsePrinters('bar:9100,kitchen:9101')).toEqual([
      { name: 'bar', port: 9100 },
      { name: 'kitchen', port: 9101 },
    ]);
  });

  it.each(['', 'bar', 'bar:abc', 'bar:0', 'bar:70000', 'Bad Name:9100', 'bar:9100,bar:9101'])('rejects "%s"', (value) => {
    expect(() => parsePrinters(value)).toThrow();
  });
});
