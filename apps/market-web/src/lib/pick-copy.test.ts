import { describe, expect, it } from 'vitest';
import { pickCopy } from './pick-copy';

const items = [
  { code: '10040', barcode: '8690000000017', name: 'Baktat Hot Pepper Pickle', quantity: 12 },
  { code: '80015', barcode: null, name: 'Ergül Hazelnut Cream', quantity: 24 },
  { code: null, barcode: '8690000000031', name: 'Nurly Baby Dill Pickles', quantity: 5 },
];
const row = (i: (typeof items)[number]) => `${i.code ?? '-'}\t${i.name}\t${i.quantity}`;

describe('copying the pick list (decided 2026-12-11, owner)', () => {
  it('by product code: one "code - amount" line per item, in units', () => {
    expect(pickCopy(items, 'code', row)).toEqual({
      text: '10040 - 12\n80015 - 24',
      missing: ['Nurly Baby Dill Pickles'],
    });
  });

  it('by barcode: leaves out and names items with no unit barcode', () => {
    expect(pickCopy(items, 'barcode', row)).toEqual({
      text: '8690000000017 - 12\n8690000000031 - 5',
      missing: ['Ergül Hazelnut Cream'],
    });
  });

  it('full copy: the table as it is shown, nothing left out', () => {
    expect(pickCopy(items, 'full', row)).toEqual({
      text: '10040\tBaktat Hot Pepper Pickle\t12\n80015\tErgül Hazelnut Cream\t24\n-\tNurly Baby Dill Pickles\t5',
      missing: [],
    });
  });

  it('treats a blank code as no code', () => {
    expect(pickCopy([{ ...items[0]!, code: '  ' }], 'code', row)).toEqual({
      text: '',
      missing: ['Baktat Hot Pepper Pickle'],
    });
  });
});
