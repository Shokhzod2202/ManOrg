/** The store last shopped in, on this phone (a per-device convenience; the server has the list). */
const KEY = 'haydar.client.store';

export function lastStore(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function rememberStore(id: string): void {
  try {
    window.localStorage.setItem(KEY, id);
  } catch {
    // Private mode: the choice lasts for this page only.
  }
}
