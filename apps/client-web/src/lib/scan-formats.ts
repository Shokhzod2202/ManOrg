/** Shared by the page and the reading thread (lib/scan-worker.ts), which must not load the page's code. */
export const ZXING_FORMATS = [
  'EAN13',
  'EAN8',
  'UPCA',
  'UPCE',
  'Code128',
  'QRCode',
  'ITF',
  'DataBar',
  'DataBarExpanded',
  'DataMatrix',
] as const;

/**
 * Decided 2026-12-19: zxing takes a 1-D code only when at least this many scan lines across the
 * bars agree (its default is 2). On 3,000 test pictures with blur, shake and glare this halved
 * wrong numbers and kept 98% of good reads.
 */
export const MIN_LINES = 3;
