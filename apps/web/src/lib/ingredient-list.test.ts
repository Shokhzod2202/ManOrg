import type { Schemas } from '@manorg/contracts';
import { describe, expect, it } from 'vitest';
import { ingredientChanges, ingredientForm, newIngredient } from './ingredient-form';
import { filterChoices, filterIngredients, sortIngredients } from './ingredient-list';

const ing = (name: string, over: Partial<Schemas['Ingredient']> = {}) =>
  ({
    id: name,
    name,
    sources: [{ id: 'm', name: 'Market', color: '#16a34a' }],
    orderSchedule: null,
    packQuantity: 20,
    packUnit: 'kg',
    wasteQuantity: 0,
    packPrice: null,
    responsibleEmployees: [],
    dueToday: false,
    ...over,
  }) as unknown as Schemas['Ingredient'];
const all = [
  ing('Salt', { responsibleEmployees: [{ id: 'o', name: 'Otabek' }] }),
  ing('Flour', { orderSchedule: { weekday: 1, time: '18:00' }, packPrice: 9000 }),
  ing('Milk', {
    sources: [{ id: 'h', name: 'Halal Mart', color: '#2563eb' }],
    orderSchedule: { weekday: 3, time: '10:00' },
    dueToday: true,
    packPrice: 3000,
  }),
];
const names = (l: { name: string }[]) => l.map((i) => i.name);

describe('the list of ingredients', () => {
  it('sorts by what is due, by order day from today and by price', () => {
    expect(names(sortIngredients(all, 'due', 3))).toEqual(['Milk', 'Flour', 'Salt']);
    expect(names(sortIngredients(all, 'day', 4))).toEqual(['Flour', 'Milk', 'Salt']);
    expect(names(sortIngredients(all, 'price', 3))).toEqual(['Flour', 'Milk', 'Salt']);
    expect(names(sortIngredients(all, 'place', 3))).toEqual(['Milk', 'Flour', 'Salt']);
  });

  it('finds by name or place, and filters by place, person and day', () => {
    const f = { q: '', places: [] as string[], who: '', day: '' };
    const by = (over: Partial<typeof f>) => names(filterIngredients(all, { ...f, ...over }, 'o'));
    expect(by({ q: 'halal' })).toEqual(['Milk']);
    expect(by({ places: ['m'] })).toEqual(['Salt', 'Flour']);
    expect(by({ who: 'me' })).toEqual(['Salt']);
    expect(by({ who: 'none', day: 'today' })).toEqual(['Milk']);
    expect(by({ day: 'none' })).toEqual(['Salt']);
    expect(by({ day: '1' })).toEqual(['Flour']);
    expect(names(filterChoices(all).places)).toEqual(['Halal Mart', 'Market']);
  });
});

describe('saving an ingredient', () => {
  const flour = all[1]!;
  it('sends only what changed', () => {
    const f = ingredientForm(flour);
    expect(ingredientChanges(flour, f, [])).toEqual({ details: null, price: null, people: null });
    expect(ingredientChanges(flour, { ...f, price: '9500' }, ['o'])).toEqual({
      details: null,
      price: 9500,
      people: ['o'],
    });
    expect(ingredientChanges(flour, { ...f, waste: '4', weekday: '' }, []).details).toMatchObject({
      wasteQuantity: 4,
      orderSchedule: null,
    });
  });

  it('leaves the price alone when it is empty', () => {
    const f = { ...ingredientForm(flour), price: '' };
    expect(ingredientChanges(flour, f, []).price).toBeNull();
    expect(newIngredient(f).packPrice).toBe(0);
  });
});
