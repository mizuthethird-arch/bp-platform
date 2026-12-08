# T205 · Horario y pedidos

Open https://bp.localhost, sign in as `encargado@example.com` (seed account) and choose **Horario y pedidos**. The address is https://bp.localhost/dashboard/horario. "Editar horario" on Resumen goes to the same page.

| Card | What to try | Expected |
| --- | --- | --- |
| Horario semanal | Change a day and press Guardar horario, then reload | The change stays. A closing time before the opening time belongs to the next day |
| | "Añadir segundo turno" for a break, for example 10:00-14:00 and 19:00-02:00 | Both shifts stay and Resumen shows them. The second must start after the first closes. "Quitar segundo turno" removes it |
| | Open a closed day and leave its times empty | Asks for both times, saves nothing |
| Cierres especiales | Add a closed day, then special hours for another date | Both are listed |
| | Add the same date twice, or a past date | Refused with "Revisa los datos" |
| | Quitar | The closure goes away |
| Reglas de pedido | Change preparation time, last order, slot length, orders per slot | Saved and kept after reload |
| | Type a number out of range | Says the allowed range, saves nothing |
| Historial de pausas | Pause orders from Resumen, resume, come back | The pause shows with start, end and person |
| Mesas y zonas | Add and remove zones and tables, Guardar mesas | Kept after reload. Empty or repeated names are refused |
| Preguntas frecuentes | Add in Castellano or Galego, reorder, unpublish, save | Drafts are kept and are not shown to the public |
| Códigos de demostración | Create a code with label, uses and expiry | The code is shown once and never again |

## Who sees what

- The section needs `hours.manage`. `sala@example.com` gets "Sin acceso".
- Editing tables also needs `settings.manage`. Without it they are read only.
- Questions need `content.manage`. Demo codes need `settings.manage`. Without them the card says there is no permission.
- On this machine the Cocina role currently has `hours.manage`, so `cocina@example.com` can open the section. Change it in Personal y ajustes, Roles y permisos, if that is not wanted.

## Notes

- The panel texts are in Spanish only, like the other panel views. Questions can be written in es and gl.
- Automated check: `e2e/horario.spec.ts` (5 tests), including the phone layout.
