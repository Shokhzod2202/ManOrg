/**
 * Decided 2026-12-08 (owner): a store's page for each supplier: starred products, chat with the
 * supplier, and documents both sides share. A store's business details change at a supplier only
 * when the supplier accepts. Only linked partners see any of it; nothing is deleted.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, PNG, type Session } from '../../helpers/app';
import { disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let distAdmin: Session;
let storeAdmin: Session;
let otherAdmin: Session;
let distId: string;
let storeId: string;
let otherId: string;
let riceId: string;

const dist = () => api.as(distAdmin, distId);
const store = () => api.as(storeAdmin, storeId);
const other = () => api.as(otherAdmin, otherId);
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n');

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  distAdmin = await api.register('Dist Admin');
  storeAdmin = await api.register('Store Admin');
  otherAdmin = await api.register('Other Store');
  distId = await api.createOrganization(distAdmin, 'Istanbul Foods', 'distributor');
  storeId = await api.createOrganization(storeAdmin, 'Itaewon Halal Mart', 'contractor');
  otherId = await api.createOrganization(otherAdmin, 'Other Mart', 'contractor');
  const applied = await store().post(`/organizations/${distId}/applications`).expect(201);
  await dist().post(`/applications/${applied.body.id}/approve`).expect(200);
  const rice = await dist()
    .post('/market/products')
    .send({ name: 'Basmati rice 5 kg', anchorPrice: 20000 })
    .expect(201);
  riceId = rice.body.id;
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('starred products', () => {
  it('stars and unstars a product in the catalog', async () => {
    const before = await store().get(`/market/suppliers/${distId}/catalog`).expect(200);
    expect(before.body.items[0]).toMatchObject({ id: riceId, starred: false });
    await store()
      .put(`/market/suppliers/${distId}/catalog/${riceId}/star`)
      .send({ starred: true })
      .expect(200);
    const after = await store().get(`/market/suppliers/${distId}/catalog`).expect(200);
    expect(after.body.items[0].starred).toBe(true);
    await store()
      .put(`/market/suppliers/${distId}/catalog/${riceId}/star`)
      .send({ starred: false })
      .expect(200);
    const off = await store().get(`/market/suppliers/${distId}/catalog`).expect(200);
    expect(off.body.items[0].starred).toBe(false);
  });

  it('refuses a store that does not buy from the supplier', async () => {
    await other()
      .put(`/market/suppliers/${distId}/catalog/${riceId}/star`)
      .send({ starred: true })
      .expect(404);
  });
});

describe('chat', () => {
  it('sends text and a photo both ways, with unread counts and a notification', async () => {
    const first = await store()
      .post(`/market/partners/${distId}/messages`)
      .send({ body: 'Do you have chickpeas?' })
      .expect(201);
    expect(first.body).toMatchObject({ mine: true, body: 'Do you have chickpeas?' });

    const chats = await dist().get('/market/chats').expect(200);
    expect(chats.body.items[0]).toMatchObject({
      partnerId: storeId,
      partnerName: 'Itaewon Halal Mart',
      unread: 1,
      last: { body: 'Do you have chickpeas?', mine: false, photo: false },
    });
    const notes = await api.as(distAdmin).get('/notifications').expect(200);
    expect(notes.body.items.map((n: { type: string }) => n.type)).toContain('chat.message');

    const photo = await dist().post('/market/chat-images').attach('file', PNG, 'p.png').expect(201);
    await dist()
      .post(`/market/partners/${storeId}/messages`)
      .send({ body: 'Yes, here they are', imageKey: photo.body.imageKey })
      .expect(201);
    const thread = await store().get(`/market/partners/${distId}/messages`).expect(200);
    expect(thread.body.items).toHaveLength(2);
    expect(thread.body.items[1]).toMatchObject({
      mine: false,
      body: 'Yes, here they are',
      senderName: 'Dist Admin',
    });
    expect(thread.body.items[1].imageUrl).toEqual(expect.any(String));

    expect((await store().get('/market/chats').expect(200)).body.items[0].unread).toBe(1);
    await store().post(`/market/partners/${distId}/messages/read`).expect(200);
    expect((await store().get('/market/chats').expect(200)).body.items[0].unread).toBe(0);
  });

  it('refuses an empty message and a photo from another organization', async () => {
    await store().post(`/market/partners/${distId}/messages`).send({ body: ' ' }).expect(400);
    const theirs = await other().post('/market/chat-images').attach('file', PNG, 'x.png');
    expect(theirs.status).toBe(201);
    await store()
      .post(`/market/partners/${distId}/messages`)
      .send({ imageKey: theirs.body.imageKey })
      .expect(400);
  });

  it('keeps the chat between the two partners', async () => {
    await other().get(`/market/partners/${distId}/messages`).expect(404);
    await other().post(`/market/partners/${distId}/messages`).send({ body: 'hi' }).expect(404);
    expect((await other().get('/market/chats').expect(200)).body.items).toEqual([]);
  });
});

describe('documents and business details', () => {
  it('shares documents with partners only, and removing one keeps the row', async () => {
    const file = await dist().post('/market/document-files').attach('file', PDF, 'reg.pdf');
    expect(file.status).toBe(201);
    const doc = await dist()
      .post('/market/documents')
      .send({
        kind: 'business_registration',
        title: 'Business registration',
        fileKey: file.body.fileKey,
      })
      .expect(201);
    expect(doc.body).toMatchObject({ kind: 'business_registration', fileType: 'pdf' });
    await dist()
      .patch('/market/profile')
      .set('If-Match', '1')
      .send({ businessNumber: '123-45-67890', invoiceEmail: 'tax@istanbul.test' })
      .expect(200);

    const shared = await store().get(`/market/partners/${distId}/shared`).expect(200);
    expect(shared.body).toMatchObject({
      role: 'buyer',
      partner: { name: 'Istanbul Foods', businessNumber: '123-45-67890' },
      buyerDetails: { businessName: 'Itaewon Halal Mart' },
      buyerDetailsAccepted: false,
    });
    expect(shared.body.documents).toHaveLength(1);
    await other().get(`/market/partners/${distId}/shared`).expect(404);

    await dist().post(`/market/documents/${doc.body.id}/remove`).expect(200);
    expect((await store().get(`/market/partners/${distId}/shared`)).body.documents).toEqual([]);
    const log = await auditFor(doc.body.id, { organizationId: distId, userId: distAdmin.userId });
    expect(log.map((l) => l.action)).toEqual(['document.add', 'document.remove']);
  });

  it('refuses a file that is not a PDF or picture', async () => {
    await store()
      .post('/market/document-files')
      .attach('file', Buffer.from('hello'), 'x.txt')
      .expect(400);
  });

  it('changes the store details only when the supplier accepts', async () => {
    const details = {
      businessName: 'Itaewon Halal Mart Co.',
      businessNumber: '220-81-12345',
      representative: 'Sam Kim',
      address: 'Itaewon-ro 1',
      phone: '010-1234-5678',
      invoiceEmail: 'books@mart.test',
    };
    const req = await store()
      .post(`/market/partners/${distId}/detail-changes`)
      .send({ details })
      .expect(201);
    expect(req.body.status).toBe('pending');
    await store().post(`/market/partners/${distId}/detail-changes`).send({ details }).expect(409);
    // The seller cannot ask the buyer; the buyer cannot decide.
    await dist().post(`/market/partners/${storeId}/detail-changes`).send({ details }).expect(403);
    await store()
      .post(`/market/detail-changes/${req.body.id}/decide`)
      .send({ accept: true })
      .expect(403);

    const waiting = await dist().get(`/market/partners/${storeId}/shared`).expect(200);
    expect(waiting.body).toMatchObject({
      role: 'seller',
      buyerDetails: { businessName: 'Itaewon Halal Mart' },
      changes: [{ id: req.body.id, status: 'pending' }],
    });

    await dist()
      .post(`/market/detail-changes/${req.body.id}/decide`)
      .send({ accept: true })
      .expect(200);
    await dist()
      .post(`/market/detail-changes/${req.body.id}/decide`)
      .send({ accept: false })
      .expect(409);
    const now = await store().get(`/market/partners/${distId}/shared`).expect(200);
    expect(now.body).toMatchObject({ buyerDetails: details, buyerDetailsAccepted: true });
    const notes = await api.as(storeAdmin).get('/notifications').expect(200);
    expect(notes.body.items.map((n: { type: string }) => n.type)).toContain(
      'partner.details.decided',
    );
  });

  it('a turned-down request leaves the details as they were', async () => {
    const req = await store()
      .post(`/market/partners/${distId}/detail-changes`)
      .send({ details: { businessName: 'Typo Mart' } })
      .expect(201);
    await dist()
      .post(`/market/detail-changes/${req.body.id}/decide`)
      .send({ accept: false, note: 'Please send the certificate first.' })
      .expect(200);
    const now = await store().get(`/market/partners/${distId}/shared`).expect(200);
    expect(now.body.buyerDetails.businessName).toBe('Itaewon Halal Mart Co.');
    expect(now.body.changes[0]).toMatchObject({
      status: 'rejected',
      note: 'Please send the certificate first.',
    });
  });
});
