/** Reads one path. Same shape as `get` in `./api`, so the screen passes it in. */
export type ReadPath = <T>(path: string) => Promise<T>;

/**
 * Reads a store's path (`''` for the store page, `'/basket'` for the basket). With no store
 * chosen, nothing is requested and the result is null: a request like `/client/stores//basket`
 * is malformed and the server answers it with an error (live QA, the basket crashed for a client
 * who had not joined a store yet).
 */
export function readStore<T>(storeId: string, rest: string, read: ReadPath): Promise<T | null> {
  if (!storeId) return Promise.resolve(null);
  return read<T>(`/client/stores/${storeId}${rest}`);
}
