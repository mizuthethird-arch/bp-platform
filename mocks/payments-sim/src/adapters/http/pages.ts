import type { Session } from '../../domain/payments.js';
import type { Setup } from '../../domain/setups.js';

const page = (body: string) =>
  `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bar Praza pago simulado</title></head><body><main>${body}</main></body></html>`;

const money = (session: Session) => `${(session.amount_cents / 100).toFixed(2)} ${session.currency}`;

const choice = (session: Session, value: string, label: string) =>
  `<label><input type="radio" name="method" value="${value}"${(session.method ?? 'card') === value ? ' checked' : ''}> ${label}</label>`;

const action = (session: Session, path: string, label: string) =>
  `<button type="submit" formaction="/s/${session.id}/${path}">${label}</button>`;

/** The hosted payment page: card, Bizum or wallet, then Pagar, Rechazar or 3-D Secure. */
export function checkoutPage(session: Session): string {
  return page(
    `<h1>Pago simulado</h1><p>${money(session)}</p><form method="post">` +
      choice(session, 'card', 'Tarjeta') +
      choice(session, 'bizum', 'Bizum') +
      choice(session, 'wallet', 'Wallet') +
      action(session, 'pay', 'Pagar') +
      action(session, 'fail', 'Rechazar') +
      action(session, '3ds', '3-D Secure') +
      '</form>',
  );
}

/** The 3-D Secure challenge shown before any result is sent. */
export function challengePage(session: Session, method: string): string {
  return page(
    `<h1>Verificación 3-D Secure</h1><p>Confirma el pago de ${money(session)}</p><form method="post">` +
      `<input type="hidden" name="method" value="${method}">` +
      action(session, 'pay', 'Autenticar') +
      action(session, 'fail', 'Rechazar') +
      '</form>',
  );
}

/** The page shown once a session has a result. */
export function resultPage(session: Session, status: string): string {
  const back = session.return_url ? `<p><a href="${session.return_url}">Volver</a></p>` : '';
  return page(`<h1>Estado: ${status}</h1><p>${money(session)}</p>${back}`);
}

const setupAction = (setup: Setup, path: string, label: string) =>
  `<button type="submit" formaction="/setup/${setup.id}/${path}">${label}</button>`;

/** The hosted page to save a card: a test Visa or Mastercard, then Guardar tarjeta or Rechazar. */
export function setupPage(setup: Setup): string {
  return page(
    '<h1>Guardar tarjeta</h1><form method="post">' +
      '<label><input type="radio" name="card" value="visa" checked> Visa ···· 4242</label>' +
      '<label><input type="radio" name="card" value="mastercard"> Mastercard ···· 4444</label>' +
      setupAction(setup, 'save', 'Guardar tarjeta') +
      setupAction(setup, 'fail', 'Rechazar') +
      '</form>',
  );
}

/** The page shown once a setup has a result. */
export function setupResultPage(setup: Setup): string {
  const back = setup.return_url ? `<p><a href="${setup.return_url}">Volver</a></p>` : '';
  return page(`<h1>Estado: ${setup.status}</h1>${back}`);
}
