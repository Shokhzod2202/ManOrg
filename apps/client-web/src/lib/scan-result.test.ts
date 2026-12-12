import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { scanProblem } from './scan-result';

describe('what a failed scan says (decided 2026-12-12)', () => {
  it('says "not sold" only when the server found no product with that barcode', () => {
    const p = scanProblem(new ApiError(404, 'NOT_FOUND', 'Product not found.'));
    expect(p).toEqual({ text: expect.stringContaining('counter'), retry: false });
  });

  it('offers Try again when the item could not be checked', () => {
    for (const e of [
      new ApiError(0, 'NETWORK', 'No connection'),
      new ApiError(502, 'ERROR', 'Bad gateway'),
      new ApiError(404, 'ERROR', 'Something went wrong. Try again.'), // a 404 page, not the API
      new ApiError(404, 'NOT_FOUND', 'Store not found.'),
      new ApiError(429, 'RATE_LIMITED', 'Too many requests'),
      new TypeError('Failed to fetch'),
    ]) {
      const p = scanProblem(e);
      expect(p.retry).toBe(true);
      expect(p.text).not.toContain('counter');
    }
  });

  it('passes on a refusal with a reason, with no Try again', () => {
    const p = scanProblem(
      new ApiError(422, 'NO_PRICE', 'This item has no price in the app. Ask staff for it.'),
    );
    expect(p).toEqual({
      text: 'This item has no price in the app. Ask staff for it.',
      retry: false,
    });
  });
});
