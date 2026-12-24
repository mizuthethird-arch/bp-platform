# Cookies and browser storage

Everything the public site and the panel keep in a browser. All of it is strictly necessary or a choice the person made on that device, so it is exempt from consent (LSSI art. 22.2) and there is no cookie banner. The site has no analytics, no ads and no cookies of other companies.

`e2e/cookies.spec.ts` walks the main flows and fails when it finds a name that is not in these tables. Add the name here, and in `src/site/legal.ts` of bp-public-pwa when the public site uses it, before it ships.

A name that ends in `*` stands for every name that starts like that.

## Public site

| Name | Kind | Purpose | Lifetime |
| --- | --- | --- | --- |
| `__Host-bp_c_at` | Cookie, HttpOnly | Keeps the customer signed in | 15 minutes |
| `bp_c_rt` | Cookie, HttpOnly, sent only to the refresh path | Renews the session of the customer | 12 hours |
| `__Host-bp_csrf` | Cookie | Proves that a form was sent from our own page | 12 hours |
| `bp_track` | Cookie, HttpOnly, sent only to the path of its order | Shows the state of the order live to a guest | 24 hours |
| `bp-cart` | sessionStorage | The order while it is prepared | Until the tab closes or the order is sent |
| `bp-table` | sessionStorage | The table whose QR code was scanned | 4 hours, or until the tab closes |
| `bp-last-order` | localStorage | The link to track the last order | Until the next order or sign-out |
| `bp-allergens` | localStorage | Allergens the person left out of the menu | Until sign-out or cleared by the person |
| `bp-rsvp` | localStorage | Sign-ups to events, to be able to take them back | Until sign-out or cleared by the person |
| `bp_push_*` | localStorage | Notifications are on in this browser | Until they are turned off |
| `bp_rated_*` | localStorage | An order was already rated | Until sign-out or cleared by the person |

The link to track an order also has a token, so it works on another device without the cookie.

## Panel for the team

| Name | Kind | Purpose | Lifetime |
| --- | --- | --- | --- |
| `__Host-bp_s_at` | Cookie, HttpOnly | Keeps the person signed in | 15 minutes |
| `bp_s_rt` | Cookie, HttpOnly, sent only to the refresh path | Renews the session | 12 hours, or 7 days on a remembered device |
| `__Host-bp_csrf` | Cookie | Proves that a form was sent from our own page | 12 hours |
| `__Secure-bp_dev` | Cookie, HttpOnly | A paired tablet or a remembered device | 30 days |
| `praza-theme` | localStorage | Day or night colours | Until cleared |
| `praza-remember-device` | localStorage | The answer to "Recordar este dispositivo" | Until cleared |
| `bp-auth-ping` | localStorage | Tells the other tabs about a sign-in or sign-out | Removed right after use |
| `bp_push_staff` | localStorage | Notifications are on in this browser | Until they are turned off |
| `bp_console_sound` | localStorage | Sound of the console on or off | Until cleared |
| `bp_kitchen_station` | localStorage | The station the kitchen screen shows | Until cleared |
| `bp-google-attempt` | sessionStorage | The Google sign-in in progress | Until it ends or the tab closes |
| `remix-router-transitions` | sessionStorage | The pages that open with a transition | Until the tab closes |
| `bp-console` | IndexedDB | Taps made without network, until they are sent | Until they are sent |
| `workbox-precache*` | Cache of the service worker | The files of the panel, so it opens without network | Until the next version replaces it |

## When to check this again

- When a feature adds a name: the spec fails until it is here.
- Before adding analytics, ads, a map, a video or any script of another company: those need a consent banner first.
- Once a year, together with the record of processing. Next: December 2027.
