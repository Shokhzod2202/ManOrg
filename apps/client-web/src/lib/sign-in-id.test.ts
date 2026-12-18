import { describe, expect, it } from 'vitest';
import { signInRequest } from './sign-in-id';

describe('sign in with the mobile number or the email (decided 2026-12-18)', () => {
  it('sends an email to the ordinary sign-in', () => {
    expect(signInRequest('  dina@example.com ', 'pw')).toEqual({
      action: 'login',
      body: { email: 'dina@example.com', password: 'pw' },
    });
  });

  it('sends anything else as a mobile number, in the form typed', () => {
    for (const phone of ['010-1234-5678', '01012345678', '+82 10 1234 5678']) {
      expect(signInRequest(phone, 'pw')).toEqual({
        action: 'phone-login',
        body: { phone, password: 'pw' },
      });
    }
  });
});
