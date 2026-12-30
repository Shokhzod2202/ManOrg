import { describe, expect, it } from 'vitest';
import { missingFields } from './ingredient-form';

describe('what an ingredient still needs (issue 145)', () => {
  it('names each empty required field, in the form’s order', () => {
    expect(missingFields({ name: ' ', sourceIds: [], packQuantity: 0 })).toEqual([
      'Name',
      'Where it is bought',
      'Pack size',
    ]);
    expect(missingFields({ name: 'Flour', sourceIds: [], packQuantity: 1 })).toEqual([
      'Where it is bought',
    ]);
  });

  it('needs nothing more once they are filled', () => {
    expect(missingFields({ name: 'Flour', sourceIds: ['s1'], packQuantity: 20 })).toEqual([]);
  });
});
