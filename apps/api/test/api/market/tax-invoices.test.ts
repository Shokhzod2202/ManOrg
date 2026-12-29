/**
 * Decided 2026-12-29 (owner, issue 167): a store files the tax invoices its suppliers issued on
 * Hometax and compares them with what it paid, for Manual and connected suppliers.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { Api, auditFor, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';
import { buildWorld, type World } from '../../helpers/world';

let app: INestApplication;
let api: Api;
let w: World;
let manager: Session & { membershipId: string };
let manualId: string;
let invoiceId: string;
const store = () => api.as(w.contractor.admin, w.contractor.id);
const day = (n: number) => addDays(localDate('Asia/Seoul'), n);
const range = () => `?from=${day(-20)}&to=${day(0)}`;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const NUMBER = '20261215-41000012-ab345678';

function file(fields: Record<string, string>, as = store()) {
  let r = as.post('/market/tax-invoices');
  for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
  return r;
}
const manualInvoice = (more: Record<string, string> = {}) => ({
  supplierKind: 'manual',
  supplierId: manualId,
  issuedOn: day(-3),
  supplyAmount: '100000',
  vat: '10000',
  ...more,
});
async function compare(q = range()) {
  const r = await store().get(`/market/tax-invoices${q}`).expect(200);
  const of = (id: string) => r.body.items.find((i: { supplierId: string }) => i.supplierId === id);
  return { ...r.body, manual: of(manualId), connected: of(w.a.id) };
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
  manager = await api.hireEmployee(w.contractor.id, w.contractor.admin, 'Store Manager');
  await asOwner({ organizationId: w.contractor.id, userId: w.contractor.admin.userId }, (tx) =>
    tx.membership.updateMany({ where: { userId: manager.userId }, data: { manager: true } }),
  );
  const s = await store().post('/market/custom-suppliers').send({ name: 'KB Halal' }).expect(201);
  manualId = s.body.id;
  await store()
    .put(`/market/custom-suppliers/${manualId}/finance/start`)
    .set('If-Match', '1')
    .send({ startedOn: day(-60), openingBalance: 500_000 })
    .expect(200);
  for (const [amount, paidOn] of [
    ['150000', day(-5)],
    ['40000', day(-40)],
  ] as const)
    await store()
      .post(`/market/custom-suppliers/${manualId}/payments`)
      .field('amount', amount)
      .field('paidOn', paidOn)
      .expect(201);
  // What the connected supplier approved, on its own books.
  await asOwner({ organizationId: w.a.id, userId: w.a.admin.userId }, async (tx) => {
    const base = {
      organizationId: w.a.id,
      contractorOrgId: w.contractor.id,
      submittedById: w.contractor.admin.userId,
      submittedAmount: 70_000,
      paymentDate: new Date(`${day(-4)}T00:00:00Z`),
    };
    await tx.payment.create({ data: { ...base, status: 'approved', approvedAmount: 66_000 } });
    await tx.payment.create({ data: { ...base, status: 'pending' } });
  });
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('tax invoices next to what was paid', () => {
  it('shows what was paid in the days and that nothing is invoiced yet', async () => {
    const c = await compare();
    expect(c.manual).toMatchObject({
      kind: 'manual',
      name: 'KB Halal',
      paid: 150_000,
      invoiced: 0,
      difference: 150_000,
      invoices: [],
    });
    // Only what the supplier approved counts as paid.
    expect(c.connected).toMatchObject({ kind: 'connected', paid: 66_000, difference: 66_000 });
    expect(c.totals).toMatchObject({ paid: 216_000, invoiced: 0, difference: 216_000 });
    expect((await compare(`?from=${day(-50)}&to=${day(0)}`)).manual.paid).toBe(190_000);
  });

  it('files one from a Manual supplier, with its number and a file', async () => {
    const res = await file(manualInvoice({ approvalNumber: NUMBER, note: 'December' }))
      .attach('file', PNG, 'invoice.png')
      .expect(201);
    invoiceId = res.body.id;
    expect(res.body).toMatchObject({
      supplierKind: 'manual',
      supplierId: manualId,
      issuedOn: day(-3),
      supplyAmount: 100_000,
      vat: 10_000,
      total: 110_000,
      approvalNumber: '2026121541000012AB345678',
      note: 'December',
      removed: false,
      version: 1,
    });
    expect(res.body.fileUrl).toContain('.document.');
    expect((await compare()).manual).toMatchObject({ invoiced: 110_000, difference: 40_000 });
  });

  it('files one from a connected supplier, VAT-free goods without VAT', async () => {
    const res = await file({
      supplierKind: 'connected',
      supplierId: w.a.id,
      issuedOn: day(-2),
      supplyAmount: '66000',
      approvalNumber: '',
      note: '',
    }).expect(201);
    expect(res.body).toMatchObject({ vat: 0, total: 66_000, approvalNumber: null, note: null });
    const c = await compare();
    expect(c.connected.difference).toBe(0);
    expect(c.totals).toMatchObject({ paid: 216_000, invoiced: 176_000, vat: 10_000 });
    // The supplier's side never sees it.
    await api.as(w.a.admin, w.a.id).get(`/market/tax-invoices${range()}`).expect(403);
  });

  it('keeps the same Hometax number once, however it is typed or sent', async () => {
    const again = await file(manualInvoice({ approvalNumber: '2026121541000012ab345678' }));
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ALREADY_FILED');
    const other = '20261215-41000012-CC345678';
    const both = await Promise.all([
      file(manualInvoice({ approvalNumber: other, supplyAmount: '1', vat: '0' })),
      file(manualInvoice({ approvalNumber: other, supplyAmount: '1', vat: '0' })),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    const made = both.find((r) => r.status === 201)!.body;
    const at = `/market/tax-invoices/${made.id}`;
    await store().patch(at).set('If-Match', '1').send({ approvalNumber: NUMBER }).expect(409);
    await store().post(`${at}/remove`).set('If-Match', '1').expect(200);
    expect((await compare()).manual.invoiced).toBe(110_000);
  });

  it('corrects, removes and restores, audited, and a reducing correction is negative', async () => {
    const at = `/market/tax-invoices/${invoiceId}`;
    await store().patch(at).send({ vat: 0 }).expect(428);
    const edited = await store()
      .patch(at)
      .set('If-Match', '1')
      .send({ supplyAmount: 120_000, vat: 12_000 })
      .expect(200);
    await store().patch(at).set('If-Match', '1').send({ vat: 0 }).expect(409);
    const less = await file(manualInvoice({ supplyAmount: '-10000', vat: '-1000' })).expect(201);
    expect(less.body.total).toBe(-11_000);
    expect((await compare()).manual.invoiced).toBe(121_000);
    const gone = await store()
      .post(`${at}/remove`)
      .set('If-Match', String(edited.body.version))
      .expect(200);
    const v = String(gone.body.version);
    expect((await compare()).manual).toMatchObject({ invoiced: -11_000 });
    await store().patch(at).set('If-Match', v).send({ vat: 0 }).expect(409);
    await store().post(`${at}/restore`).set('If-Match', v).expect(200);
    await store().post(`${at}/file`).attach('file', PNG, 'new.png').expect(200);
    await store().post(`${at}/file`).expect(400);
    const audit = await auditFor(invoiceId, {
      organizationId: w.contractor.id,
      userId: w.contractor.admin.userId,
    });
    expect(audit.map((a) => a.action).sort()).toEqual(
      ['add', 'file', 'remove', 'restore', 'update'].map((a) => `supplier_tax_invoice.${a}`),
    );
  });

  it('refuses bad amounts, days, numbers, files and suppliers that are not the store’s', async () => {
    await file(manualInvoice({ supplyAmount: '0' })).expect(400);
    await file(manualInvoice({ supplyAmount: '1.5' })).expect(400);
    await file(manualInvoice({ issuedOn: day(1) })).expect(400);
    await file(manualInvoice({ approvalNumber: '123' })).expect(400);
    await file(manualInvoice()).attach('file', Buffer.from('text'), 'a.pdf').expect(400);
    await file(manualInvoice({ supplierId: w.a.id })).expect(404);
    await file(manualInvoice({ supplierKind: 'connected', supplierId: w.b.id })).expect(404);
    await store().get('/market/tax-invoices').expect(400);
    await store()
      .get(`/market/tax-invoices?from=${day(0)}&to=${day(-1)}`)
      .expect(400);
  });

  it('is for admins of that store only, not its Manager', async () => {
    const at = `/market/tax-invoices/${invoiceId}`;
    const tries = (as: ReturnType<Api['as']>) => [
      file(manualInvoice(), as),
      as.patch(at).set('If-Match', '1').send({ vat: 0 }),
      as.post(`${at}/file`).attach('file', PNG, 'a.png'),
      as.post(`${at}/remove`).set('If-Match', '1'),
      as.post(`${at}/restore`).set('If-Match', '1'),
    ];
    const mgr = api.as(manager, w.contractor.id);
    await mgr.get(`/market/tax-invoices${range()}`).expect(403);
    for (const r of tries(mgr)) expect((await r).status).toBe(403);
    const outsider = await api.register('Other Admin');
    const otherId = await api.createOrganization(outsider, 'Other Mart', 'contractor');
    const other = api.as(outsider, otherId);
    for (const r of tries(other)) expect((await r).status).toBe(404);
    const theirs = await other.get(`/market/tax-invoices${range()}`).expect(200);
    expect(theirs.body.items).toEqual([]);
  });
});
