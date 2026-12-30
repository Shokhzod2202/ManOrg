import { type Capability } from '../permissions/permissions';

/**
 * Store platform M5 (decided 2026-12-04): an organization's own AI connects with an API key, and
 * the owner can narrow the key to areas of the app. A key with no scopes keeps working everywhere
 * its access allows (keys made before scopes existed). The permission matrix still applies on top.
 */
export const AGENT_SCOPES = [
  'catalog',
  'inventory',
  'orders',
  'finance',
  'staff',
  'tasks',
  'manuals',
  'expenses',
] as const;
export type AgentScope = (typeof AGENT_SCOPES)[number];

const PREFIXES: Record<AgentScope, string[]> = {
  catalog: ['market.products.', 'market.tiers.', 'market.catalog.', 'market.profile.', 'products.'],
  inventory: ['market.stock.', 'market.sales.'],
  orders: ['orders.', 'deliveries.', 'market.customSuppliers.'],
  finance: [
    'finance.',
    'invoices.',
    'payments.',
    'settlement.',
    'prices.',
    // Decided 2026-12-29 (owner, issue 167): what a store owes, pays and is invoiced is money,
    // also at a Manual supplier; the rest of that supplier is under orders.
    'market.customSuppliers.money',
    'market.taxInvoices.',
  ],
  staff: ['shifts.', 'punch.', 'hours.', 'members.', 'applications.', 'teams.', 'output.'],
  tasks: ['tasks.'],
  manuals: ['market.manuals.', 'recipes.'],
  expenses: ['market.expenses.', 'ingredients.'],
};

/** The area a capability is in: the longest prefix decides, so money is never read through orders. */
function areaOf(capability: Capability): AgentScope | null {
  const [best] = AGENT_SCOPES.flatMap((s) => PREFIXES[s].map((p) => [p, s] as const))
    .filter(([p]) => capability.startsWith(p))
    .sort(([a], [b]) => b.length - a.length);
  return best?.[1] ?? null;
}

/** Whether a key limited to `scopes` may use a route that needs `capability`. */
export function scopeAllows(
  scopes: readonly string[],
  capability: Capability | undefined,
): boolean {
  if (!scopes.length) return true;
  // Routes that name no capability decide inside the service; scoped keys stay out of them.
  if (!capability) return false;
  const area = areaOf(capability);
  return area !== null && scopes.includes(area);
}
