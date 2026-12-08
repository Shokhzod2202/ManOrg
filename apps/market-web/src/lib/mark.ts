/**
 * Marks English text kept in a list or map (menus, statuses, looks) for translation. It returns
 * the text unchanged; the screen passes it through t() when it shows it, so a language change
 * applies. A plain module, not a client one, so server code (the root layout's look script) can
 * load the lists too.
 */
export const mark = (text: string): string => text;
