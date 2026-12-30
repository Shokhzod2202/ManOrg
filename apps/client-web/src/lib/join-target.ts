/** The store and token in a join link or QR poster (full address, path, or with /client). */
export function joinTarget(text: string): { storeId: string; token: string } | null {
  const m = /\/join\/([0-9a-fA-F-]{36})\/([A-Za-z0-9_-]+)/.exec(text.trim());
  return m ? { storeId: m[1]!, token: m[2]! } : null;
}
