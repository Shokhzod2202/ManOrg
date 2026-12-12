import QRCode from 'qrcode';
import { QUIET } from './layout';

/**
 * Decided 2026-12-12: the join poster is one sheet per store. The QR encodes the live
 * join link with src=qr. The bonus chip is the cheapest active coupon offer that pays
 * out more than it costs, and is left off when the store has no such offer.
 */
export const STORE_BOT = '@Haydar_store_bot';

export interface CouponOffer {
  price: number;
  value: number;
  active: boolean;
}

export interface PosterBonus {
  pay: number;
  get: number;
}

/** Cheapest active offer whose value is higher than its price. */
export function pickPosterBonus(offers: CouponOffer[]): PosterBonus | null {
  const bonus = offers
    .filter((o) => o.active && o.value > o.price && o.price > 0)
    .sort((a, b) => a.price - b.price)[0];
  return bonus ? { pay: bonus.price, get: bonus.value } : null;
}

/** The join link, with src=qr set, and nothing else added. */
export function posterQrText(joinUrl: string): string {
  const url = new URL(joinUrl);
  url.searchParams.set('src', 'qr');
  return url.toString();
}

/** Host shown under the code. The token stays in the QR only. */
export function posterHost(joinUrl: string): string {
  return new URL(joinUrl).hostname;
}

export function storeInitial(name: string): string {
  const ch = [...name.trim()][0];
  return ch ? ch.toLocaleUpperCase('en') : '?';
}

/** A file name from the store name. The join token is never part of it. */
export function posterFileName(storeName: string): string {
  const safe = storeName
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${safe || 'store'}-join-poster.pdf`;
}

export interface QrMatrix {
  /** Modules on one side, before the quiet zone. */
  n: number;
  /** Modules on one side, including the quiet zone. */
  total: number;
  dark: (col: number, row: number) => boolean;
}

/** Error correction Q, the level printed on the poster. */
export function qrMatrix(text: string): QrMatrix {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'Q' });
  const n = qr.modules.size;
  return {
    n,
    total: n + QUIET * 2,
    dark: (col, row) => qr.modules.get(row, col) === 1,
  };
}

/** SVG of the same matrix the PDF draws, quiet zone included. */
export function qrSvg(text: string): string {
  const { n, total, dark } = qrMatrix(text);
  const rects: string[] = [];
  for (let row = 0; row < n; row++) {
    let col = 0;
    while (col < n) {
      while (col < n && !dark(col, row)) col++;
      const start = col;
      while (col < n && dark(col, row)) col++;
      if (col > start) {
        rects.push(
          `<rect x="${start + QUIET}" y="${row + QUIET}" width="${col - start}" height="1"/>`,
        );
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#fff"/><g fill="#0B1F4B">${rects.join('')}</g></svg>`;
}
