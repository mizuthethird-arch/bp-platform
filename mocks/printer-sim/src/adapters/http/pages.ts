import type { Job, PrinterState } from '../../domain/printers.js';

const escapeHtml = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

const ticket = (job: Job) =>
  `<article><time>${escapeHtml(job.received_at)}</time><pre>${escapeHtml(job.text)}</pre>` +
  `<img src="/jobs/${job.id}.png" alt="Ticket ${escapeHtml(job.id)}"></article>`;

type PrinterView = { name: string; state: PrinterState; jobs: Job[] };

/** The web view: every printer with the state and its last tickets, as text and as the PNG. It reloads every 5 seconds. */
export function jobsPage(printers: PrinterView[]): string {
  const sections = printers
    .map(
      ({ name, state, jobs }) =>
        `<section><h2>${escapeHtml(name)} <small>${state}</small></h2>${jobs.length > 0 ? jobs.map(ticket).join('') : '<p>Sin tickets</p>'}</section>`,
    )
    .join('');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta http-equiv="refresh" content="5"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bar Praza impresoras simuladas</title></head><body><main><h1>Impresoras simuladas</h1>${sections}</main></body></html>`;
}
