# Client app (`haydar.store/client`)

The app for people who buy in a store with Handheld Checkout: sign up, join a store by its link or
QR poster, scan what they pick up, pay by bank transfer, coupon or both, and show a one-time QR pass
at the door. Spec: [`docs/client/MANUAL.md`](../../docs/client/MANUAL.md). The store side
(approving transfers, checking passes in Scan) is in `apps/market-web` → Handheld checkout.

## Run it locally

```bash
pnpm --filter @manorg/client-web dev          # http://localhost:3200 (no base path)
CLIENT_BASE_PATH=/client pnpm --filter @manorg/client-web dev   # http://localhost:3200/client
```

It needs the API on `API_ORIGIN` (default `http://localhost:3001`). Tests: `pnpm --filter
@manorg/client-web test` (languages, barcode reading, safe sign-in redirects). End to end, with the
API, market-web (3100) and client-web under `/client` (3200) running:

```bash
cd apps/client-web && SHOTS_DIR=/tmp/shots node e2e/flow.cjs
```

## Server setup (for the owner's server bot)

1. Build and start it with the base path set **at build time**:

   ```bash
   CLIENT_BASE_PATH=/client API_ORIGIN=http://127.0.0.1:3001 pnpm --filter @manorg/client-web build
   CLIENT_BASE_PATH=/client API_ORIGIN=http://127.0.0.1:3001 pnpm --filter @manorg/client-web start   # port 3200
   ```

2. In the proxy for `haydar.store`, send `/client` and everything under it to port 3200 **without
   removing the prefix** (the app expects `/client/...`), the same way `/store` goes to market-web:

   ```nginx
   location /client {
       proxy_pass http://127.0.0.1:3200;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_set_header X-Forwarded-Proto $scheme;
   }
   ```

3. Set `NEXT_PUBLIC_CLIENT_APP_URL=https://haydar.store/client` when building **market-web** (it is
   the default), so the store's join link and QR poster point here.

4. The API needs nothing new beyond running migration `20270102100000_client_checkout` (additive
   only). The client app calls the API through its own `/client/api/v1`, so no CORS is needed.

| Variable                     | App                    | Default                       | What                                                 |
| ---------------------------- | ---------------------- | ----------------------------- | ---------------------------------------------------- |
| `CLIENT_BASE_PATH`           | client-web (build+run) | `''`                          | The path it is served under; `/client` in production |
| `API_ORIGIN`                 | client-web             | `http://localhost:3001`       | Where `/api/v1` and the sign-in calls are forwarded  |
| `REFRESH_TOKEN_TTL_DAYS`     | client-web             | `30`                          | Life of the sign-in cookie; match the API            |
| `NEXT_PUBLIC_CLIENT_APP_URL` | market-web             | `https://haydar.store/client` | Where the store's join link and QR poster point      |

The sign-in cookie is `haydar_client_rt`, path `/client/session`, httpOnly, SameSite=Strict, so it
never mixes with the store app's sign-in on the same domain.
