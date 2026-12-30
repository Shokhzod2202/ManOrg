import { screenFor } from '../src/lib/links';

/** Store posters and shared links (https://…/client/…) open the same place in the app. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return screenFor(path);
}
