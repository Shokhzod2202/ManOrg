/**
 * Decided 2026-12-18 (owner): HayPay signs in with the mobile number or the email, in one field.
 * Anything with an @ is an email (the ordinary sign-in); anything else is a mobile number.
 */
export function signInRequest(
  id: string,
  password: string,
):
  | { action: 'login'; body: { email: string; password: string } }
  | {
      action: 'phone-login';
      body: { phone: string; password: string };
    } {
  const v = id.trim();
  return v.includes('@')
    ? { action: 'login', body: { email: v, password } }
    : { action: 'phone-login', body: { phone: v, password } };
}
