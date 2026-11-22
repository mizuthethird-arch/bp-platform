export type PageSession = { id: string; amount_cents: number; currency: string; method: string; return_url?: string };

const page = (body: string) =>
  `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bar Praza pago simulado</title></head><body><main>${body}</main></body></html>`;

const money = (session: PageSession) => `${(session.amount_cents / 100).toFixed(2)} ${session.currency}`;

const button = (session: PageSession, action: string, label: string) =>
  `<form method="post" action="/s/${session.id}/${action}"><button type="submit">${label}</button></form>`;

/** The hosted payment page: Pagar, Fallar and Pagar con 3DS. */
export function checkoutPage(session: PageSession): string {
  return page(
    `<h1>Pago simulado</h1><p>${money(session)} con ${session.method}</p>` +
      button(session, 'pay', 'Pagar') +
      button(session, 'fail', 'Fallar') +
      button(session, '3ds', 'Pagar con 3DS'),
  );
}

/** The 3DS challenge shown before any result is sent. */
export function challengePage(session: PageSession): string {
  return page(
    `<h1>Verificación 3D Secure</h1><p>Confirma el pago de ${money(session)}</p>` +
      button(session, 'pay', 'Autenticar') +
      button(session, 'fail', 'Rechazar'),
  );
}

/** The page shown once a session has a result. */
export function resultPage(session: PageSession, status: string): string {
  const back = session.return_url ? `<p><a href="${session.return_url}">Volver</a></p>` : '';
  return page(`<h1>Estado: ${status}</h1><p>${money(session)}</p>${back}`);
}
