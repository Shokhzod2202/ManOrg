import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { scanProblem } from './scan-result';

const notFound = new ApiError(404, 'NOT_FOUND', 'Product not found.');
const noPrice = new ApiError(
  422,
  'NO_PRICE',
  'This item has no price in the app. Ask staff for it.',
);

describe('what a scan that was not added says (decided 2026-12-12)', () => {
  it('names the barcode when the store has no item with it', () => {
    expect(scanProblem(notFound, null, '0711844120013')).toBe(
      'Barcode 0711844120013 is not in this store’s list. Pay for this item at the counter.',
    );
    expect(scanProblem(notFound)).toContain('not in this store’s list');
  });

  it('names an item the phone knew that the store no longer sells in the app', () => {
    expect(scanProblem(notFound, { name: 'Apples' }, '711844120013')).toBe(
      'Apples is no longer sold in the app here. Pay for it at the counter.',
    );
  });

  it('says an item has no price, by name when it is known', () => {
    expect(scanProblem(noPrice, { name: 'Figs' })).toBe(
      'Figs has no price in the app yet. Pay for it at the counter.',
    );
    expect(scanProblem(noPrice)).toBe(
      'This item has no price in the app yet. Pay for it at the counter.',
    );
  });

  it('never says "not in the list" or "no price" when the server gave no answer', () => {
    for (const e of [
      new ApiError(0, 'NETWORK', 'No connection'),
      new ApiError(502, 'ERROR', 'Bad gateway'),
      new ApiError(404, 'ERROR', 'Something went wrong. Try again.'), // a 404 page, not the API
      new ApiError(429, 'RATE_LIMITED', 'Too many requests'),
      new TypeError('Failed to fetch'),
    ]) {
      const text = scanProblem(e, { name: 'Apples' }, '711844120013');
      expect(text).not.toContain('counter');
    }
  });

  it('passes on any other refusal as the server wrote it', () => {
    const e = new ApiError(400, 'VALIDATION_FAILED', 'Scan the next pack instead.');
    expect(scanProblem(e)).toBe('Scan the next pack instead.');
    expect(scanProblem(new ApiError(404, 'NOT_FOUND', 'Store not found.'))).toBe(
      'Store not found.',
    );
  });
});
