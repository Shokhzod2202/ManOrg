import { z } from 'zod';
import { hhmm } from '../common/time';

const name = z.string().trim().min(1, 'Enter a name.').max(120, 'Use at most 120 characters.');
const source = z.string().trim().min(1, 'Enter where it is bought.').max(200);
const packUnit = z.enum(['g', 'kg', 'pc', 'L', 'mL']);
const packQuantity = z.number().positive('Must be more than 0.').max(1_000_000).multipleOf(0.001);
/**
 * Decided 2026-11-28: how much of one pack is thrown away (peel, trimmings), in the pack unit;
 * must be less than the pack.
 */
const wasteQuantity = z.number().min(0).max(1_000_000).multipleOf(0.001);
/** Whole won (decided 2026-11-12). */
export const won = z.number().int('Use whole won.').min(0).max(1_000_000_000);

/** Open question 14: weekly day (0 = Sunday) and time; null when there is no schedule. */
const orderSchedule = z.object({ weekday: z.number().int().min(0).max(6), time: hhmm }).nullable();

/** Decided 2026-11-29: the places it is bought, chosen from the organization's list. */
const sourceIds = z.array(z.uuid()).min(1, 'Choose where it is bought.').max(10);

const createFields = z.strictObject({
  name,
  /** Names, for older clients and the bot ("Market, Costco"); unknown names become places. */
  source: source.optional(),
  sourceIds: sourceIds.optional(),
  orderSchedule: orderSchedule.default(null),
  packQuantity,
  packUnit,
  wasteQuantity: wasteQuantity.default(0),
  packPrice: won.optional(),
});

/**
 * Decided 2026-11-29: places (sourceIds) or names (source) are required; with neither, the empty
 * name gives "Enter where it is bought." next to the other fields' errors.
 */
export const createIngredientSchema = z.preprocess(
  (v) =>
    v && typeof v === 'object' && !('source' in v) && !('sourceIds' in v)
      ? { ...v, source: '' }
      : v,
  createFields,
);

/** ING-2: edit what one pack contains, and the other fields. The price has its own endpoint. */
export const updateIngredientSchema = z
  .strictObject({
    name: name.optional(),
    source: source.optional(),
    sourceIds: sourceIds.optional(),
    orderSchedule: orderSchedule.optional(),
    packQuantity: packQuantity.optional(),
    packUnit: packUnit.optional(),
    wasteQuantity: wasteQuantity.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Send at least one field.');

export const setPriceSchema = z.strictObject({ packPrice: won });

export const setResponsibleSchema = z.strictObject({
  employeeIds: z.array(z.uuid()).max(200),
});

export type CreateIngredientInput = z.infer<typeof createIngredientSchema>;
export type UpdateIngredientInput = z.infer<typeof updateIngredientSchema>;
export type SetPriceInput = z.infer<typeof setPriceSchema>;
export type SetResponsibleInput = z.infer<typeof setResponsibleSchema>;
