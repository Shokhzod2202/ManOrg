/** The organization every call acts in. Kept outside React, so the server client can ask for it. */
let current: string | null = null;
export const orgId = (): string | null => current;
export const setOrgId = (id: string | null): void => void (current = id);
