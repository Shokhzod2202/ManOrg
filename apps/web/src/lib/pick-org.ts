type Org = { status: string; organization: { id: string; type: string } };

/**
 * Decided 2026-12-06 (owner): an account that runs a bakery and a store gets the store in the store
 * app, never in this app's old store view. Store-only accounts keep the old view until the store
 * app can confirm bakery deliveries, report a wrong one and add to an order.
 */
export function opensInStoreApp(
  type: string,
  memberships: readonly { status: string; organization: { type: string } }[] | undefined,
): boolean {
  if (type === 'distributor') return true;
  if (type !== 'contractor') return false;
  return (memberships ?? []).some(
    (m) => m.status === 'active' && m.organization.type === 'provider',
  );
}

/**
 * The organization the Bakery app opens. Decided 2026-12-06 (owner): what a link asked for (?org=),
 * then what was picked on this page, then the organization opened last, then this browser's.
 *
 * Decided 2026-12-29 (issue 140): only a link or a pick leads to the store app. The organization
 * opened last could be a store, and a person who runs both was then sent away from the Bakery app
 * every time they signed in to it. The store app opens by itself only when nothing opens here.
 */
export function pickOrganization<T extends Org>(
  active: readonly T[],
  want: {
    asked: string | null;
    picked: string | null;
    last: string | null;
    browser: string | null;
  },
): T | undefined {
  const find = (from: readonly T[], id: string | null) =>
    id ? from.find((m) => m.organization.id === id) : undefined;
  const here = active.filter((m) => !opensInStoreApp(m.organization.type, active));
  return (
    find(active, want.asked) ??
    find(active, want.picked) ??
    find(here, want.last) ??
    find(here, want.browser) ??
    here[0] ??
    find(active, want.last) ??
    active[0]
  );
}
