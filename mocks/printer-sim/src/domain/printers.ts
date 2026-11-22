import { randomUUID } from 'node:crypto';
import { DomainError } from './errors.js';
import { parseTicket, ticketText, type Ticket } from './escpos.js';

export const PRINTER_STATES = ['online', 'offline', 'paper_out'] as const;
export type PrinterState = (typeof PRINTER_STATES)[number];
export type Job = Ticket & { id: string; printer: string; received_at: string; text: string };
export type PrinterConfig = { name: string; port: number };

const MAX_PORT = 65535;

/** Reads `name:port` pairs separated by commas, for example `bar:9100,kitchen:9101`. */
export function parsePrinters(spec: string): PrinterConfig[] {
  const printers = spec.split(',').map((item) => {
    const match = item.match(/^([a-z][a-z0-9-]*):(\d+)$/);
    const port = Number(match?.[2]);
    if (!match || port < 1 || port > MAX_PORT) throw new Error(`Invalid printer "${item}", expected name:port`);
    return { name: String(match[1]), port };
  });
  if (new Set(printers.map((printer) => printer.name)).size !== printers.length) throw new Error('Printer names must be unique');
  return printers;
}

/**
 * Keeps the state of every printer and the last tickets each one received, newest first.
 * Only `maxJobs` tickets per printer are kept.
 */
export function createRegistry(names: string[], maxJobs = 50) {
  const states = new Map<string, PrinterState>(names.map((name) => [name, 'online']));
  let jobs: Job[] = [];

  const assertPrinter = (name: string) => {
    if (!states.has(name)) throw new DomainError('not_found', `Printer ${name} not found`);
  };

  return {
    state(name: string): PrinterState {
      assertPrinter(name);
      return states.get(name) as PrinterState;
    },
    setState(name: string, state: PrinterState) {
      assertPrinter(name);
      states.set(name, state);
    },
    printers: () => [...states].map(([name, state]) => ({ name, state })),
    /** Parses the bytes the printer received and keeps the ticket. */
    addJob(name: string, bytes: Buffer): Job {
      assertPrinter(name);
      const ticket = parseTicket(bytes);
      const job: Job = { id: randomUUID(), printer: name, received_at: new Date().toISOString(), ...ticket, text: ticketText(ticket) };
      jobs = [job, ...jobs];
      const stale = new Set(jobs.filter((other) => other.printer === name).slice(maxJobs));
      jobs = jobs.filter((other) => !stale.has(other));
      return job;
    },
    /** The kept tickets, newest first, of one printer or of all of them. */
    jobs(name?: string): Job[] {
      if (name === undefined) return jobs;
      assertPrinter(name);
      return jobs.filter((job) => job.printer === name);
    },
    job: (id: string) => jobs.find((job) => job.id === id),
    clear() {
      jobs = [];
    },
  };
}

export type Registry = ReturnType<typeof createRegistry>;
