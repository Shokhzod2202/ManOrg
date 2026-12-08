import { mark, t } from '../lib/i18n';

/** Areas of the app an AI key or connection may be limited to (API: src/agents/scopes.ts). */
export const AREAS: [string, string][] = [
  ['catalog', mark('Products, prices and suppliers')],
  ['inventory', mark('Stock')],
  ['orders', mark('Orders and deliveries')],
  ['finance', mark('Payments and reports')],
  ['staff', mark('Staff and shifts')],
  ['tasks', mark('Tasks')],
  ['manuals', mark('Operation manuals')],
  ['expenses', mark('Expenses')],
];

/** The area's name in the chosen language. */
export const areaLabel = (a: string) => t(AREAS.find(([k]) => k === a)?.[1] ?? a);
