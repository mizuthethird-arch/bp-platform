import { callJson } from './http.ts';

const base = () => process.env.PRINTER_SIM_URL ?? 'http://127.0.0.1:4020';

export interface PrintedTicket {
  id: string;
  printer: string;
  received_at: string;
  text: string;
  cut: boolean;
  lines: string[];
  png_url: string;
}

/** The tickets printed, newest first, for one printer ("bar" or "kitchen") or for all of them. */
export async function printedTickets(printer?: string): Promise<PrintedTicket[]> {
  const query = printer ? `?printer=${encodeURIComponent(printer)}` : '';
  return callJson<PrintedTicket[]>(`${base()}/jobs${query}`);
}

/** Empties every printer between tests. */
export async function clearTickets(): Promise<void> {
  await callJson(`${base()}/jobs`, { method: 'DELETE' });
}

/** Turns a printer on or off, or takes its paper away. */
export async function setPrinterState(name: string, state: 'online' | 'offline' | 'paper_out'): Promise<void> {
  await callJson(`${base()}/printers/${encodeURIComponent(name)}/state`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ state }),
  });
}
