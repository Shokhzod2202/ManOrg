import { type IngredientOrder, RECENT_MS } from './producer-today';

/** The latest checked ones that stay listed. */
const DONE_SHOWN = 30;
/** As the API: "Remind again" once an hour, counted from the order or the last reminder. */
const REMIND_EVERY_MS = 60 * 60 * 1000;

/** When "Remind again" works next; null when it works now. */
export function remindFrom(
  o: Pick<IngredientOrder, 'remindedAt' | 'createdAt'>,
  now = Date.now(),
): Date | null {
  const next = new Date(o.remindedAt ?? o.createdAt).getTime() + REMIND_EVERY_MS;
  return next > now ? new Date(next) : null;
}

/**
 * Decided 2026-12-03: three steps (ING-5, ING-6): to buy, by where it is bought; bought, to be
 * checked on arrival; and the latest checked ones. Decided 2026-12-16: for the people who use
 * them, what arrived in the last 3 days is apart from what came earlier.
 */
export function ingredientBoard(items: IngredientOrder[], now = Date.now()) {
  const toBuy = items.filter((o) => o.status === 'requested');
  const checked = items.filter((o) => o.status === 'checked').slice(0, DONE_SHOWN);
  const recent = (o: IngredientOrder) =>
    !!o.checkedAt && Date.parse(o.checkedAt) >= now - RECENT_MS;
  const shops = [...new Set(toBuy.map((o) => o.ingredient.source))]
    .sort((a, b) => a.localeCompare(b))
    .map((shop) => {
      const list = toBuy.filter((o) => o.ingredient.source === shop);
      const priced = list.filter((o) => o.packPrice != null);
      return {
        shop,
        list,
        /** About what the priced ones cost; null when none has a price (or it is not shown). */
        cost: priced.length
          ? priced.reduce((n, o) => n + (o.packPrice ?? 0) * o.quantity, 0)
          : null,
      };
    });
  return {
    toBuy,
    shops,
    bought: items.filter((o) => o.status === 'fulfilled'),
    checked,
    arrived: checked.filter(recent),
    earlier: checked.filter((o) => !recent(o)),
  };
}
