const JOIN =
  /^\/join\?org=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(&invite=[A-Za-z0-9_-]{16,64})?$/i;

/**
 * Decided 2026-12-07: sign-up and sign-in can send the person back to a join link afterwards
 * (?next=). Only this app's connect page, a public catalog page (decided 2026-12-10) and (decided 2026-12-08) the AI app consent screen are
 * allowed, so the parameter cannot send anyone to another site.
 */
export function safeNext(value: string | null | undefined): string | null {
  if (!value) return null;
  // Decided 2026-12-10 (CAT-5): a public catalog page, /c/<token>, with its basket kept.
  if (/^\/c\/[A-Za-z0-9_-]{16,64}(\?order=1)?$/.test(value)) return value;
  // Decided 2026-12-12 (owner): the staff invite link, /join?org=<id>, so a new person comes back
  // to it after signing up or in. Without this the link's code was dropped on the way.
  if (isJoinPath(value)) return value;
  return /^\/(connect|oauth\/authorize)\?[A-Za-z0-9_\-=&%.+*]*$/.test(value) ? value : null;
}

/** `?next=` for a link to sign-up or sign-in, or nothing. */
export function nextQuery(next: string | null, first: '?' | '&' = '?'): string {
  return next ? `${first}next=${encodeURIComponent(next)}` : '';
}

/**
 * The staff invite link's page for one organization (the Staff page shares it), or, with the code
 * from an emailed invite (decided 2026-12-12), that invite's page.
 */
export function joinPath(organizationId: string, invite?: string | null): string {
  return `/join?org=${organizationId}${invite ? `&invite=${invite}` : ''}`;
}

/** True for a staff invite link's page, as joinPath makes it. */
export function isJoinPath(value: string | null | undefined): value is string {
  return Boolean(value && JOIN.test(value));
}
