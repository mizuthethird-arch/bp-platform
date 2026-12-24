# Part 1: the last four gaps

The switches of the features, the week of reservations, the guests of an event as a file, and the monthly total of each person in the working-time export.

## Start the stack

```powershell
cd D:\CLAUDE-AI-PROJECTS\bp-platform
docker compose -p bp-platform --profile core --profile full up -d --build --wait gateway ops booking staffing panel
```

Sign in to `https://bp.localhost` as the owner, `encargado@example.com`.

## Turn a feature on and off

1. Open Personal y ajustes, "Funciones". Each feature has its name, its key and a switch.
2. Press the switch of "SMS". It says "Guardado. Puede tardar un minuto en notarse." and "Desactivado".
3. Open "Auditoría". The change is there with your name.
4. Press it again to leave it on.
5. Someone without the permission to change the settings does not see the page.

## See the week of reservations

1. Open Reservas and press "Semana", beside "Nueva reserva".
2. There are seven days, Monday first, with how many reservations and people each one has. Cancelled reservations and those who did not come are in the list but not in the totals.
3. Press "Semana siguiente" and "Semana anterior".
4. Press "Ver" under a day. It opens the list of that day.

A reservation at 02:00 belongs to the day before, as in the rest of the panel.

## Download the guests of an event

1. Open Reservas, "Eventos y lista de espera", and choose an event with guests.
2. Press "Descargar CSV". The file has the name, the people and when each one answered. It opens in Excel with its accents.
3. An event without guests has no button.

## The monthly total in the working-time export

1. Open Turnos and press "Exportar mes".
2. Download the CSV and the PDF. After the entries there is one line for each person with the total of hours.
3. Corrected entries count once, with their last version. An entry without a clock-out does not count, and the line says how many there are.

## Decisions to know

- The panel only changes the features that exist. It does not create or delete them.
- The board "Funciones" also shows the scheduled tasks. That part is not built.
