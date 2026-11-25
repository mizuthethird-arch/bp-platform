import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { escpos, sendRaw, startSim } from './helpers.ts';

let sim: Awaited<ReturnType<typeof startSim>>;

beforeEach(async () => {
  sim = await startSim();
});

afterEach(() => {
  sim.close();
});

const receipt = Buffer.concat([escpos.text('Pedido 12'), escpos.cut]);
const PAPER_END_STATUS = 0x72;

describe('POST /printers/:name/state', () => {
  it('sets the state of one printer and lists it', async () => {
    const response = await sim.post('/printers/bar/state', { state: 'paper_out' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ name: 'bar', state: 'paper_out' });
    expect(await (await sim.get('/printers')).json()).toEqual([
      { name: 'bar', state: 'paper_out' },
      { name: 'kitchen', state: 'online' },
    ]);
  });

  it('answers 404 for a printer that does not exist', async () => {
    expect((await sim.post('/printers/nope/state', { state: 'offline' })).status).toBe(404);
  });

  it.each([{ state: 'broken' }, {}, { state: 1 }])('answers 400 for %j', async (body) => {
    expect((await sim.post('/printers/bar/state', body)).status).toBe(400);
    expect((await (await sim.get('/printers')).json())[0].state).toBe('online');
  });

  it('shows the state in the web view', async () => {
    await sim.post('/printers/kitchen/state', { state: 'offline' });
    expect(await (await sim.get('/')).text()).toContain('kitchen <small>offline</small>');
  });
});

describe('offline printer', () => {
  it('drops the connection and prints nothing', async () => {
    await sim.post('/printers/bar/state', { state: 'offline' });
    const { answer } = await sendRaw(sim.barPort, receipt);
    expect(answer).toHaveLength(0);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await sim.jobs()).toEqual([]);
  });

  it('does not affect the other printer', async () => {
    await sim.post('/printers/bar/state', { state: 'offline' });
    await sendRaw(sim.kitchenPort, receipt);
    expect(await sim.waitForJobs(1, '?printer=kitchen')).toHaveLength(1);
  });
});

describe('printer with no paper', () => {
  it('answers the paper end status byte and prints nothing', async () => {
    await sim.post('/printers/bar/state', { state: 'paper_out' });
    const { answer } = await sendRaw(sim.barPort, receipt);
    expect([...answer]).toEqual([PAPER_END_STATUS]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await sim.jobs()).toEqual([]);
  });
});

describe('back online', () => {
  it('prints again and keeps the tickets printed before', async () => {
    await sendRaw(sim.barPort, receipt);
    await sim.waitForJobs(1);
    await sim.post('/printers/bar/state', { state: 'offline' });
    await sendRaw(sim.barPort, receipt);
    await sim.post('/printers/bar/state', { state: 'online' });
    const { answer } = await sendRaw(sim.barPort, receipt);
    expect(answer).toHaveLength(0);
    expect(await sim.waitForJobs(2)).toHaveLength(2);
  });
});
