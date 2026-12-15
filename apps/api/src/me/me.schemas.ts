import { z } from 'zod';
import { email, password, personName } from '../auth/auth.schemas';

/** ACC-8: name and credentials can change; role cannot (unknown keys are rejected). */
export const updateMeSchema = z
  .strictObject({
    name: personName.optional(),
    email: email.optional(),
    password: password.optional(),
    currentPassword: z.string().min(1).max(200).optional(),
    locale: z.enum(['en', 'ko', 'uz', 'ru']).optional(),
    /** Choices that stay until the person changes them (decided 2026-11-13). */
    preferences: z
      .strictObject({
        ordersView: z.enum(['list', 'matrix', 'products']).optional(),
        /** Spec section 9: the employee can turn the arrival prompt off. */
        arrivalPrompt: z.boolean().optional(),
        /** Decided 2026-11-30: how product lists are sorted. */
        productSort: z.enum(['custom', 'name', 'type']).optional(),
        /** Decided 2026-11-28: show or hide planned shifts on the Shifts page. */
        showShiftPlan: z.boolean().optional(),
        /** Decided 2026-12-10: smart defaults (learned choices and usual orders), on by default. */
        smartDefaults: z.boolean().optional(),
      })
      .optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Send at least one field.');
// Changing the email or password needs the current password when the account has one; an account
// made through Telegram adds its first email and password without one (checked in MeService).

export type UpdateMeInput = z.infer<typeof updateMeSchema>;

/**
 * Decided 2026-12-06 (owner): the organization opened last, in the Bakery app or the store app,
 * opens again after sign-in in either app. Kept on the account, so both apps (on different web
 * addresses) agree.
 */
export const lastOrganizationSchema = z.strictObject({ organizationId: z.uuid() });
export type LastOrganizationInput = z.infer<typeof lastOrganizationSchema>;

/**
 * Decided 2026-12-07 (owner): each person keeps their own order of the suppliers they buy from,
 * per store, on the Distributors page. Suppliers not listed follow, by name.
 */
export const supplierOrderSchema = z.strictObject({
  organizationId: z.uuid(),
  supplierIds: z.array(z.uuid()).max(200),
});
export type SupplierOrderInput = z.infer<typeof supplierOrderSchema>;
