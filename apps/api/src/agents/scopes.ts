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
  finance: ['finance.', 'invoices.', 'payments.', 'settlement.', 'prices.'],
  staff: ['shifts.', 'punch.', 'hours.', 'members.', 'applications.', 'teams.', 'output.'],
  tasks: ['tasks.'],
  manuals: ['market.manuals.', 'recipes.'],
  expenses: ['market.expenses.', 'ingredients.'],
};

/** Whether a key limited to `scopes` may use a route that needs `capability`. */
export function scopeAllows(
  scopes: readonly string[],
  capability: Capability | undefined,
): boolean {
  if (!scopes.length) return true;
  // Routes that name no capability decide inside the service; scoped keys stay out of them.
  if (!capability) return false;
  return scopes.some((s) =>
    (PREFIXES[s as AgentScope] ?? []).some((p) => capability.startsWith(p)),
  );
}
