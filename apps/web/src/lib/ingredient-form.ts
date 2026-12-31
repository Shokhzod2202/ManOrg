import type { Schemas } from '@manorg/contracts';

/** Issue 145: the fields an ingredient cannot be saved without, by label, in the form's order. */
export function missingFields(f: {
  name: string;
  sourceIds: string[];
  packQuantity: number;
}): string[] {
  return [
    ...(f.name.trim() ? [] : ['Name']),
    ...(f.sourceIds.length ? [] : ['Where it is bought']),
    ...(f.packQuantity > 0 ? [] : ['Pack size']),
  ];
}

export interface IngredientForm {
  name: string;
  sourceIds: string[];
  packQuantity: number;
  packUnit: string;
  /** '' for no fixed day. */
  weekday: string;
  time: string;
  /** '' to leave the price as it is. */
  price: string;
  waste: string;
}
type Ingredient = Schemas['Ingredient'];

export const PACK_UNITS = ['g', 'kg', 'pc', 'L', 'mL'];

export const ingredientForm = (ing: Ingredient): IngredientForm => ({
  name: ing.name,
  sourceIds: ing.sources.map((s) => s.id),
  packQuantity: ing.packQuantity,
  packUnit: ing.packUnit,
  weekday: ing.orderSchedule ? String(ing.orderSchedule.weekday) : '',
  time: ing.orderSchedule?.time ?? '18:00',
  price: ing.packPrice != null ? String(ing.packPrice) : '',
  waste: ing.wasteQuantity ? String(ing.wasteQuantity) : '',
});

const details = (f: IngredientForm) => ({
  name: f.name.trim(),
  sourceIds: f.sourceIds,
  packQuantity: f.packQuantity,
  packUnit: f.packUnit,
  wasteQuantity: f.waste.trim() === '' ? 0 : Number(f.waste),
  orderSchedule: f.weekday === '' ? null : { weekday: Number(f.weekday), time: f.time },
});
const priceOf = (f: IngredientForm) =>
  f.price.trim() === '' ? null : Math.max(0, Math.round(Number(f.price)));

/** Only what changed: the details, the price (from now on) and who orders it; null for the rest. */
export function ingredientChanges(ing: Ingredient, f: IngredientForm, people: string[]) {
  const next = details(f);
  const price = priceOf(f);
  const before = ing.responsibleEmployees.map((p) => p.id);
  const same = JSON.stringify(next) === JSON.stringify(details(ingredientForm(ing)));
  return {
    details: same ? null : next,
    price: price !== null && price !== ing.packPrice ? price : null,
    people:
      before.length !== people.length || people.some((id) => !before.includes(id)) ? people : null,
  };
}

export const newIngredient = (f: IngredientForm) => ({ ...details(f), packPrice: priceOf(f) ?? 0 });
