import { Injectable } from '@nestjs/common';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { addDays, localDate, zonedToUtc } from '../common/time';
import { DatabaseService } from '../database/database.service';
import type { PosCheckInput } from './sales.schemas';
import { FIXED_REFS } from './sales.service';
import { fold } from './search-text';
import { parseScaleBarcode, scaleItemBarcodes } from './scale-barcode';
import { barcodeForms } from './gtin';

/** One day's sales share a key, so the same day is known again: "pos-2026-12-01", then "-2"… */
export const posKey = (day: string, part = 1) => (part > 1 ? `pos-${day}-${part}` : `pos-${day}`);
const KEY = /^pos-(\d{4}-\d{2}-\d{2})(?:-(\d{1,3}))?$/;

/**
 * Decided 2026-12-30 (docs/decisions/2026-12-30-pos-sales-file.md): the owner brings in the sales
 * file of a kiosk or POS that has no way to connect. This only looks: which of the store's products
 * each item in the file is, and which days are in already. Recording stays on POST
 * /market/stock/out with the day's key, so a day never counts twice.
 */
@Injectable()
export class PosImportService {
  constructor(private readonly db: DatabaseService) {}

  check(user: AuthUser, org: OrgContext, input: PosCheckInput) {
    const organizationId = org.organizationId;
    return this.db.run(dbContext(user, org), async (tx) => {
      const { timezone: tz } = await tx.organization.findUniqueOrThrow({
        where: { id: organizationId },
        select: { timezone: true },
      });
      const products = await tx.product.findMany({
        where: { organizationId, deletedAt: null },
        select: {
          id: true,
          name: true,
          productCode: true,
          barcodes: { select: { barcode: true, unitsPerScan: true }, orderBy: { barcode: 'asc' } },
        },
      });
      type Found = { id: string; name: string; units: number };
      const byBarcode = new Map<string, Found>();
      const byCode = new Map<string, Found[]>();
      const byName = new Map<string, Found[]>();
      const add = (m: Map<string, Found[]>, key: string, p: Found) =>
        m.set(key, [...(m.get(key) ?? []), p]);
      for (const p of products) {
        const one = { id: p.id, name: p.name, units: 1 };
        for (const b of p.barcodes) byBarcode.set(b.barcode, { ...one, units: b.unitsPerScan });
        if (p.productCode) add(byCode, p.productCode.trim().toLowerCase(), one);
        add(byName, fold(p.name), one);
      }
      const barcodeOf = (code: string): Found | undefined => {
        for (const f of [code, ...barcodeForms(code)]) {
          const hit = byBarcode.get(f);
          if (hit) return hit;
        }
        if (parseScaleBarcode(code))
          for (const f of scaleItemBarcodes(code)) {
            const hit = byBarcode.get(f);
            if (hit) return { ...hit, units: 1 };
          }
        return undefined;
      };
      // Barcode first, then code, then the exact name; two products with one name are never guessed.
      const items = input.items.map((i) => {
        const hit = i.barcode ? barcodeOf(i.barcode) : undefined;
        if (hit)
          return { productId: hit.id, name: hit.name, unitsPerScan: hit.units, by: 'barcode' };
        for (const [by, found] of [
          ['code', i.code ? byCode.get(i.code.toLowerCase()) : undefined],
          ['name', i.name ? byName.get(fold(i.name)) : undefined],
        ] as const) {
          if (found?.length === 1)
            return { productId: found[0]!.id, name: found[0]!.name, unitsPerScan: 1, by };
          if (found) return { productId: null, reason: 'several' };
        }
        return { productId: null, reason: 'unknown' };
      });

      const days: {
        day: string;
        parts: number;
        productIds: string[];
        importedAt: Date | null;
        otherUnits: number;
        appUnits: number;
      }[] = [];
      const wanted = [...new Set(input.days)].sort();
      if (wanted.length) {
        const imports = (
          await tx.saleImport.findMany({
            where: { organizationId, key: { startsWith: 'pos-' } },
            select: { id: true, key: true, createdAt: true },
          })
        ).flatMap((r) => {
          const m = KEY.exec(r.key);
          return m && wanted.includes(m[1]!) ? [{ ...r, day: m[1]!, part: Number(m[2] ?? 1) }] : [];
        });
        const inImports = imports.length
          ? await tx.stockMovement.findMany({
              where: {
                organizationId,
                refType: 'sale_import',
                refId: { in: imports.map((i) => i.id) },
              },
              select: { refId: true, productId: true },
              distinct: ['refId', 'productId'],
            })
          : [];
        const gte = zonedToUtc(wanted[0]!, '00:00', tz);
        const lt = zonedToUtc(addDays(wanted.at(-1)!, 1), '00:00', tz);
        const others = await tx.stockMovement.findMany({
          where: {
            organizationId,
            kind: 'sale',
            OR: [{ occurredAt: { gte, lt } }, { occurredAt: null, createdAt: { gte, lt } }],
          },
          select: { quantity: true, refType: true, refId: true, occurredAt: true, createdAt: true },
        });
        const ids = new Set(imports.map((i) => i.id));
        const other = new Map<string, number>();
        // Sold in the client app: the till never saw these, so they are no double count.
        const inApp = new Map<string, number>();
        for (const m of others) {
          if (m.refId && ids.has(m.refId)) continue;
          const day = localDate(tz, m.occurredAt ?? m.createdAt);
          const sum = FIXED_REFS.has(m.refType ?? '') ? inApp : other;
          sum.set(day, (sum.get(day) ?? 0) - m.quantity);
        }
        for (const day of wanted) {
          const mine = imports.filter((i) => i.day === day);
          const of = new Set(mine.map((i) => i.id));
          days.push({
            day,
            parts: Math.max(0, ...mine.map((i) => i.part)),
            productIds: [
              ...new Set(inImports.filter((m) => of.has(m.refId!)).map((m) => m.productId)),
            ],
            importedAt: mine.length
              ? new Date(Math.min(...mine.map((i) => i.createdAt.getTime())))
              : null,
            otherUnits: other.get(day) ?? 0,
            appUnits: inApp.get(day) ?? 0,
          });
        }
      }
      return { today: localDate(tz), items, days };
    });
  }
}
