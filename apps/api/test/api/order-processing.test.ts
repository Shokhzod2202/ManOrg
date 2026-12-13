import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../src/common/time';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

/**
 * Decided 2026-12-10 (owner): a distributor processes each order on its own page: Process moves
 * it from New orders to Open orders; the page sets the expected time, the driver and loader, shows
 * the pick list and downloads the order's invoice. Employees get work roles (driver, loader,
 * picker) to choose from.
 */
let app: INestApplication;
let api: Api;
type Org = { id: string; admin: Session };
let dist: Org;
let other: Org;
let shop: Org;
let driver: Session & { membershipId: string };
let loader: Session & { membershipId: string };
let orderId = '';
let version = 0;
const d = () => api.as(dist.admin, dist.id);
const day = addDays(localDate('Asia/Seoul'), 3);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  const org = async (name: string, type: 'distributor' | 'contractor') => {
    const admin = await api.register(`${name} Admin`);
    return { id: await api.createOrganization(admin, name, type), admin };
  };
  dist = await org('Halal Wholesale', 'distributor');
  other = await org('Other Wholesale', 'distributor');
  shop = await org('Mezana Market', 'contractor');
  driver = await api.hireEmployee(dist.id, dist.admin, 'Driver Dilshod');
  loader = await api.hireEmployee(dist.id, dist.admin, 'Loader Laziz');
  const rice = (
    await d()
      .post('/market/products')
      .send({
        name: 'Rice 5kg',
        anchorPrice: 1000,
        productCode: 'R-5',
        caseQuantity: 4,
        sellUnit: 'both',
      })
      .expect(201)
  ).body.id;
  await asOwner({ organizationId: dist.id, userId: dist.admin.userId }, (tx) =>
    tx.contractorLink.create({
      data: {
        organizationId: dist.id,
        contractorOrgId: shop.id,
        status: 'approved',
        requestedById: shop.admin.userId,
        cutoffDaysBefore: 1,
        cutoffTime: '23:59',
      },
    }),
  );
  const placed = await api
    .as(shop.admin, shop.id)
    .post('/orders')
    .send({ providerId: dist.id, deliveryDate: day, lines: [{ productId: rice, quantity: 10 }] })
    .expect(201);
  orderId = placed.body.id;
  version = placed.body.version;
  expect(placed.body).toMatchObject({ processingAt: null, driver: null, delivery: null });
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('work roles', () => {
  it('an admin marks who drives and loads; checked and audited', async () => {
    const m = await d().get(`/members?status=active`).expect(200);
    const row = m.body.items.find((x: { user: { id: string } }) => x.user.id === driver.userId);
    await d()
      .patch(`/members/${row.id}`)
      .set('If-Match', String(row.version))
      .send({ workRoles: ['pilot'] })
      .expect(400);
    await api
      .as(driver, dist.id)
      .patch(`/members/${row.id}`)
      .set('If-Match', String(row.version))
      .send({ workRoles: ['driver'] })
      .expect(403);
    const res = await d()
      .patch(`/members/${row.id}`)
      .set('If-Match', String(row.version))
      .send({ workRoles: ['driver', 'driver'] })
      .expect(200);
    expect(res.body.workRoles).toEqual(['driver']);
    const audit = await auditFor(row.id, { organizationId: dist.id, userId: dist.admin.userId });
    expect(audit.at(-1)!.action).toBe('membership.work_roles');
  });
});

