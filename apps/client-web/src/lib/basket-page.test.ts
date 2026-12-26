import { describe, expect, it } from 'vitest';
import { readStore } from './basket-page';

describe('basket screen store reads (live QA: crash with no store selected)', () => {
  it('no store selected means no store requests', async () => {
    const asked: string[] = [];
    const read = async <T>(path: string): Promise<T> => {
      asked.push(path);
      return {} as T;
    };

    await expect(readStore('', '/basket', read)).resolves.toBeNull();
    await expect(readStore('', '', read)).resolves.toBeNull();
    expect(asked).toEqual([]);

    await readStore('store-1', '/basket', read);
    await readStore('store-1', '', read);
    expect(asked).toEqual(['/client/stores/store-1/basket', '/client/stores/store-1']);
  });
});
