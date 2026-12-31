/** What a distributor agrees with one store: delivery days, order cut-off, minimum order. */
export interface Terms {
  deliveryWeekdays: number[];
  cutoffDaysBefore: number;
  cutoffTime: string;
  minOrderValue: number | null;
}
export interface TierOption {
  id: string;
  name: string;
  discountPercent: number;
  archived: boolean;
}
/** Sunday first, as the API counts weekdays. */
export const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
