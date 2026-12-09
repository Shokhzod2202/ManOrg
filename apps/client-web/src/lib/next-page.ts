/**
 * Where to go after signing in. Only a path inside this app is accepted, so a crafted link cannot
 * send someone to another site.
 */
export function safeNext(v: string | null | undefined): string | null {
  if (!v || !v.startsWith('/') || v.startsWith('//') || v.includes('\\')) return null;
  return v;
}

export const nextQuery = (next: string | null): string =>
  next ? `?next=${encodeURIComponent(next)}` : '';
