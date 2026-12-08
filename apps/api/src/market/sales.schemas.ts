import { z } from 'zod';

export const salesReportQuery = z.object({
  period: z.enum(['today', 'week', 'month']).default('today'),
});
export type SalesReportQuery = z.infer<typeof salesReportQuery>;
