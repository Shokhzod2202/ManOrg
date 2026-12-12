/**
 * Decided 2026-12-10 (owner): a store's sales history can be brought in from its POS (by AI agents
 * for now): sales for earlier days and times, products named by barcode or code, an import key so a
 * day is never counted twice, misdated sales moved to their day, and reports by hour, day, month
 * and product.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate, zonedToUtc } from '../../../src/common/time';
import { parseSaleTime } from '../../../src/market/sale-time';
import { monthRange } from '../../../src/market/sales.service';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { asApp, asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let clerk: Session;
let otherAdmin: Session;
let storeId: string;
let otherId: string;
let cola: string;
let bread: string;
let beef: string;
const store = () => api.as(admin, storeId);
const TZ = 'Asia/Seoul';
const today = localDate(TZ);
const d3 = addDays(today, -3);
const d40 = addDays(today, -40);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Store Admin');
  otherAdmin = await api.register('Other Admin');
  storeId = await api.createOrganization(admin, 'Mart', 'contractor');
  otherId = await api.createOrganization(otherAdmin, 'Other Mart', 'contractor');
  clerk = await api.hireEmployee(storeId, admin, 'Clerk');
  const make = (body: object) =>
    store()
      .post('/market/products')
      .send(body)
      .expect(201)
      .then((r) => r.body.id as string);
  cola = await make({
    name: 'Cola',
    anchorPrice: 2000,
    productCode: 'COLA-1',
    barcodes: [{ barcode: '8801234567893' }, { barcode: '8801234567800', unitsPerScan: 6 }],
  });
  bread = await make({ name: 'Bread', anchorPrice: 4000, productCode: 'BR' });
  beef = await make({ name: 'Beef leg', barcodes: [{ barcode: '0007' }] });
  await store()
    .post('/market/stock/receive')
    .send({ lines: [{ productId: cola, quantity: 100, unitCost: 1000 }] })
    .expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('sale times', () => {
  const now = new Date('2026-12-10T03:00:00Z'); // 12:00 in Seoul
  it('reads a day, a local time or an exact moment', () => {
    expect(parseSaleTime('2026-12-01', TZ, now)).toEqual({
      at: new Date('2026-12-01T03:00:00Z'),
      timeKnown: false,
    });
    expect(parseSaleTime('2026-12-01 14:30', TZ, now)).toEqual({
      at: new Date('2026-12-01T05:30:00Z'),
      timeKnown: true,
    });
    expect(parseSaleTime('2026-12-01T05:30:00Z', TZ, now)).toMatchObject({ timeKnown: true });
    expect(parseSaleTime('2026-12-01T14:30:00+09:00', TZ, now)).toEqual({
      at: new Date('2026-12-01T05:30:00Z'),
      timeKnown: true,
    });
  });
  it('refuses the future, nonsense and the distant past', () => {
    expect(parseSaleTime('2026-12-11', TZ, now)).toHaveProperty('error');
    expect(parseSaleTime('2026-02-30', TZ, now)).toHaveProperty('error');
    expect(parseSaleTime('yesterday', TZ, now)).toHaveProperty('error');
    expect(parseSaleTime('2019-01-01', TZ, now)).toHaveProperty('error');
    // Today by day only, early in the morning, is placed now rather than refused.
    const early = new Date('2026-12-09T22:00:00Z'); // 07:00 on 10 December in Seoul
    expect(parseSaleTime('2026-12-10', TZ, early)).toEqual({ at: early, timeKnown: false });
  });
  it('lists months across a year end', () => {
    expect(monthRange('2026-11-15', '2027-02-01')).toEqual([
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
    ]);
  });
});

describe('recording earlier sales', () => {
  it('only admins back-date or import, and sales land on their own day and hour', async () => {
    await api
      .as(clerk, storeId)
      .post('/market/stock/out')
      .send({ kind: 'sale', soldAt: d3, lines: [{ productId: cola, quantity: 1 }] })
      .expect(403);
    await store()
      .post('/market/stock/out')
      .send({ kind: 'sale', soldAt: addDays(today, 1), lines: [{ productId: cola, quantity: 1 }] })
      .expect(400);

    const res = await store()
      .post('/market/stock/out')
      .send({
        kind: 'sale',
        soldAt: `${d3} 09:15`,
        lines: [
          { barcode: '8801234567893', quantity: 2 }, // one cola each
          { barcode: '8801234567800', quantity: 1 }, // a box of 6
          { productCode: 'br', quantity: 3, soldAt: `${d3} 18:40` },
          { barcode: '2000070119006', quantity: 1 }, // scale label, ₩11,900
        ],
      })
      .expect(200);
    expect(res.body).toMatchObject({ recorded: 4, duplicate: false });
    expect(res.body.entryId).toMatch(/^stock_out:/);

    const day = await store()
      .get(`/market/sales/breakdown?by=day&from=${d3}&to=${today}`)
      .expect(200);
    expect(day.body.rows[0]).toEqual({
      key: d3,
      label: d3,
      total: 8 * 2000 + 3 * 4000 + 11900,
      units: 12,
      profit: expect.any(Number),
    });
    expect(day.body.rows.at(-1)).toMatchObject({ key: today, total: 0 });

    const hours = await store()
      .get(`/market/sales/breakdown?by=hour&from=${d3}&to=${d3}`)
      .expect(200);
    expect(hours.body.rows).toHaveLength(24);
    expect(hours.body.rows[9]).toMatchObject({ key: '09', total: 16000 + 11900, units: 9 });
    expect(hours.body.rows[18]).toMatchObject({ key: '18', total: 12000, units: 3 });

    // Unknown codes are named by line; nothing is recorded.
    const bad = await store()
      .post('/market/stock/out')
      .send({
        kind: 'sale',
        soldAt: d3,
        lines: [
          { barcode: '8800000000000', quantity: 1 },
          { productCode: 'NOPE', quantity: 1 },
        ],
      })
      .expect(400);
    expect(Object.keys(bad.body.error.fields)).toEqual(['lines.0', 'lines.1']);

    const audit = await asOwner({ organizationId: storeId, userId: null }, (tx) =>
      tx.auditLog.findFirst({ where: { organizationId: storeId, action: 'sales.record_earlier' } }),
    );
    expect(audit?.after).toMatchObject({ lines: 4, units: 12 });
  });

  it('an import key records a day once, with prices from the POS and day-only times', async () => {
    const body = {
      kind: 'sale',
      soldAt: d40,
      importKey: `pos-${d40}`,
      lines: [
        { productId: cola, quantity: 10, unitPrice: 1800 },
        { productId: beef, quantity: 2, unitPrice: 15000 },
      ],
    };
    const first = await store().post('/market/stock/out').send(body).expect(200);
    expect(first.body).toMatchObject({ recorded: 2, duplicate: false });
    const again = await store().post('/market/stock/out').send(body).expect(200);
    expect(again.body).toMatchObject({
      recorded: 0,
      duplicate: true,
      importId: first.body.importId,
    });
    const day = await store()
      .get(`/market/sales/breakdown?by=day&from=${d40}&to=${d40}`)
      .expect(200);
    expect(day.body).toMatchObject({ total: 18000 + 30000, units: 12 });
    // A day-only sale has no hour.
    const hours = await store()
      .get(`/market/sales/breakdown?by=hour&from=${d40}&to=${d40}`)
      .expect(200);
    expect(hours.body.timeUnknown).toMatchObject({ total: 48000, units: 12 });
    expect(hours.body.rows.every((r: { units: number }) => r.units === 0)).toBe(true);
    // Another store keeps its own imports apart.
    await api
      .as(otherAdmin, otherId)
      .get(`/market/sales/breakdown?by=day&from=${d40}&to=${d40}`)
      .expect(200)
      .then((r) => expect(r.body.total).toBe(0));
  });
});

describe('moving misdated sales', () => {
  it('lists what was recorded today by entry and moves whole entries to their day', async () => {
    // Two nights recorded today by mistake, as one stock-out each.
    for (const qty of [5, 7]) {
      await store()
        .post('/market/stock/out')
        .send({
          kind: 'sale',
          lines: [
            { productId: cola, quantity: qty },
            { productId: bread, quantity: 1 },
          ],
        })
        .expect(200);
    }
    const list = await store().get('/market/sales/entries').expect(200);
    const mine = list.body.entries.filter((e: { source: string }) => e.source === 'stock_out');
    // The back-dated entry from before was also recorded today.
    expect(mine.map((e: { units: number }) => e.units)).toEqual([12, 6, 8]);
    const [, five, seven] = mine;
    expect(five.products).toEqual([
      { name: 'Cola', units: 5 },
      { name: 'Bread', units: 1 },
    ]);

    await api
      .as(clerk, storeId)
      .post('/market/sales/redate')
      .send({ entryIds: [five.entryId], soldAt: addDays(today, -2), reason: 'Wrong day' })
      .expect(403);
    const d2 = addDays(today, -2);
    const d1 = addDays(today, -1);
    const moved = await store()
      .post('/market/sales/redate')
      .send({ entryIds: [five.entryId], soldAt: d2, reason: 'Imported on the wrong day' })
      .expect(200);
    expect(moved.body).toMatchObject({ moved: 2, soldOn: d2, timeKnown: false });
    await store()
      .post('/market/sales/redate')
      .send({ movementIds: seven.movementIds, soldAt: `${d1} 21:00`, reason: 'Wrong day' })
      .expect(200);

    const days = await store()
      .get(`/market/sales/breakdown?by=day&from=${d2}&to=${today}`)
      .expect(200);
    expect(days.body.rows.map((r: { units: number }) => r.units)).toEqual([6, 8, 0]);
    const report = await store().get('/market/sales/report?period=today').expect(200);
    expect(report.body.units).toBe(0);
    // Stock did not change: 100 received; cola sold: 8 + 10 + 5 + 7.
    const stock = (await store().get('/market/stock').expect(200)).body.items;
    expect(stock.find((r: { productId: string }) => r.productId === cola).onHand).toBe(100 - 30);
    // The entry now shows on its sold day.
    const onD2 = await store().get(`/market/sales/entries?soldOn=${d2}`).expect(200);
    expect(onD2.body.entries).toHaveLength(1);
    // The audit row keeps every movement's old time.
    const audit = await asOwner({ organizationId: storeId, userId: null }, (tx) =>
      tx.auditLog.findFirst({
        where: { organizationId: storeId, action: 'sales.redate' },
        orderBy: { createdAt: 'asc' },
      }),
    );
    const before = audit?.before as { movements: { ids: string[] }[] };
    expect(before.movements.flatMap((m) => m.ids)).toHaveLength(2);
    expect(audit?.after).toMatchObject({ reason: 'Imported on the wrong day', count: 2 });
  });

  it('cannot move another store’s sales, and the ledger quantities stay locked', async () => {
    const list = await store()
      .get(`/market/sales/entries?soldOn=${addDays(today, -1)}`)
      .expect(200);
    const ids = list.body.entries[0].movementIds as string[];
    await api
      .as(otherAdmin, otherId)
      .post('/market/sales/redate')
      .send({ movementIds: ids, soldAt: d3, reason: 'x' })
      .expect(404);
    await expect(appDbUpdateQuantity(ids[0]!)).rejects.toThrow(/permission denied/);
  });
});

describe('sales recorded before entries had references (the 10 nights recorded on one day)', () => {
  it('groups each stock-out by who recorded it and when, and moves it as one', async () => {
    // The entries list is the store's Seoul day (Asia/Seoul), not the UTC day.
    // An hour before "now" is still yesterday there whenever this runs between
    // 00:00 and 01:00 KST, so the rows used to miss the list. Stamp them just
    // after midnight on the day the list opens, and name that day on the request.
    const recordedOn = localDate(TZ);
    const midnight = zonedToUtc(recordedOn, '00:00', TZ).getTime();
    const t0 = midnight + 10 * 60_000;
    // 00:30 KST is on recordedOn; an hour earlier is the previous Seoul day.
    const halfPast = midnight + 30 * 60_000;
    expect(localDate(TZ, new Date(halfPast))).toBe(recordedOn);
    expect(localDate(TZ, new Date(halfPast - 60 * 60_000))).not.toBe(recordedOn);
    const rows = await asOwner({ organizationId: storeId, userId: admin.userId }, async (tx) => {
      const loc = await tx.stockLocation.findFirstOrThrow({ where: { organizationId: storeId } });
      const add = (productId: string, quantity: number, ms: number) =>
        tx.stockMovement.create({
          data: {
            organizationId: storeId,
            productId,
            locationId: loc.id,
            kind: 'sale',
            quantity: -quantity,
            actorId: admin.userId,
            createdAt: new Date(t0 + ms),
          },
        });
      // Night one: two lines 300 ms apart; night two, recorded a minute later.
      return [await add(cola, 3, 0), await add(bread, 2, 300), await add(cola, 4, 60_000)];
    });
    const list = await store().get(`/market/sales/entries?recordedOn=${recordedOn}`).expect(200);
    const legacy = list.body.entries.filter((e: { entryId: string }) =>
      e.entryId.startsWith('at:'),
    );
    expect(legacy.map((e: { units: number }) => e.units)).toEqual([5, 4]);
    expect(legacy[0].movementIds.sort()).toEqual([rows[0]!.id, rows[1]!.id].sort());
    const night = addDays(recordedOn, -5);
    await store()
      .post('/market/sales/redate')
      .send({ entryIds: [legacy[0].entryId], soldAt: night, reason: 'Night one' })
      .expect(200);
    const day = await store()
      .get(`/market/sales/breakdown?by=day&from=${night}&to=${night}`)
      .expect(200);
    expect(day.body.units).toBe(5);
    await store()
      .post('/market/sales/redate')
      .send({ entryIds: ['at:nonsense'], soldAt: night, reason: 'x' })
      .expect(400);
    // Put night two back on its own day, so the reports below are unchanged.
    await store()
      .post('/market/sales/redate')
      .send({ entryIds: [legacy[1].entryId], soldAt: night, reason: 'Night two' })
      .expect(200);
  });
});

describe('reports', () => {
  it('by product, by month, for one product, within limits', async () => {
    const from = d40;
    const products = await store()
      .get(`/market/sales/breakdown?by=product&from=${from}&to=${today}`)
      .expect(200);
    expect(products.body.rows[0]).toMatchObject({ label: 'Cola', share: expect.any(Number) });
    expect(products.body.rows.map((r: { label: string }) => r.label).sort()).toEqual([
      'Beef leg',
      'Bread',
      'Cola',
    ]);
    const months = await store()
      .get(`/market/sales/breakdown?by=month&from=${from}&to=${today}`)
      .expect(200);
    expect(months.body.rows.map((r: { key: string }) => r.key)).toEqual(monthRange(from, today));
    expect(months.body.rows.reduce((n: number, r: { units: number }) => n + r.units, 0)).toBe(
      products.body.units,
    );
    const colaOnly = await store()
      .get(`/market/sales/breakdown?by=day&from=${from}&to=${today}&productId=${cola}`)
      .expect(200);
    expect(colaOnly.body.units).toBe(
      products.body.rows.find((r: { label: string }) => r.label === 'Cola').units,
    );
    await store()
      .get(`/market/sales/breakdown?by=day&from=${addDays(today, -400)}&to=${today}`)
      .expect(400);
    await store()
      .get(`/market/sales/breakdown?by=month&from=${addDays(today, -400)}&to=${today}`)
      .expect(200);
    await api.as(clerk, storeId).get('/market/sales/breakdown').expect(403);
    // The sale moved to 21:00 yesterday shows in that hour.
    const y = addDays(today, -1);
    const hours = await store()
      .get(`/market/sales/breakdown?by=hour&from=${y}&to=${y}`)
      .expect(200);
    expect(hours.body.rows[21].units).toBe(8);
    expect(zonedToUtc(y, '21:00', TZ)).toBeInstanceOf(Date);
  });
});

/** Tries to change a movement's quantity as the API's own database role. */
function appDbUpdateQuantity(id: string) {
  return asApp(
    { organizationId: storeId, userId: null },
    (tx) =>
      tx.$executeRaw`UPDATE stock_movements SET quantity = quantity - 1 WHERE id = ${id}::uuid`,
  );
}
