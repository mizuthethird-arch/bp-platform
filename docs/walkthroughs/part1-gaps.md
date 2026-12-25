# Part 1: the last gaps

The switches of the features, the week of reservations, the guests of an event as a file, the monthly total of each person in the working-time export, the scheduled tasks and the ratings of the customers.

## Start the stack

```powershell
cd D:\CLAUDE-AI-PROJECTS\bp-platform
docker compose -p bp-platform --profile core --profile full up -d --build --wait gateway ops booking staffing growth panel scheduler
```

Sign in to `https://bp.localhost` as the owner, `encargado@example.com`.

## Turn a feature on and off

1. Open Personal y ajustes, "Funciones y tareas". Each feature has its name, its key and a switch.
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

## See the scheduled tasks and close the day

1. Open Personal y ajustes, "Funciones y tareas". "Tareas programadas" has five tasks, each with its time, its last run and its state.
2. In a new stack they say "Sin ejecutar". Run one now, and load the page again: "Previsión de demanda" says "Correcta", with the time.

   ```powershell
   docker compose -p bp-platform exec scheduler node /app/scripts/run-job.ts intel forecast
   ```

3. Stop the service of a task, run the task again and load the page: it says "Falló". Start the service again.

   ```powershell
   docker compose -p bp-platform stop procurement
   docker compose -p bp-platform exec scheduler node /app/scripts/run-job.ts procurement cost-refresh
   docker compose -p bp-platform start procurement
   ```

4. Press "Ejecutar cierre del día ahora". It says "Cierre del" with the date and "hecho.", and "Cierre del día" says "Correcta". Pressing it again changes nothing.
5. Open "Auditoría": who asked for the close is there.

## See the ratings of the customers

1. Collect an order in the console, open its tracking page as the customer and give it 2 stars with a comment.
2. Open "Opiniones" in the menu. The rating is first, with its order, its comment and its date. "Ver más" brings the older ones.
3. The owner also gets a notice of every rating of 2 or less.
4. Someone without the permission to see the reports does not see the page.

## Decisions to know

- The panel only changes the features that exist. It does not create or delete them.
- "Tareas programadas" keeps the last run of each job and never shows the reason of a failure: that is in the log of the scheduler. A job whose feature is turned off, such as "Previsión de demanda", also says "Falló".
- The button closes the last day whose 06:00 has passed, never the day that is still open. Between 00:00 and 06:00 that is two days before.
