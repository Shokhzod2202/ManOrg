/**
 * A3 join poster, in millimetres from the top-left of the page.
 * The on-screen preview and the PDF both use these numbers (decided 2026-12-12).
 *
 * The headline is two lines at most 40 mm (the reference sheet's 41 mm font). A true
 * 40 mm Latin cap and a 170 mm QR do not both fit on A3, so the QR stays 170 mm
 * including its quiet zone and the headline is sized to the width that leaves.
 */
export const PAGE_W = 297;
export const PAGE_H = 420;
export const PT_PER_MM = 72 / 25.4;

export const mm = (n: number): number => n * PT_PER_MM;

export const SAFE = 10;
export const SAFE_W = PAGE_W - SAFE * 2;

/** QR side, including the quiet zone. */
export const QR_MM = 170;
export const QUIET = 4;

export const HERO_H = 248;
export const HERO_CURVE = 26;

export const LOGO = 17;
export const BRAND_TOP = 12;
export const BRAND_SIZE = 11;

export const KICKER_TOP = 33;
export const KICKER_SIZE = 7.2;

export const HEAD_TOP = 43;
export const HEAD_MAX = 40;
export const HEAD_LEAD = 0.88;
export const HEAD_TRACK = -0.034;

export const TAG_TOP = 116;
export const TAG_SIZE = 8.2;

export const CARD_W = 196;
export const CARD_H = 204;
export const CARD_R = 12;
export const CARD_LEFT = (PAGE_W - CARD_W) / 2;
export const CARD_TOP = 132;

export const QR_TOP = CARD_TOP + 8;
export const QR_LEFT = CARD_LEFT + (CARD_W - QR_MM) / 2;
export const URL_H = 22;

export const PILL_H = 16;

export const STEPS_TOP = 346;
export const STEP_NUM = 14;
export const STEP_SIZE = 8.4;

export const CHIPS_TOP = 370;
export const CHIP_H = 20;
export const CHIP_GAP = 4;
export const CHIP_ICON = 13;
export const CHIP_TEXT = 7;

export const INK = '#0B1F4B';
export const BLUE = '#1E4FD8';
export const ACCENT = '#2563EB';
export const GOLD = '#FFE27A';
export const PAGE = '#F2F7FF';
