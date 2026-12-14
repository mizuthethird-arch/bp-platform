# Console tablet at the bar

The bar tablet runs `/console` as an installed app, paired with a 6-digit code, and reaches the stack on this PC over the bar Wi-Fi through Caddy.

## Start the stack for the bar Wi-Fi

1. Find the PC's address on the bar Wi-Fi (`ipconfig`, the IPv4 of the Wi-Fi adapter), for example `192.168.1.50`. Give the PC a fixed address in the router.
2. Allow ports 80 and 443 in Windows Firewall for the private network only.
3. In `bp-platform`, set the address and open Caddy to the network:

```powershell
$env:LAN_HOST = "192.168.1.50"
$env:LAN_BIND = "0.0.0.0"
make up
make seed
```

4. Open `https://192.168.1.50` on the PC. The browser warns until the certificate is installed; the tablet steps below fix that.

Without `LAN_HOST` and `LAN_BIND` the stack stays on this PC only.

## Export the certificate

```powershell
make export-ca
```

This writes `caddy/bp-bar-root.crt`, the public root of Caddy's internal CA. Never copy anything else from the Caddy data volume. Send the file to the tablet (USB cable, or a link on the bar Wi-Fi).

- Android: Settings, Security, Encryption and credentials, Install a certificate, CA certificate, choose the file.
- iPad: open the file, Settings, Profile Downloaded, Install; then Settings, General, About, Certificate Trust Settings, turn on full trust.

## Pair the tablet

1. On the PC, sign in as the owner and open Ajustes, Dispositivos. Create a pairing code (kind tablet, name it "Barra"). It lasts a few minutes and works once.
2. On the tablet, open `https://192.168.1.50/pair` and type the 6 digits (or open the pairing link the panel shows).
3. A wrong code shows a message and clears the boxes; five wrong codes in a row make you wait. An expired or used code needs a new one from the panel.

## Install the console

1. Open `https://192.168.1.50/console` on the tablet.
2. The console shows an install hint while it runs in a browser tab. Tap Instalar, or use the browser menu, Add to Home screen.
3. Open the installed app. It starts on `/console`.
4. Tap Activar sonido once after each start: browsers keep sound off until a tap.
5. Optional kiosk: Android screen pinning, or iPad Guided Access. Set the screen to stay on while charging.

## Switch person with a PIN

Tap Cambiar de persona, choose the name and type the PIN. Charging needs an open shift: open it from the shift strip at the top first.

## Forget the device

On the PC, Ajustes, Dispositivos, choose the tablet, Desconectar, confirm with the owner PIN. The tablet loses the console on its next check, within a second of a request. Pair it again with a new code.

## When the Wi-Fi drops

The console shows "Sin conexión" and disables the order buttons; it reconnects and reloads the board on its own. The app opens without Wi-Fi but shows no orders: orders and payments are never stored on the tablet. If the PC restarted, run `make up` again.

## Limits

- The certificate is valid for the PC's address only. If the router gives the PC a new address, set `LAN_HOST` again and restart Caddy; the same root certificate keeps working.
- Physical steps (choosing the stand, kiosk mode, sound level at bar noise, staff signing in with their PIN) need a person at the bar.
- Orders and payments need the PC and the Wi-Fi: there is no offline ordering.
- Firefox on the tablet keeps its own certificate store: import the file in its settings.
