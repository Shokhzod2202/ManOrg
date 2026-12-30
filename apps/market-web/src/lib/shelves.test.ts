import { describe, expect, it } from 'vitest';
import { settle } from './barcode';
import { labelShelf, labelsFor, labelText, shelfName } from './shelves';

describe('shelf labels', () => {
  it('a label is a shelf, a barcode is not', () => {
    expect(labelShelf(labelText('B12'))).toBe('B12');
    expect(labelShelf('shelf:a1')).toBe('A1');
    for (const other of ['8801234567890', 'A1', 'SHELF:', 'SHELF:A0', 'https://haydar.store'])
      expect(labelShelf(other)).toBeNull();
  });
  it('the camera hands the label over as it is', () => {
    expect(settle(labelText('A1'), 'QRCode')).toBe('SHELF:A1');
  });
  it('takes a typed name in any form', () => {
    expect(shelfName(' a 1')).toBe('A1');
    expect(shelfName('aisle 3')).toBeNull();
  });
  it('rows of labels to print', () => {
    expect(labelsFor(2, 3)).toEqual(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']);
    expect(labelsFor(99, 99)).toHaveLength(780);
  });
});
