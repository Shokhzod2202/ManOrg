/**
 * Decided 2026-12-22 (owner): a store turns a connected supplier into a Manual supplier: the
 * items it already matched to its own come along with how they are sold and the price now, and
 * the supplier is disconnected (old records stay).
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { Api, createTestApp, PNG, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let distAdmin: Session;
let storeAdmin: Session;
let otherAdmin: Session;
let clerk: Session;
let distId: string;
let storeId: string;
let otherId: string;
let riceId: string;

const dist = () => api.as(distAdmin, distId);
const store = () => api.as(storeAdmin, storeId);
const url = () => `/market/suppliers/${distId}/to-manual`;

async function product(
  as: () => ReturnType<Api['as']>,
  body: Record<string, unknown>,
): Promise<string> {
  return (await as().post('/market/products').send(body).expect(201)).body.id;
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  distAdmin = await api.register('Dist Admin');
  storeAdmin = await api.register('Store Admin');
  otherAdmin = await api.register('Other Admin');
  distId = await api.createOrganization(distAdmin, 'Wholesale', 'distributor');
  storeId = await api.createOrganization(storeAdmin, 'Mart', 'contractor');
  otherId = await api.createOrganization(otherAdmin, 'Other Mart', 'contractor');
  clerk = await api.hireEmployee(storeId, storeAdmin, 'Clerk');
  // The supplier: rice by the box of 4, oil by the piece, sugar, and tea the store does not sell.
  const grocery = await dist()
    .post('/market/product-categories')
    .send({ name: 'Grocery' })
    .expect(201);
  riceId = await product(dist, {
    name: 'Rice 5kg',
    typeId: grocery.body.id,
    anchorPrice: 20000,
    caseQuantity: 4,
    sellUnit: 'both',
    barcodes: [{ barcode: '8801234500017' }],
  });
  await product(dist, {
    name: 'Oil 1L',
    anchorPrice: 5000,
    barcodes: [{ barcode: '8801234500024' }],
  });
  const sugar = await product(dist, { name: 'Sugar 1kg', anchorPrice: 3000 });
  await product(dist, { name: 'Tea', anchorPrice: 7000, barcodes: [{ barcode: '8801234500031' }] });
  // The store's own items: two by barcode, sugar matched by hand.
  await product(store, { name: 'My rice', barcodes: [{ barcode: '8801234500017' }] });
  await product(store, { name: 'My oil', barcodes: [{ barcode: '8801234500024' }] });
  const mySugar = await product(store, { name: 'My sugar' });
  await asOwner({ organizationId: storeId, userId: storeAdmin.userId }, (tx) =>
    tx.supplierProductMap.create({
      data: {
        organizationId: storeId,
        supplierOrgId: distId,
        supplierProductId: sugar,
        productId: mySugar,
      },
    }),
  );
  const applied = await store().post(`/organizations/${distId}/applications`).expect(201);
  await dist().post(`/applications/${applied.body.id}/approve`).expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

const manualCount = () =>
  asOwner({ organizationId: storeId, userId: null }, (tx) =>
    tx.customSupplier.count({ where: { organizationId: storeId } }),
  );

describe('turn a connected supplier into a Manual supplier', () => {
  const date = () => addDays(localDate('Asia/Seoul'), 2);

  it('checks permissions, the supplier and the body', async () => {
    await api.as(clerk, storeId).post(url()).send({}).expect(403);
    await api.as(otherAdmin, otherId).post(url()).send({}).expect(404);
    await store().post(url()).send({ name: '' }).expect(400);
    await store().post(url()).send({ extra: 1 }).expect(400);
    await store().post('/market/suppliers/not-a-uuid/to-manual').send({}).expect(400);
  });

  it('is refused while an order is open, and makes nothing', async () => {
    await store()
      .post('/orders')
      .send({
        providerId: distId,
        deliveryDate: date(),
        lines: [{ productId: riceId, quantity: 4 }],
      })
      .expect(201);
    const r = await store().post(url()).send({}).expect(409);
    expect(r.body.code ?? r.body.error?.code).toBe('OPEN_ORDERS');
    expect(await manualCount()).toBe(0);
    const saved = await dist()
      .put(`/deliveries/${storeId}/${date()}`)
      .send({ lines: [{ productId: riceId, deliveredQuantity: 4 }] })
      .expect(200);
    await dist().post(`/deliveries/${saved.body.id}/complete`).expect(200);
  });

  it('refuses a name already used by a Manual supplier', async () => {
    await store().post('/market/custom-suppliers').send({ name: 'Wholesale' }).expect(201);
    const r = await store().post(url()).send({}).expect(409);
    expect(r.body.code ?? r.body.error?.code).toBe('NAME_TAKEN');
  });

  it('copies the matched items with unit and price, then disconnects', async () => {
    await dist().post('/market/profile/logo').attach('file', PNG, 'logo.png').expect(200);
    const r = await store().post(url()).send({ name: 'Wholesale (manual)' }).expect(201);
    expect(r.body).toMatchObject({ name: 'Wholesale (manual)', items: 3 });
    const manual = await store()
      .get(`/market/custom-suppliers/${r.body.customSupplierId}`)
      .expect(200);
    // Decided 2026-12-26: its logo comes along.
    expect(manual.body.logoUrl).toEqual(expect.any(String));
    const lines = (
      manual.body.items as {
        productId?: string;
        name: string;
        supplierName: string | null;
        unit: string;
        unitsPerBox: number;
        price: number | null;
        piecePrice: number | null;
        alsoByPiece: boolean;
      }[]
    )
      .map((i) => [
        i.name,
        i.supplierName,
        i.unit,
        i.unitsPerBox,
        i.price,
        i.piecePrice,
        i.alsoByPiece,
      ])
      .sort();
    expect(lines).toEqual([
      ['My oil', 'Oil 1L', 'piece', 1, 5000, null, false],
      ['My rice', 'Rice 5kg', 'box', 4, 80000, 20000, true],
      ['My sugar', 'Sugar 1kg', 'piece', 1, 3000, null, false],
    ]);
    // Decided 2026-12-29 (issue 166): its categories come along; the rest is in Other.
    expect(manual.body.categories.map((c: { name: string }) => c.name)).toEqual(['Grocery']);
    const inGrocery = manual.body.items.filter(
      (i: { categoryId: string | null }) => i.categoryId === manual.body.categories[0].id,
    );
    expect(inGrocery.map((i: { name: string }) => i.name)).toEqual(['My rice']);
    // The supplier is disconnected: not orderable, listed under Disconnected.
    const gone = await store().get('/market/suppliers/disconnected').expect(200);
    expect(gone.body.items.map((i: { organization: { id: string } }) => i.organization.id)).toEqual(
      [distId],
    );
    await store()
      .post('/orders')
      .send({
        providerId: distId,
        deliveryDate: date(),
        lines: [{ productId: riceId, quantity: 4 }],
      })
      .expect((res) => expect(res.status).toBeGreaterThanOrEqual(400));
    const audit = await asOwner({ organizationId: storeId, userId: null }, (tx) =>
      tx.auditLog.findMany({
        where: {
          organizationId: storeId,
          action: { in: ['custom_supplier.from_supplier', 'contractor_link.disconnect'] },
        },
        select: { action: true, after: true },
      }),
    );
    expect(audit.map((a) => a.action).sort()).toEqual([
      'contractor_link.disconnect',
      'custom_supplier.from_supplier',
    ]);
    const source = await asOwner({ organizationId: storeId, userId: null }, (tx) =>
      tx.customSupplier.findUnique({
        where: { id: r.body.customSupplierId },
        select: { sourceOrgId: true },
      }),
    );
    expect(source?.sourceOrgId).toBe(distId);
    // Nothing is left to turn into a Manual supplier.
    await store().post(url()).send({}).expect(404);
  });
});
