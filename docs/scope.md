# Bar Praza v1 scope

Status: DRAFT (target version 1.0, not yet approved by the client).
Owner of this file: bp-platform. Every agent reads it before every task.
The conversion to 21 services does not change this scope.

Bar Praza is a bar in Galicia (Spain). Languages: es and gl. Money: integer cents (EUR). Timezone: Europe/Madrid. In v1 customers pay at pickup (cash or card terminal).

## 1. In scope for v1

### 1.1 Ordering PWA (public, customers)

- Menu: browse categories and products in es or gl, with prices and availability.
- Cart: add, change and remove items; total in EUR.
- Pickup slot: choose a pickup time; the slot respects the pickup rules (see section 3).
- Order as a guest: no account needed; the customer gets an order tracking token and follows the order status with it.
- Order with an account: sign up and sign in, see their own order history.
- Language switch es / gl.

### 1.2 Staff console (tablet at the bar, staff phones)

- Sign in with a PIN on a paired device.
- Live board of incoming orders, updated in real time.
- Status moves: accept, preparing, ready, picked up, cancelled.
- Charge at pickup: record the payment as cash or card terminal.
- Language switch es / gl.

### 1.3 Owner dashboard "Hoy en la praza"

- Today at a glance: number of orders, sales total, orders by status, upcoming pickup slots.
- Owner sign-in (account, not PIN).
- Language switch es / gl.
