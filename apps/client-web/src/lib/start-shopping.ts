/**
 * Decided 2026-12-10 (owner): a store or bakery account shops with its own email and password.
 * The mobile number typed on Create account is kept for this tab only, so the sign-in page can
 * offer it when the account starts shopping.
 */
const KEY = 'haydar.client.startPhone';

export function rememberPhone(phone: string): void {
  try {
    window.sessionStorage.setItem(KEY, phone);
  } catch {
    // Storage blocked: the person types the number again.
  }
}

export function rememberedPhone(): string {
  try {
    return window.sessionStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

export function forgetPhone(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Nothing kept.
  }
}
