-- Decided 2026-12-18 (owner): HayPay clients sign in with their mobile number and password, and
-- email is optional at sign-up. Before sign-in nobody is known, so the API sets app.phone_sign_in
-- to the one number typed, inside that transaction only, and may read just that profile row to
-- find whose password to check. Additive only: a new read policy, nothing changed or removed.
CREATE POLICY client_profile_phone_sign_in ON "client_profiles" FOR SELECT
  USING (phone = NULLIF(current_setting('app.phone_sign_in', true), ''));