describe('processing an order', () => {
  it('only the distributor’s admins process it', async () => {
    await api.as(driver, dist.id).post(`/orders/${orderId}/process`).expect(403);
    await api.as(shop.admin, shop.id).post(`/orders/${orderId}/process`).expect(403);
    await api.as(other.admin, other.id).post(`/orders/${orderId}/process`).expect(404);
    await d().post(`/orders/not-an-id/process`).expect(400);
  });

  it('Process moves it to open orders, once, audited', async () => {
    const res = await d().post(`/orders/${orderId}/process`).expect(200);
    expect(res.body.processingAt).not.toBeNull();
    const again = await d().post(`/orders/${orderId}/process`).expect(200);
    expect(again.body.processingAt).toBe(res.body.processingAt);
    version = again.body.version;
    const audit = await auditFor(orderId, { organizationId: dist.id, userId: dist.admin.userId });
    expect(audit.filter((a) => a.action === 'order.process')).toHaveLength(1);
  });

  it('sets the expected time, driver and loader; they and the store are told', async () => {
    const url = `/orders/${orderId}/handling`;
    await d().patch(url).send({ version }).expect(400);
    await d().patch(url).send({ version, expectedTime: '25:00' }).expect(400);
    await d().patch(url).send({ version, driverId: shop.admin.userId }).expect(400);
    await d()
      .patch(url)
      .send({ version: version + 5, expectedTime: '10:30' })
      .expect(409);
    const res = await d()
      .patch(url)
      .send({
        version,
        expectedTime: '10:30',
        driverId: driver.userId,
        loaderId: loader.userId,
      })
      .expect(200);
    expect(res.body).toMatchObject({
      expectedTime: '10:30',
      driver: { id: driver.userId, name: 'Driver Dilshod' },
      loader: { id: loader.userId, name: 'Loader Laziz' },
    });
    const told = (u: Session, type: string) =>
      asOwner({ organizationId: dist.id, userId: u.userId }, (tx) =>
        tx.notification.findMany({ where: { userId: u.userId, type } }),
      );
    expect((await told(driver, 'order.assigned'))[0]!.payload).toMatchObject({
      orderId,
      job: 'driver',
      storeName: 'Mezana Market',
    });
    expect((await told(loader, 'order.assigned'))[0]!.payload).toMatchObject({ job: 'loader' });
    expect((await told(shop.admin, 'order.expected_time'))[0]!.payload).toMatchObject({
      time: '10:30',
      deliveryDate: day,
    });
    const audit = await auditFor(orderId, { organizationId: dist.id, userId: dist.admin.userId });
    expect(audit.at(-1)).toMatchObject({
      action: 'order.handling',
      before: { expectedTime: null, driverId: null },
      after: { expectedTime: '10:30', driverId: driver.userId },
    });
    // The store sees the time but not who works for the distributor.
    const seen = await api.as(shop.admin, shop.id).get(`/orders/${orderId}`).expect(200);
    expect(seen.body).toMatchObject({ expectedTime: '10:30', driver: null, loader: null });
  });

  it('gives the pick list with code, amount and whole boxes', async () => {
    await api.as(shop.admin, shop.id).get(`/orders/${orderId}/pick-list`).expect(403);
    const res = await d().get(`/orders/${orderId}/pick-list`).expect(200);
    expect(res.body).toEqual({
      orderId,
      deliveryDate: day,
      items: [
        {
          productId: expect.any(String),
          code: 'R-5',
          barcode: null,
          name: 'Rice 5kg',
          quantity: 10,
          caseQuantity: 4,
          boxes: 2,
          loose: 2,
        },
      ],
    });
  });

  it('gives each line its oldest unit barcode, never a box one (decided 2026-12-11)', async () => {
    const first = await d().get(`/orders/${orderId}/pick-list`).expect(200);
    const productId = first.body.items[0].productId as string;
    const at = (s: number) => new Date(Date.UTC(2026, 11, 1, 0, 0, s));
    await asOwner({ organizationId: dist.id, userId: dist.admin.userId }, async (tx) => {
      // A box barcode only: still no barcode to copy, since its scan counts 4 units.
      await tx.productBarcode.create({
        data: {
          organizationId: dist.id,
          productId,
          barcode: '8800000000040',
          unitsPerScan: 4,
          createdAt: at(0),
        },
      });
    });
    const boxOnly = await d().get(`/orders/${orderId}/pick-list`).expect(200);
    expect(boxOnly.body.items[0]).toMatchObject({ barcode: null, quantity: 10 });
    await asOwner({ organizationId: dist.id, userId: dist.admin.userId }, async (tx) => {
      await tx.productBarcode.create({
        data: { organizationId: dist.id, productId, barcode: '8800000000019', createdAt: at(2) },
      });
      await tx.productBarcode.create({
        data: { organizationId: dist.id, productId, barcode: '8800000000002', createdAt: at(1) },
      });
    });
    const res = await d().get(`/orders/${orderId}/pick-list`).expect(200);
    expect(res.body.items[0]).toMatchObject({ barcode: '8800000000002', quantity: 10 });
  });

  it('downloads the order’s invoice estimate as a PDF', async () => {
    await api.as(other.admin, other.id).get(`/orders/${orderId}/invoice.pdf`).expect(404);
    await d().get(`/orders/${orderId}/invoice.pdf?lang=fr`).expect(400);
    const res = await d()
      .get(`/orders/${orderId}/invoice.pdf?lang=ko`)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/ORD-\d{8}-[0-9A-F]{4}\.pdf/);
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });
});
