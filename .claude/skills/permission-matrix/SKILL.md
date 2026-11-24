---
name: permission-matrix
description: Add or fix the permission-matrix test of a Bar Praza service (T038). Use when a service gets new routes, a new x-access value, or its matrix test fails.
---

# Permission-matrix test

Every service proves that each route refuses the callers its contract does not allow. The cases come from the `x-access` field of each operation in `@barpraza/contracts/openapi/<service>.yaml`, so a new route is covered as soon as it is in the contract.

## Add it to a service

Needs `@barpraza/testing` 0.4.1 or later.

```ts
import { checkPermissionMatrix, startTestJwks } from '@barpraza/testing';

const jwks = await startTestJwks();
const auth = createAuth({ jwksUrl: `${jwks.url}/jwks`, issuer: jwks.issuer });
const app = buildApp(/* ...with this auth, fake db and broker... */);
expect(await checkPermissionMatrix(app, '<service>', jwks)).toEqual([]);
```

The app only has to reach the guards, so a fake pool and broker are enough. Routes marked `x-skeleton: true` are skipped until they are built.

## What each x-access expects

| x-access | Caller | Refused with |
| --- | --- | --- |
| `pub` | none | |
| `auth`, `hook` | no credentials | 401 |
| `admin:<perm>` | no credentials / customer cookie / staff without `<perm>` | 401 / 401 / 403 |
| `sys` | no credentials / staff cookie / service token without the scope | 401 / 401 or 403 / 403 |

Paths get `/api/v1` in front, except `/internal/*`. Path parameters become `x`.

## When it fails

Each line names the route, the caller and the status it got. Fix the route guard, never the contract, unless the contract itself is wrong. A status 404 means the route is in the contract but not built: mark it `x-skeleton: true` in contracts or build it.
