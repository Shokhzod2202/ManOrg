/**
 * Decided 2026-12-29 (owner, issue 167): a Manual supplier's business details and documents, kept
 * by the store and shown to nobody else.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';
import { buildWorld, type World } from '../../helpers/world';

let app: INestApplication;
let api: Api;
let w: World;
let manager: Session & { membershipId: string };
let employee: Session;
let other: { admin: Session; id: string };
let at: string;
let supplierId: string;
let documentId: string;
const store = () => api.as(w.contractor.admin, w.contractor.id);
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const upload = (as = store(), path = at) =>
  as
    .post(`${path}/documents`)
    .field('kind', 'halal_certificate')
    .field('title', 'KMF certificate')
    .field('validUntil', '2027-06-30')
    .attach('file', PNG, 'a.png');

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
  manager = await api.hireEmployee(w.contractor.id, w.contractor.admin, 'Store Manager');
  employee = await api.hireEmployee(w.contractor.id, w.contractor.admin, 'Store Employee');
  await asOwner({ organizationId: w.contractor.id, userId: w.contractor.admin.userId }, (tx) =>
    tx.membership.updateMany({ where: { userId: manager.userId }, data: { manager: true } }),
  );
  const admin = await api.register('Other Admin');
  other = { admin, id: await api.createOrganization(admin, 'Other Mart', 'contractor') };
  const s = await store()
    .post('/market/custom-suppliers')
    .send({ name: 'KB Halal', phone: '010-1111-2222' })
    .expect(201);
  supplierId = s.body.id;
  at = `/market/custom-suppliers/${supplierId}`;
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe("a Manual supplier's details and documents", () => {
  it('starts with the phone it was made with and no documents', async () => {
    const r = await store().get(`${at}/documents`).expect(200);
    expect(r.body).toEqual({
      details: {
        businessNumber: null,
        representative: null,
        address: null,
        phone: '010-1111-2222',
        invoiceEmail: null,
      },
      documents: [],
      version: 1,
    });
  });

  it('keeps its business details, one version at a time, audited', async () => {
    const body = { businessNumber: '123-45-67890', invoiceEmail: 'tax@example.com' };
    await store().patch(`${at}/details`).send(body).expect(428);
    const r = await store().patch(`${at}/details`).set('If-Match', '1').send(body).expect(200);
    expect(r.body.details).toMatchObject({ ...body, phone: '010-1111-2222' });
    expect(r.body.version).toBe(2);
    await store().patch(`${at}/details`).set('If-Match', '1').send(body).expect(409);
    const cleared = await store()
      .patch(`${at}/details`)
      .set('If-Match', '2')
      .send({ invoiceEmail: '', address: ' ' })
      .expect(200);
    expect(cleared.body.details).toMatchObject({ invoiceEmail: null, address: null });
    for (const bad of [{ invoiceEmail: 'not an email' }, {}, { name: 'x' }])
      await store().patch(`${at}/details`).set('If-Match', '3').send(bad).expect(400);
    const audit = await auditFor(supplierId, {
      organizationId: w.contractor.id,
      userId: w.contractor.admin.userId,
    });
    expect(audit.filter((a) => a.action === 'custom_supplier.details')).toHaveLength(2);
  });

  it('files a document and takes one off; admins and Managers alike', async () => {
    const r = await upload(api.as(manager, w.contractor.id)).expect(201);
    documentId = r.body.id;
    expect(r.body).toMatchObject({
      kind: 'halal_certificate',
      title: 'KMF certificate',
      validUntil: '2027-06-30',
      fileType: 'image',
    });
    const second = await store()
      .post(`${at}/documents`)
      .field('kind', 'other')
      .field('title', 'Contract')
      .field('validUntil', '')
      .attach('file', Buffer.from('%PDF-1.4\n'), 'a.pdf')
      .expect(201);
    expect(second.body).toMatchObject({ fileType: 'pdf', validUntil: null });
    await store().post(`${at}/documents/${second.body.id}/remove`).expect(200);
    await store().post(`${at}/documents/${second.body.id}/remove`).expect(404);
    const list = await store().get(`${at}/documents`).expect(200);
    expect(list.body.documents.map((d: { id: string }) => d.id)).toEqual([documentId]);
    const audit = await auditFor(second.body.id, {
      organizationId: w.contractor.id,
      userId: w.contractor.admin.userId,
    });
    expect(audit.map((a) => a.action).sort()).toEqual([
      'custom_supplier_document.add',
      'custom_supplier_document.remove',
    ]);
  });

  it('refuses a missing file, a wrong one and a missing title', async () => {
    await store()
      .post(`${at}/documents`)
      .field('kind', 'other')
      .field('title', 'No file')
      .expect(400);
    await store()
      .post(`${at}/documents`)
      .field('kind', 'other')
      .field('title', 'Text')
      .attach('file', Buffer.from('text'), 'a.pdf')
      .expect(400);
    await store()
      .post(`${at}/documents`)
      .field('kind', 'other')
      .field('title', ' ')
      .attach('file', PNG, 'a.png')
      .expect(400);
  });

  it('is private to the store: not for staff, other stores or finders of a public supplier', async () => {
    const s = await store().get(at).expect(200);
    await store()
      .patch(at)
      .set('If-Match', String(s.body.version))
      .send({ public: true })
      .expect(200);
    for (const [as, status] of [
      [api.as(employee, w.contractor.id), 403],
      [api.as(w.a.admin, w.a.id), 403],
      [api.as(other.admin, other.id), 404],
    ] as const) {
      await as.get(`${at}/documents`).expect(status);
      await as.patch(`${at}/details`).set('If-Match', '9').send({ address: 'x' }).expect(status);
      await upload(as).expect(status);
      await as.post(`${at}/documents/${documentId}/remove`).expect(status);
    }
    const found = await api
      .as(other.admin, other.id)
      .get('/market/public-suppliers?q=KB Halal')
      .expect(200);
    expect(found.body.items).toHaveLength(1);
    expect(JSON.stringify(found.body)).not.toContain('123-45-67890');
  });
});
