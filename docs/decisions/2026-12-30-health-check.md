# An hourly health check places and cancels a test order (owner, 2026-12-30)

**Decision.** Once an hour, from outside the server, a script opens the three apps, signs in, places
an order from a test store to a test distributor, sees it at the distributor and cancels it.

- It runs on GitHub (`.github/workflows/health-check.yml`), so it also notices when the server, its
  power or its internet is gone. When it fails twice, two minutes apart, the run is red and GitHub
  emails the person who last changed the schedule. It tells no customer.
- It only ever orders inside its own two organizations. The account must be admin of exactly one
  store and one distributor, both with a name that starts with "Health check"; with anything else it
  stops before ordering.
- The address, email and password are repository secrets. Without them the run is skipped. The log
  shows step names only, because the repository is public.
- An order left by an interrupted check is cancelled by the next one.
- Each check leaves one cancelled order in the test organizations, and nothing anywhere else.

**To turn it on (once).**

1. Register an account for the check only, with a long password and no Telegram.
2. With it, create a store and a distributor named "Health check store" and "Health check supplier".
   Keep the supplier private, so no real store finds it.
3. Add one product with a price at the supplier, and connect the store to it with the join link.
4. In GitHub → Settings → Secrets and variables → Actions, add `HEALTH_URL` (the site's address),
   `HEALTH_EMAIL` and `HEALTH_PASSWORD`.
5. Actions → Hourly health check → Run workflow, and see it turn green.

GitHub can start scheduled runs some minutes late, and stops them after 60 days without any change in
the repository.

**Why.** The roadmap: "a power cut or Windows update can take every organization down", and it asks
for "an hourly health check that places and cancels a test order".

**Where.** `scripts/health-check.mjs`, `.github/workflows/health-check.yml`,
`apps/api/test/api/health-check.test.ts`.
