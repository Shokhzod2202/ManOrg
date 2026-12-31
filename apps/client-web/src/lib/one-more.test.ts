import { describe, expect, it } from 'vitest';
import { hasPlus, MOST_OF_ONE, oneMore } from './one-more';

const line = (id: string, quantity: number, scaleLabel: string | null = null) => ({
  id,
  quantity,
  scaleLabel,
});

describe('one more of a scanned item', () => {
  it('counts up from what the basket holds now', () => {
    expect(oneMore([line('a', 1), line('b', 2)], 'b')).toBe(3);
  });

  it('is never offered for a weighed pack', () => {
    expect(hasPlus(line('w', 1, '2000070119006'))).toBe(false);
    expect(oneMore([line('w', 1, '2000070119006')], 'w')).toBeNull();
  });

  it('stops at the most a line can hold, and when the item was taken out meanwhile', () => {
    expect(oneMore([line('a', MOST_OF_ONE)], 'a')).toBeNull();
    expect(oneMore([], 'a')).toBeNull();
  });
});
