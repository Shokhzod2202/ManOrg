/** The store last shopped in, on this phone (a per-device convenience; the server has the list). */
const KEY = 'haydar.client.store';
/** Fired when the chosen store changes, or the basket changed (the top bar looks again). */
export const STORE_EVENT = 'haydar:store';
export const BAR_EVENT = 'haydar:bar';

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
  window.dispatchEvent(new CustomEvent(STORE_EVENT, { detail: id }));
}

/** Asks the top bar to count the basket and messages again. */
export function refreshBar(): void {
  window.dispatchEvent(new Event(BAR_EVENT));
}
