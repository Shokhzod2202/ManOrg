/** Areas of the app an AI key or connection may be limited to (API: src/agents/scopes.ts). */
export const AREAS: [string, string][] = [
  ['catalog', 'Products, prices and suppliers'],
  ['inventory', 'Stock'],
  ['orders', 'Orders and deliveries'],
  ['finance', 'Payments and reports'],
  ['staff', 'Staff and shifts'],
  ['tasks', 'Tasks'],
  ['manuals', 'Operation manuals'],
  ['expenses', 'Expenses'],
];

export const areaLabel = (a: string) => AREAS.find(([k]) => k === a)?.[1] ?? a;
