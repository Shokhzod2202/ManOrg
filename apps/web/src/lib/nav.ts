export type Actor = 'employee' | 'org_admin' | 'contractor_admin';

export interface NavItem {
  href: string;
  label: string;
  icon: string;
}

/** Menus follow what each role may use (spec section 2); the server still checks every call. */
export function navFor(actor: Actor | null, provider = true): NavItem[] {
  if (actor === 'org_admin')
    return [
      // Decided 2026-11-30: Today first for every admin; the app opens on it.
      { href: '/app', label: 'Today', icon: 'home' },
      { href: '/app/orders', label: 'Orders', icon: 'orders' },
      { href: '/app/deliveries', label: 'Deliveries', icon: 'deliveries' },
      { href: '/app/shifts', label: 'Shifts', icon: 'shifts' },
      // Decided 2026-12-03: ingredient orders have their own page, first in More on phones.
      { href: '/app/ingredient-orders', label: 'Ingredient orders', icon: 'ingredients' },
      // Decided 2026-11-30: worked hours and advances; first in More on phones.
      { href: '/app/hours', label: 'Work hours', icon: 'clock' },
      { href: '/app/output', label: 'Output', icon: 'output' },
      { href: '/app/tasks', label: 'Tasks', icon: 'tasks' },
      { href: '/app/products', label: 'Products', icon: 'products' },
      // Decided 2026-11-30: recipes for products, and cooking from them.
      { href: '/app/recipes', label: 'Recipes', icon: 'recipe' },
      { href: '/app/ingredients', label: 'Ingredients', icon: 'ingredients' },
      { href: '/app/people', label: 'People and teams', icon: 'people' },
      { href: '/app/finance', label: 'Finance', icon: 'money' },
      { href: '/app/bot', label: 'Bot', icon: 'bot' },
      // Decided 2026-12-10 (owner, ORG-1, SET-1): Settings is the gear on More and the sidebar.
      { href: '/app/organization', label: 'Organization management', icon: 'settings' },
      { href: '/wall', label: 'Wall screen', icon: 'wall' },
    ];
  if (actor === 'employee')
    return [
      { href: '/app', label: 'Home', icon: 'home' },
      // A contractor's employees see no orders (decided 2026-11-29).
      ...(provider ? [{ href: '/app/orders', label: 'Orders', icon: 'orders' }] : []),
      // Decided 2026-12-06: a store's employees get no bakery production (output, recipes,
      // ingredients); the server refuses those too.
      ...(provider ? [{ href: '/app/output', label: 'Output', icon: 'output' }] : []),
      { href: '/app/shifts', label: 'Shifts', icon: 'shifts' },
      { href: '/app/hours', label: 'Work hours', icon: 'clock' },
      // Decided 2026-11-28: their own output, day by day.
      ...(provider ? [{ href: '/app/output-history', label: 'Output history', icon: 'list' }] : []),
      { href: '/app/tasks', label: 'Tasks', icon: 'tasks' },
      // Decided 2026-12-03: the ingredients they asked for, apart from tasks.
      ...(provider
        ? [
            { href: '/app/ingredient-orders', label: 'Ingredient orders', icon: 'ingredients' },
            { href: '/app/recipes', label: 'Recipes', icon: 'recipe' },
            { href: '/app/ingredients', label: 'Ingredients', icon: 'ingredients' },
          ]
        : []),
      // Decided 2026-12-10 (owner, SET-1): Settings is the gear on More and the sidebar.
      // Decided 2026-12-11 (owner): employees open Organization management to join or leave.
      { href: '/app/organization', label: 'Organization management', icon: 'settings' },
    ];
  if (actor === 'contractor_admin')
    return [
      // Decided 2026-11-30: Today first, as for a bakery admin; the app opens on it.
      { href: '/app', label: 'Today', icon: 'home' },
      { href: '/app/orders', label: 'Orders', icon: 'orders' },
      { href: '/app/orders/new', label: 'New order', icon: 'products' },
      { href: '/app/deliveries', label: 'Deliveries', icon: 'deliveries' },
      // Decided 2026-11-29: contractors run their own staff. Decided 2026-12-06: a store gets no
      // bakery production (ingredient orders, output, products, recipes, ingredients); its stock,
      // distributors and expenses are in the store app (store.haydar.store).
      { href: '/app/shifts', label: 'Shifts', icon: 'shifts' },
      { href: '/app/hours', label: 'Work hours', icon: 'clock' },
      { href: '/app/tasks', label: 'Tasks', icon: 'tasks' },
      { href: '/app/people', label: 'People and teams', icon: 'people' },
      { href: '/app/finance', label: 'Finance', icon: 'money' },
      // Decided 2026-12-10 (owner, ORG-1, SET-1): Settings is the gear on More and the sidebar.
      { href: '/app/organization', label: 'Organization management', icon: 'settings' },
    ];
  return [];
}
