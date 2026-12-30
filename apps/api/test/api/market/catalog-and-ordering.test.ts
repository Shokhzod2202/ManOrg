/**
 * Store platform M1 and M2: a distributor's catalog with barcodes and named price tiers, a store
 * linking to it, browsing it at its tier price, ordering, and paying the tier price on delivery.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { Api, auditFor, createTestApp, type Session } from '../../helpers/app';
import { disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let distAdmin: Session;
let storeAdmin: Session;
let otherStoreAdmin: Session;
let distId: string;
let storeId: string;
let otherStoreId: string;
let riceId: string;
let oilId: string;
let vipId: string;
let linkId: string;

const dist = () => api.as(distAdmin, distId);
const store = () => api.as(storeAdmin, storeId);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  distAdmin = await api.register('Dist Admin');
  storeAdmin = await api.register('Store Admin');
  otherStoreAdmin = await api.register('Other Store');
  distId = await api.createOrganization(distAdmin, 'Seoul Halal Wholesale', 'distributor');
  storeId = await api.createOrganization(storeAdmin, 'Itaewon Halal Mart', 'contractor');
  otherStoreId = await api.createOrganization(otherStoreAdmin, 'Ansan Mart', 'contractor');
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('distributor products (M1)', () => {
  it('creates a product with code, pack size, halal flag, barcodes and an anchor price', async () => {
    const res = await dist()
      .post('/market/products')
      .send({
        name: 'Basmati Rice 5 kg',
        productCode: 'RICE-5',
        packQuantity: 5,
        packUnit: 'kg',
        caseQuantity: 4,
        halalStatus: 'halal',
        anchorPrice: 20000,
        barcodes: [{ barcode: '8801234567890' }, { barcode: '8801234567999', unitsPerScan: 4 }],
      })
      .expect(201);
    expect(res.body).toMatchObject({
      name: 'Basmati Rice 5 kg',
      productCode: 'RICE-5',
      packQuantity: 5,
      packUnit: 'kg',
      caseQuantity: 4,
      halalStatus: 'halal',
      hidden: false,
      available: true,
      anchorPrice: 20000,
      version: 1,
    });
    expect(res.body.barcodes).toHaveLength(2);
    riceId = res.body.id;
    expect(
      (await auditFor(riceId, { organizationId: distId, userId: distAdmin.userId })).map(
        (a) => a.action,
      ),
    ).toContain('product.create');
    const oil = await dist()
      .post('/market/products')
      .send({ name: 'Sunflower Oil 1 L', anchorPrice: 5000, hidden: true })
      .expect(201);
    oilId = oil.body.id;
  });

  it('refuses a product code or barcode that is already used', async () => {
    await dist().post('/market/products').send({ name: 'Copy', productCode: 'RICE-5' }).expect(409);
    await dist()
      .post(`/market/products/${oilId}/barcodes`)
      .send({ barcode: '8801234567890' })
      .expect(409);
  });

  it('finds a product by scanning a barcode, with how many units the scan counts', async () => {
    const res = await dist().get('/market/barcodes/8801234567999').expect(200);
    expect(res.body).toMatchObject({ unitsPerScan: 4, product: { id: riceId } });
    await dist().get('/market/barcodes/0000').expect(404);
  });

  it('edits with the row version and searches by code', async () => {
    await dist().patch(`/market/products/${riceId}`).send({ available: false }).expect(428);
    const res = await dist()
      .patch(`/market/products/${riceId}`)
      .set('If-Match', '1')
      .send({ available: true, shelfLifeDays: 365, caseQuantity: 12 })
      .expect(200);
    expect(res.body).toMatchObject({ shelfLifeDays: 365, caseQuantity: 12, version: 2 });
    // Decided 2026-12-08 (owner): a case holds whole packs, 1 to 10,000.
    await dist()
      .patch(`/market/products/${riceId}`)
      .set('If-Match', '2')
      .send({ caseQuantity: 0 })
      .expect(400);
    const list = await dist().get('/market/products?q=rice-5').expect(200);
    expect(list.body.items.map((p: { id: string }) => p.id)).toEqual([riceId]);
  });

  // Decided 2026-12-08 (owner): pictures are matched to products by the code in the file name.
  it('finds products by exact codes, only its own', async () => {
    const res = await dist().get('/market/products?codes=RICE-5,%20RICE,NOPE,RICE-5').expect(200);
    expect(res.body.items.map((p: { id: string }) => p.id)).toEqual([riceId]);
    // Another organization with the same code is never matched.
    const other = await store().get('/market/products?codes=RICE-5').expect(200);
    expect(other.body.items).toEqual([]);
    // Decided 2026-12-10 (owner): a barcode matches too (pictures named with a barcode).
    const byBarcode = await dist().get('/market/products?codes=8801234567999').expect(200);
    expect(byBarcode.body.items.map((p: { id: string }) => p.id)).toEqual([riceId]);
    const many = Array.from({ length: 201 }, (_, i) => `C${i}`).join(',');
    await dist().get(`/market/products?codes=${many}`).expect(400);
  });
});

describe('price tiers (M1)', () => {
  it('lets the distributor name its own tiers', async () => {
    const vip = await dist()
      .post('/market/price-tiers')
      .send({ name: 'VIP', discountPercent: 10 })
      .expect(201);
    vipId = vip.body.id;
    await dist()
      .post('/market/price-tiers')
      .send({ name: 'VVIP', discountPercent: 20 })
      .expect(201);
    await dist().post('/market/price-tiers').send({ name: 'vip', discountPercent: 5 }).expect(409);
    const tiers = await dist().get('/market/price-tiers').expect(200);
    expect(tiers.body.items.map((t: { name: string }) => t.name)).toEqual(['VIP', 'VVIP']);
  });

  it('shows each tier’s price for a product, and a fixed price overrides the percentage', async () => {
    const before = await dist().get(`/market/products/${oilId}/tier-prices`).expect(200);
    expect(before.body.items.map((t: { unitPrice: number }) => t.unitPrice)).toEqual([4500, 4000]);
    const after = await dist()
      .put(`/market/products/${oilId}/tier-prices/${vipId}`)
      .send({ unitPrice: 4200 })
      .expect(200);
    expect(after.body.items[0]).toMatchObject({ name: 'VIP', fixedPrice: 4200, unitPrice: 4200 });
  });

  it('is only for sellers', async () => {
    await store().get('/market/price-tiers').expect(403);
  });
});

describe('a store links to the distributor (M1)', () => {
  it('finds listed distributors in the directory', async () => {
    let dir = await store().get('/market/directory').expect(200);
    expect(dir.body.items).toEqual([]);
    const profile = await dist().get('/market/profile').expect(200);
    await dist()
      .patch('/market/profile')
      .set('If-Match', String(profile.body.version))
      .send({ directoryListed: true, address: 'Yongsan-gu, Seoul', phone: '02-000-0000' })
      .expect(200);
    dir = await store().get('/market/directory?q=halal').expect(200);
    expect(dir.body.items).toEqual([
      expect.objectContaining({
        id: distId,
        typeLabel: 'Distributor',
        address: 'Yongsan-gu, Seoul',
        logoUrl: null,
        itemCount: expect.any(Number),
        storeCount: 0,
      }),
    ]);
    // Decided 2026-12-29 (owner): the same list without searching.
    const listed = await store().get('/market/directory').expect(200);
    expect(listed.body.items).toEqual(dir.body.items);
    const products = await dist().get('/market/products?limit=100').expect(200);
    // A product hidden from stores is not counted.
    expect(listed.body.items[0].itemCount).toBe(
      products.body.items.filter((p: { hidden: boolean }) => !p.hidden).length,
    );
    expect(products.body.items.length).toBeGreaterThan(listed.body.items[0].itemCount);
  });

  it('lists the ones with the most products first, page by page (owner, 2026-12-29)', async () => {
    const other = await api.register('Second Distributor');
    const otherId = await api.createOrganization(other, 'Aaa Empty Foods', 'distributor');
    const as = () => api.as(other, otherId);
    const profile = await as().get('/market/profile').expect(200);
    await as()
      .patch('/market/profile')
      .set('If-Match', String(profile.body.version))
      .send({ directoryListed: true })
      .expect(200);
    const all = (await store().get('/market/directory').expect(200)).body.items;
    expect(all.map((d: { id: string }) => d.id)).toEqual([distId, otherId]);
    expect(all[1]).toMatchObject({ itemCount: 0, storeCount: 0 });
    const first = (await store().get('/market/directory?limit=1').expect(200)).body;
    expect(first.nextCursor).toBe(distId);
    const next = (
      await store().get(`/market/directory?limit=1&cursor=${first.nextCursor}`).expect(200)
    ).body;
    expect(next.items.map((d: { id: string }) => d.id)).toEqual([otherId]);
    expect(next.nextCursor).toBeNull();
    const now = await as().get('/market/profile').expect(200);
    await as()
      .patch('/market/profile')
      .set('If-Match', String(now.body.version))
      .send({ directoryListed: false })
      .expect(200);
  });

  it('a store cannot list itself in the directory', async () => {
    const profile = await store().get('/market/profile').expect(200);
    await store()
      .patch('/market/profile')
      .set('If-Match', String(profile.body.version))
      .send({ directoryListed: true })
      .expect(400);
  });

  it('applies, the distributor approves and puts it on VIP', async () => {
    const applied = await store().post(`/organizations/${distId}/applications`).expect(201);
    linkId = applied.body.id;
    await dist().post(`/applications/${linkId}/approve`).expect(200);
    const res = await dist()
      .put(`/market/customers/${linkId}/tier`)
      .send({ tierId: vipId })
      .expect(200);
    expect(res.body.items[0]).toMatchObject({
      linkId,
      status: 'approved',
      organization: { id: storeId, typeLabel: 'Store' },
      tier: { id: vipId, discountPercent: 10 },
    });
  });

  it('the store sees visible products at its own price', async () => {
    const suppliers = await store().get('/market/suppliers').expect(200);
    expect(suppliers.body.items[0]).toMatchObject({
      status: 'approved',
      organization: { id: distId },
    });
    const cat = await store().get(`/market/suppliers/${distId}/catalog`).expect(200);
    expect(cat.body.items).toEqual([
      expect.objectContaining({
        id: riceId,
        anchorPrice: 20000,
        yourPrice: 18000,
        halalStatus: 'halal',
        caseQuantity: 12,
      }),
    ]);
  });

  it('a store that is not linked sees nothing', async () => {
    await api
      .as(otherStoreAdmin, otherStoreId)
      .get(`/market/suppliers/${distId}/catalog`)
      .expect(404);
  });
});

describe('ordering from the distributor (M2)', () => {
  // Decided 2026-12-08 (owner): by the box only (the default), by the item only, or both.
  it('a product sold by the box is ordered in whole boxes; the seller can allow single items', async () => {
    const date = addDays(localDate('Asia/Seoul'), 2);
    const rice = await dist().get(`/market/products/${riceId}`).expect(200);
    expect(rice.body).toMatchObject({ caseQuantity: 12, sellUnit: 'box' });
    const catalog = await store().get(`/market/suppliers/${distId}/catalog`).expect(200);
    expect(catalog.body.items.find((i: { id: string }) => i.id === riceId)).toMatchObject({
      caseQuantity: 12,
      sellUnit: 'box',
    });
    const refused = await store()
      .post('/orders')
      .send({ providerId: distId, deliveryDate: date, lines: [{ productId: riceId, quantity: 5 }] })
      .expect(400);
    expect(refused.body.error.fields.lines[0]).toContain('box of 12');
    // The setting changes on its own, like any other field.
    await dist()
      .patch(`/market/products/${oilId}`)
      .set('If-Match', String((await dist().get(`/market/products/${oilId}`)).body.version))
      .send({ sellUnit: 'item' })
      .expect(200);
    await dist()
      .patch(`/market/products/${riceId}`)
      .set('If-Match', String(rice.body.version))
      .send({ sellUnit: 'teaspoon' })
      .expect(400);
    const both = await dist()
      .patch(`/market/products/${riceId}`)
      .set('If-Match', String(rice.body.version))
      .send({ sellUnit: 'both' })
      .expect(200);
    expect(both.body.sellUnit).toBe('both');
    expect(
      (await auditFor(riceId, { organizationId: distId, userId: distAdmin.userId })).at(-1),
    ).toMatchObject({ action: 'product.update' });
  });

  it('the store orders, the distributor delivers and the tier price is what is owed', async () => {
    const date = addDays(localDate('Asia/Seoul'), 2);
    const order = await store()
      .post('/orders')
      .send({
        providerId: distId,
        deliveryDate: date,
        lines: [{ productId: riceId, quantity: 10 }],
      })
      .expect(201);
    expect(order.body.lines[0]).toMatchObject({ productId: riceId, quantity: 10 });
    const listed = await dist().get(`/orders?from=${date}&to=${date}`).expect(200);
    expect(listed.body.items[0].value).toMatchObject({ kind: 'estimate', amount: 180000 });
    const saved = await dist()
      .put(`/deliveries/${storeId}/${date}`)
      .send({ lines: [{ productId: riceId, deliveredQuantity: 8 }] })
      .expect(200);
    const done = await dist().post(`/deliveries/${saved.body.id}/complete`).expect(200);
    expect(done.body.totalValue).toBe(144000);
    expect(done.body.lines[0]).toMatchObject({ unitPrice: 18000, lineValue: 144000 });
  });

  // Decided 2026-12-10 (owner): smart defaults guess what the store usually orders.
  it('guesses what the store usually orders, from its own orders only', async () => {
    const day = (n: number) => addDays(localDate('Asia/Seoul'), n);
    for (const [n, q] of [
      [10, 6],
      [17, 8],
    ] as const) {
      await store()
        .post('/orders')
        .send({
          providerId: distId,
          deliveryDate: day(n),
          lines: [{ productId: riceId, quantity: q }],
        })
        .expect(201);
    }
    const res = await store()
      .get(`/market/suppliers/${distId}/usual?date=${day(24)}`)
      .expect(200);
    // Two earlier orders on the same weekday: only those count; median of 6 and 8.
    expect(res.body).toMatchObject({ basedOn: 2, sameWeekday: true });
    expect(res.body.items).toEqual([{ productId: riceId, quantity: 7, times: 2 }]);
    // Orders on or after the day asked about never count (one earlier order is not enough).
    const early = await store()
      .get(`/market/suppliers/${distId}/usual?date=${day(10)}`)
      .expect(200);
    expect(early.body.items).toEqual([]);
    // A store without an approved link gets nothing.
    await api
      .as(otherStoreAdmin, otherStoreId)
      .get(`/market/suppliers/${distId}/usual?date=${day(24)}`)
      .expect(404);
    await store().get(`/market/suppliers/${distId}/usual?date=soon`).expect(400);
  });
});

describe('delivery days, cut-off, minimum and confirming (decided 2026-12-06)', () => {
  const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
  const today = () => localDate('Asia/Seoul');

  it('the distributor sets the store’s tier, delivery days, cut-off and minimum, audited', async () => {
    const open = addDays(today(), 3);
    const res = await dist()
      .put(`/market/customers/${linkId}/terms`)
      .send({
        tierId: vipId,
        deliveryWeekdays: [weekday(open)],
        cutoffDaysBefore: 2,
        cutoffTime: '15:00',
        minOrderValue: 50000,
      })
      .expect(200);
    expect(res.body.items[0]).toMatchObject({
      linkId,
      tier: { id: vipId },
      terms: {
        deliveryWeekdays: [weekday(open)],
        cutoffDaysBefore: 2,
        cutoffTime: '15:00',
        minOrderValue: 50000,
      },
    });
    const audit = await auditFor(linkId, { organizationId: distId, userId: distAdmin.userId });
    expect(audit.at(-1)).toMatchObject({
      action: 'contractor_link.terms',
      after: expect.objectContaining({ minOrderValue: 50000 }),
    });
  });

  it('the store sees its tier and the next delivery days with their cut-off', async () => {
    const res = await store().get('/market/suppliers').expect(200);
    const s = res.body.items[0];
    expect(s.tier).toMatchObject({ discountPercent: 10 });
    expect(s.terms.minOrderValue).toBe(50000);
    expect(s.nextDeliveryDays.length).toBeGreaterThan(0);
    for (const d of s.nextDeliveryDays) expect(weekday(d.date)).toBe(weekday(addDays(today(), 3)));
    expect(
      s.nextDeliveryDays.find((d: { date: string }) => d.date === addDays(today(), 3)),
    ).toMatchObject({
      open: true,
      orderBy: { date: addDays(today(), 1), time: '15:00' },
    });
  });

  it('refuses a day the distributor does not deliver, and an order under the minimum', async () => {
    const wrong = await store()
      .post('/orders')
      .send({
        providerId: distId,
        deliveryDate: addDays(today(), 4),
        lines: [{ productId: riceId, quantity: 5 }],
      })
      .expect(400);
    expect(wrong.body.error.fields.deliveryDate[0]).toMatch(/does not deliver/);
    const small = await store()
      .post('/orders')
      .send({
        providerId: distId,
        deliveryDate: addDays(today(), 3),
        lines: [{ productId: riceId, quantity: 2 }],
      })
      .expect(400);
    expect(small.body.error.fields.lines[0]).toMatch(/smallest order is ₩50,000/);
  });

  it('the distributor confirms with a note; the store sees it; the store cannot confirm', async () => {
    const date = addDays(today(), 3);
    const placed = await store()
      .post('/orders')
      .send({ providerId: distId, deliveryDate: date, lines: [{ productId: riceId, quantity: 5 }] })
      .expect(201);
    expect(placed.body.confirmedAt).toBeNull();
    await store().post(`/orders/${placed.body.id}/confirm`).send({}).expect(403);
    const confirmed = await dist()
      .post(`/orders/${placed.body.id}/confirm`)
      .send({ note: 'Rice short this week' })
      .expect(200);
    expect(confirmed.body).toMatchObject({ sellerNote: 'Rice short this week' });
    expect(confirmed.body.confirmedAt).toBeTruthy();
    const seen = await store().get(`/orders?from=${date}&to=${date}`).expect(200);
    expect(seen.body.items[0]).toMatchObject({ sellerNote: 'Rice short this week' });
    const audit = await auditFor(placed.body.id, {
      organizationId: distId,
      userId: distAdmin.userId,
    });
    expect(audit.map((a) => a.action)).toContain('order.confirm');
  });
});

describe('store pays the distributor (F-001 for stores, decided 2026-12-06)', () => {
  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64',
  );

  it('the store sends a payment with proof; the distributor approves it against a delivery', async () => {
    const before = await store().get(`/finance/summary?provider_id=${distId}`).expect(200);
    const owed = before.body.totals.outstanding;
    expect(owed).toBeGreaterThan(0);
    const sent = await store()
      .post('/payments')
      .field('providerId', distId)
      .field('amount', '100000')
      .field('note', 'Bank transfer')
      .attach('proof', PNG, 'receipt.png')
      .expect(201);
    expect(sent.body).toMatchObject({ status: 'pending', submittedAmount: 100000 });
    const pending = await dist().get('/payments?status=pending').expect(200);
    expect(pending.body.items.map((p: { id: string }) => p.id)).toContain(sent.body.id);
    const from = addDays(localDate('Asia/Seoul'), -30);
    const to = addDays(localDate('Asia/Seoul'), 30);
    const dels = await dist()
      .get(`/finance/deliveries?contractor_id=${storeId}&from=${from}&to=${to}`)
      .expect(200);
    const unpaid = dels.body.items.find((d: { remainingValue: number }) => d.remainingValue > 0);
    await dist()
      .post(`/payments/${sent.body.id}/approve`)
      .send({
        approvedAmount: 100000,
        paymentDate: localDate('Asia/Seoul'),
        allocations: [{ deliveryId: unpaid.id, amount: 100000 }],
      })
      .expect(200);
    const after = await store().get(`/finance/summary?provider_id=${distId}`).expect(200);
    expect(after.body.totals.outstanding).toBe(owed - 100000);
  });
});

describe('invoice PDF (decided 2026-12-08)', () => {
  it('downloads one delivery as an A4 PDF for the store and the seller, never for others', async () => {
    const from = addDays(localDate('Asia/Seoul'), -30);
    const to = addDays(localDate('Asia/Seoul'), 30);
    const dels = await store()
      .get(`/finance/deliveries?provider_id=${distId}&from=${from}&to=${to}`)
      .expect(200);
    const id = dels.body.items[0].id as string;

    for (const [call, path] of [
      [store, `/finance/deliveries/${id}/invoice.pdf?provider_id=${distId}&lang=ko`],
      [dist, `/finance/deliveries/${id}/invoice.pdf?lang=uz`],
      // Decided 2026-12-15 (owner): Russian for the whole system.
      [dist, `/finance/deliveries/${id}/invoice.pdf?lang=ru`],
    ] as const) {
      const res = await call()
        .get(path)
        .buffer(true)
        .parse((r, cb) => {
          const parts: Buffer[] = [];
          r.on('data', (c: Buffer) => parts.push(c));
          r.on('end', () => cb(null, Buffer.concat(parts)));
        })
        .expect(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.headers['content-disposition']).toMatch(
        /^attachment; filename="INV-\d{8}-\w{4}\.pdf"$/,
      );
      const pdf = res.body as Buffer;
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(pdf.toString('latin1')).toContain('/MediaBox [0 0 595.28 841.89]');
    }

    // Another store, even one naming the supplier, gets nothing.
    await api
      .as(otherStoreAdmin, otherStoreId)
      .get(`/finance/deliveries/${id}/invoice.pdf?provider_id=${distId}`)
      .expect(404);
    await store().get(`/finance/deliveries/${id}/invoice.pdf`).expect(400);
  });
});
