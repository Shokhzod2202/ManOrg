import type { Schemas } from '@manorg/contracts';
import { mark } from './mark';

export type ProducerDay = Schemas['TodayDashboard'];
export type EmployeeDay = Schemas['EmployeeHome'];
export type IngredientOrder = Schemas['IngredientOrder'];

export interface WaitingTile {
  n: number;
  label: string;
  href: string;
  /** A red mark: how many of them wait to be bought (decided 2026-12-03). */
  alert?: number;
}

/** What waits for an admin, as tiles that open the page where it is answered. */
export function waitingTiles(w: ProducerDay['waiting'], provider: boolean): WaitingTile[] {
  const people = [
    { n: w.applications ?? 0, label: mark('Applications'), href: '/app/people' },
    { n: w.punchChangeRequests ?? 0, label: mark('Punch change requests'), href: '/app/shifts' },
  ];
  // Decided 2026-12-06: a store has no ingredient orders; they are bakery production.
  if (!provider) return people;
  return [
    ...people,
    { n: w.orderChangeRequests ?? 0, label: mark('Order changes'), href: '/app/orders' },
    {
      n: w.deliveryChangeRequests ?? 0,
      label: mark('Delivery changes'),
      // Decided 2026-11-29: opens the delivery waiting for an answer, on its own day.
      href: '/app/deliveries?changes=1',
    },
    {
      n: w.ingredientOrders ?? 0,
      label: mark('Ingredient orders'),
      href: '/app/ingredient-orders',
      alert: w.ingredientOrdersToBuy ?? 0,
    },
  ];
}

/** How a producer's delivery stands, and the colour of its mark. */
export const DELIVERY_STAGE: Record<string, [label: string, tone: 'grey' | 'ok' | 'warn']> = {
  not_started: [mark('Not started'), 'grey'],
  draft: [mark('Draft'), 'grey'],
  completed: [mark('Waiting for store'), 'grey'],
  confirmed: [mark('Confirmed'), 'ok'],
  change_requested: [mark('Change requested'), 'warn'],
};

/** What counts as "just arrived" on Home. */
export const RECENT_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Decided 2026-12-16 (owner): bakery employees see what arrived and can be used now, what was
 * bought and is on its way, and how many are asked for and not bought yet.
 */
export function ingredientsNow(items: IngredientOrder[], now: number) {
  const since = now - RECENT_MS;
  return {
    arrived: items
      .filter((o) => o.status === 'checked' && o.checkedAt && Date.parse(o.checkedAt) >= since)
      .sort((a, b) => Date.parse(b.checkedAt ?? '') - Date.parse(a.checkedAt ?? '')),
    onTheWay: items.filter((o) => o.status === 'fulfilled'),
    toBuy: items.filter((o) => o.status === 'requested').length,
  };
}
