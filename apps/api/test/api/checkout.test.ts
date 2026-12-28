/**
 * Decided 2026-12-09 (owner, docs/client/MANUAL.md): clients buy in a store with their own phone,
 * pay by transfer or coupon, and show a one-time QR pass that store staff check.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassToken } from '../../src/checkout/core';
import {
  SCANS_PER_HOUR,
  UnregisteredScansService,
} from '../../src/checkout/unregistered-scans.service';
import { Api, auditFor, createTestApp, PNG, type Session } from '../helpers/app';
import { asApp, asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

let app: INestApplication;
let api: Api;
let owner: Session;
let staff: Session;
let otherAdmin: Session;
let storeId: string;
let store2Id: string;
let otherId: string;
let client: Session;
let client2: Session;
let cola: string;
let samsa: string;
let beef: string;

let token: string;

const adm = () => api.as(owner, storeId);
const emp = () => api.as(staff, storeId);
const cl = (s: Session = client) => api.as(s);
/** What the store told a client (decided 2026-12-10: clients hear back, also on the store bot). */
const clientNotices = (s: Session, type: string) =>
  asOwner({ organizationId: storeId, userId: s.userId }, (tx) =>
    tx.notification.findMany({ where: { userId: s.userId, organizationId: storeId, type } }),
  );
const LABEL = '2000070119006'; // item 0007, 11,900 won

async function signUp(name: string, phone: string): Promise<Session> {
  const email = `${name.toLowerCase().replace(/\W+/g, '.')}@client.test`;
  const res = await api.http
    .post('/api/v1/client/auth/sign-up')
    .send({ name, email, password: 'Password123!', phone })
    .expect(201);
  return {
    userId: res.body.user.id,
    email,
    name,
    accessToken: res.body.tokens.accessToken,
    refreshToken: res.body.tokens.refreshToken,
  };
}

async function product(name: string, price: number | null, barcode?: string, picture = false) {
  let imageKey: string | undefined;
  if (picture) {
    imageKey = (await adm().post('/market/product-images').attach('file', PNG, 'p.png').expect(201))
      .body.imageKey;
  }
  const res = await adm()
    .post('/market/products')
    .send({
      name,
      ...(price ? { anchorPrice: price } : {}),
      ...(barcode ? { barcodes: [{ barcode }] } : {}),
      ...(imageKey ? { imageKey } : {}),
    })
    .expect(201);
  return res.body.id as string;
}

async function stockOf(productId: string) {
  const rows = (await adm().get('/market/stock').expect(200)).body.items;
  return rows.find((r: { productId: string }) => r.productId === productId)?.onHand ?? 0;
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  owner = await api.register('Store Owner');
  otherAdmin = await api.register('Other Owner');
  storeId = await api.createOrganization(owner, 'Halal Mart', 'contractor');
  store2Id = await api.createOrganization(owner, 'Halal Mart 2', 'contractor');
  otherId = await api.createOrganization(otherAdmin, 'Other Mart', 'contractor');
  staff = await api.hireEmployee(storeId, owner, 'Cashier');
  cola = await product('Cola', 2000, '8801234567893');
  samsa = await product('Samsa', 3000, undefined, true);
  beef = await product('Beef leg', null, '0007');
  await product('Loose onions', null, '8800000000017');
  await adm()
    .post('/market/stock/receive')
    .send({ lines: [{ productId: cola, quantity: 10 }] })
    .expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('AUTH-1 to AUTH-4: client accounts', () => {
  it('needs name, password and a Korean mobile number', async () => {
    const base = { name: 'A', email: 'a@client.test', password: 'Password123!' };
    await api.http.post('/api/v1/client/auth/sign-up').send(base).expect(400);
    const bad = await api.http
      .post('/api/v1/client/auth/sign-up')
      .send({ ...base, phone: '02-123-4567' })
      .expect(400);
    expect(bad.body.error?.fields ?? bad.body.fields).toBeTruthy();
    client = await signUp('Dilnoza', '010-1234-5678');
    client2 = await signUp('Bekzod', '+82 10 9876 5432');
    const me = await cl().get('/client/me').expect(200);
    expect(me.body).toMatchObject({
      name: 'Dilnoza',
      phone: '+821012345678',
      phoneVerified: false,
    });
  });

  it('allows one account per phone and per email', async () => {
    const dupPhone = await api.http
      .post('/api/v1/client/auth/sign-up')
      .send({ name: 'X', email: 'x@client.test', password: 'Password123!', phone: '01012345678' })
      .expect(409);
    expect(dupPhone.body.code ?? dupPhone.body.error?.code).toBe('PHONE_TAKEN');
    await api.http
      .post('/api/v1/client/auth/sign-up')
      .send({ name: 'X', email: client.email, password: 'Password123!', phone: '01011112222' })
      .expect(409);
  });

  it('signs in with the ordinary sign-in', async () => {
    await api.http
      .post('/api/v1/auth/login')
      .send({ email: client.email, password: 'Password123!' })
      .expect(200);
  });

  // Decided 2026-12-18 (owner): sign in with the mobile number too; email is optional.
  it('signs in with the mobile number and password, in any written form', async () => {
    for (const phone of ['010-1234-5678', '01012345678', '+82 10 1234 5678']) {
      const r = await api.http
        .post('/api/v1/client/auth/sign-in')
        .send({ phone, password: 'Password123!' })
        .expect(200);
      expect(r.body.user.id).toBe(client.userId);
      expect(r.body.tokens.accessToken).toBeTruthy();
    }
  });

  it('gives one answer for a wrong password and an unknown number', async () => {
    const wrong = await api.http
      .post('/api/v1/client/auth/sign-in')
      .send({ phone: '010-1234-5678', password: 'Wrong-password-1' })
      .expect(401);
    const unknown = await api.http
      .post('/api/v1/client/auth/sign-in')
      .send({ phone: '010-0000-0001', password: 'Password123!' })
      .expect(401);
    expect(wrong.body).toEqual(unknown.body);
    await api.http
      .post('/api/v1/client/auth/sign-in')
      .send({ phone: '02-123-4567', password: 'x' })
      .expect(400);
    await api.http.post('/api/v1/client/auth/sign-in').send({ phone: '010-1234-5678' }).expect(400);
    await api.http
      .post('/api/v1/client/auth/sign-in')
      .send({ phone: '010-1234-5678', password: 'x', email: client.email })
      .expect(400);
  });

  it('takes a password of 8 characters and refuses 7, as the form says (owner, 2026-12-28)', async () => {
    const send = (password: string) =>
      api.http
        .post('/api/v1/client/auth/sign-up')
        .send({ name: 'Eight', email: '', password, phone: '010-8888-0008' });
    const short = await send('1234567').expect(400);
    expect(short.body.error.fields.password).toEqual(['Use at least 8 characters.']);
    await send('12345678').expect(201);
  });

  it('signs up without an email and signs in by phone; the number lookup reveals nothing else', async () => {
    const res = await api.http
      .post('/api/v1/client/auth/sign-up')
      .send({ name: 'Malika', email: '', password: 'Password123!', phone: '010-4444-7777' })
      .expect(201);
    expect(res.body.user).toMatchObject({ name: 'Malika', email: null });
    const signedIn = await api.http
      .post('/api/v1/client/auth/sign-in')
      .send({ phone: '01044447777', password: 'Password123!' })
      .expect(200);
    const malika = {
      userId: res.body.user.id as string,
      email: '',
      name: 'Malika',
      accessToken: signedIn.body.tokens.accessToken as string,
      refreshToken: signedIn.body.tokens.refreshToken as string,
    };
    const me = (await cl(malika).get('/client/me').expect(200)).body;
    expect(me).toMatchObject({ name: 'Malika', email: null, phone: '+821044447777' });
    const rows = await auditFor(malika.userId, { organizationId: null, userId: malika.userId });
    expect(rows.find((r) => r.action === 'client.sign_up')?.after).toMatchObject({
      email: null,
      phone: '+821044447777',
    });
    // The lookup rule shows only the row with the number set for that one transaction: without
    // it a signed-in client reads only their own profile; with it, only that number's row.
    const visible = await asApp({ organizationId: null, userId: malika.userId }, (tx) =>
      tx.clientProfile.findMany({ select: { phone: true } }),
    );
    expect(visible.map((v) => v.phone)).toEqual(['+821044447777']);
    const byNumber = await asApp({ organizationId: null, userId: null }, async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.phone_sign_in', '+821012345678', true)`;
      return tx.clientProfile.findMany({ select: { phone: true } });
    });
    expect(byNumber.map((v) => v.phone)).toEqual(['+821012345678']);
    const none = await asApp({ organizationId: null, userId: null }, (tx) =>
      tx.clientProfile.findMany({ select: { phone: true } }),
    );
    expect(none).toEqual([]);
    // Leaving email out works too; a second account cannot take the same number.
    await api.http
      .post('/api/v1/client/auth/sign-up')
      .send({ name: 'Other', password: 'Password123!', phone: '010-4444-7777' })
      .expect(409);
  });

  it('changes the phone number, audited', async () => {
    await cl().patch('/client/me').send({ phone: '010-5555-6666' }).expect(200);
    const rows = await auditFor(client.userId, { organizationId: null, userId: client.userId });
    const change = rows.find((r) => r.action === 'client.update');
    expect(change?.before).toMatchObject({ phone: '+821012345678' });
    expect(change?.after).toMatchObject({ phone: '+821055556666' });
  });

  it('a client has no store powers, and staff cannot shop as a client', async () => {
    await cl().get('/checkout/transfers').set('X-Organization-Id', storeId).expect(404);
    await api.as(owner).get('/client/stores').expect(403);
  });

  // Decided 2026-12-10 (owner): a store or bakery account shops with its own sign-in.
  it('a store account starts shopping after signing in, audited', async () => {
    await api.http
      .post('/api/v1/client/me/start-shopping')
      .send({ phone: '010-8888-1212' })
      .expect(401);
    await api.as(owner).post('/client/me/start-shopping').send({}).expect(400);
    // The client's number is taken.
    await api
      .as(owner)
      .post('/client/me/start-shopping')
      .send({ phone: '010-5555-6666' })
      .expect(409);
    const me = await api
      .as(owner)
      .post('/client/me/start-shopping')
      .send({ phone: '010-8888-1212' })
      .expect(200);
    expect(me.body).toMatchObject({ phone: '+821088881212', email: owner.email });
    // Again: nothing changes.
    await api
      .as(owner)
      .post('/client/me/start-shopping')
      .send({ phone: '010-8888-3434' })
      .expect(200);
    expect((await api.as(owner).get('/client/me').expect(200)).body.phone).toBe('+821088881212');
    await api.as(owner).get('/client/stores').expect(200);
    const rows = await auditFor(owner.userId, { organizationId: null, userId: owner.userId });
    expect(rows.filter((r) => r.action === 'client.start_shopping')).toHaveLength(1);
    // Store powers stay as they were.
    await adm().get('/checkout/transfers').expect(200);
  });
});

describe('HC-2 to HC-4: setup, join link, menu', () => {
  it('only admins set up; staff cannot', async () => {
    await emp().put('/checkout/settings').send({}).expect(403);
    const res = await adm()
      .put('/checkout/settings')
      .send({
        bankName: 'KB국민은행',
        accountNumber: '123456-01-234567',
        accountHolder: 'Halal Mart',
        autoApproveTransfers: false,
        // These tests scan from anywhere; the in-store rule has its own tests (decided 2026-12-16).
        scanAnywhere: true,
      })
      .expect(200);
    expect(res.body.settings).toMatchObject({ ready: true, passMinutes: 30 });
  });

  it('a client joins by the store link; an old link stops working', async () => {
    const first = (await adm().post('/checkout/link').expect(201)).body.link;
    const second = (await adm().post('/checkout/link').expect(201)).body.link;
    token = second.token;
    await api.http.get(`/api/v1/client/join/${storeId}/${first.token}`).expect(404);
    const preview = await api.http.get(`/api/v1/client/join/${storeId}/${token}`).expect(200);
    expect(preview.body.store.name).toBe('Halal Mart');
    const joined = await cl().post(`/client/join/${storeId}/${token}`).send({}).expect(200);
    expect(joined.body).toMatchObject({ alreadyJoined: false, store: { id: storeId } });
    await cl().post(`/client/join/${storeId}/${token}`).send({ source: 'qr' }).expect(200);
    await cl(client2).post(`/client/join/${storeId}/${token}`).send({}).expect(200);
    const stores = (await cl().get('/client/stores').expect(200)).body.stores;
    expect(stores.map((s: { id: string }) => s.id)).toEqual([storeId]);
    // Not connected: another store is not found.
    await cl().get(`/client/stores/${otherId}`).expect(404);
  });

  // Decided 2026-12-10 (owner): a menu item saves without a picture; clients see it once it has one.
  it('a menu item saves without a picture; clients see only items with a picture', async () => {
    const res = await adm()
      .put('/checkout/menu')
      .send({ productIds: [samsa, cola] })
      .expect(200);
    expect(res.body.items.map((i: { productId: string }) => i.productId).sort()).toEqual(
      [samsa, cola].sort(),
    );
    const page = (await cl().get(`/client/stores/${storeId}`).expect(200)).body;
    expect(page.menu.map((m: { productId: string }) => m.productId)).toEqual([samsa]);
    await adm()
      .put('/checkout/menu')
      .send({ productIds: [samsa] })
      .expect(200);
    expect(page.bank).toMatchObject({ bankName: 'KB국민은행', accountNumber: '123456-01-234567' });
  });
});

describe('CL-5 to CL-11: scan and basket, prices from the server', () => {
  it('finds a barcode and a scale label with the client price; no price is refused', async () => {
    const hit = (await cl().get(`/client/stores/${storeId}/barcodes/8801234567893`).expect(200))
      .body;
    expect(hit).toMatchObject({ productId: cola, price: 2000, priceSource: 'shelf', priced: true });
    const label = (await cl().get(`/client/stores/${storeId}/barcodes/${LABEL}`).expect(200)).body;
    expect(label).toMatchObject({ productId: beef, price: 11900, priceSource: 'scale' });
    const none = (await cl().get(`/client/stores/${storeId}/barcodes/8800000000017`).expect(200))
      .body;
    expect(none.priced).toBe(false);
    const add = await cl()
      .post(`/client/stores/${storeId}/basket/lines`)
      .send({ code: '8800000000017' })
      .expect(422);
    expect(add.body.code ?? add.body.error?.code).toBe('NO_PRICE');
    // Another store's barcode is unknown here.
    await cl().get(`/client/stores/${storeId}/barcodes/123`).expect(404);
  });

  it('an app price beats the shelf price; the phone cannot send a price', async () => {
    await adm().post('/checkout/app-prices').send({ productId: cola, price: 1500 }).expect(201);
    await cl()
      .post(`/client/stores/${storeId}/basket/lines`)
      .send({ code: '8801234567893', price: 1 })
      .expect(400);
    const b = (
      await cl()
        .post(`/client/stores/${storeId}/basket/lines`)
        .send({ code: '8801234567893' })
        .expect(201)
    ).body.basket;
    expect(b.lines).toMatchObject([
      { productId: cola, quantity: 1, unitPrice: 1500, priceSource: 'app' },
    ]);
  });

  it('adds a scale label and a menu item, changes quantities, keeps the basket', async () => {
    await cl().post(`/client/stores/${storeId}/basket/lines`).send({ code: LABEL }).expect(201);
    await cl()
      .post(`/client/stores/${storeId}/basket/lines`)
      .send({ productId: samsa, quantity: 2 })
      .expect(201);
    // A product not shown to clients cannot be added by id.
    await cl().post(`/client/stores/${storeId}/basket/lines`).send({ productId: beef }).expect(404);
    let b = (await cl().get(`/client/stores/${storeId}/basket`).expect(200)).body.basket;
    expect(b.total).toBe(1500 + 11900 + 6000);
    const colaLine = b.lines.find((l: { productId: string }) => l.productId === cola);
    b = (
      await cl()
        .patch(`/client/stores/${storeId}/basket/lines/${colaLine.id}`)
        .send({ quantity: 2 })
        .expect(200)
    ).body.basket;
    expect(b.total).toBe(3000 + 11900 + 6000);
    // Another client never sees this basket or line.
    const other = (await cl(client2).get(`/client/stores/${storeId}/basket`).expect(200)).body
      .basket;
    expect(other.lines).toEqual([]);
    await cl(client2).delete(`/client/stores/${storeId}/basket/lines/${colaLine.id}`).expect(404);
  });
});

describe('CL-12 to CL-14, HC-6, HC-11, PASS: pay by transfer, approve, pass', () => {
  let purchaseId: string;
  let code: string;

  it('pays by transfer: waits for the client, then for the store', async () => {
    const before = await stockOf(cola);
    const res = (await cl().post(`/client/stores/${storeId}/basket/pay`).send({}).expect(200)).body;
    expect(res.pricesChanged).toBe(false);
    purchaseId = res.purchase.id;
    expect(res.purchase).toMatchObject({
      status: 'pending_payment',
      total: 20900,
      transferAmount: 20900,
      bank: { bankName: 'KB국민은행' },
    });
    // Nothing moves before payment.
    expect(await stockOf(cola)).toBe(before);
    expect((await emp().get('/checkout/transfers').expect(200)).body.purchases).toEqual([]);
    await cl()
      .post(`/client/purchases/${purchaseId}/sent`)
      .field('senderName', 'KIM TEST')
      .attach('proof', PNG, 'transfer.png')
      .expect(200);
    const t = (await emp().get('/checkout/transfers').expect(200)).body;
    expect(t.purchases.map((p: { id: string }) => p.id)).toEqual([purchaseId]);
    expect((await emp().get('/checkout/summary').expect(200)).body.waiting).toBe(1);
    // No pass until paid.
    await cl().post(`/client/purchases/${purchaseId}/pass`).expect(409);
  });

  it('rejecting needs a reason; approving makes it paid and moves stock at the frozen prices', async () => {
    await emp()
      .post(`/checkout/purchases/${purchaseId}/review`)
      .send({ decision: 'reject' })
      .expect(400);
    const before = await stockOf(cola);
    const ok = await emp()
      .post(`/checkout/purchases/${purchaseId}/review`)
      .send({ decision: 'approve' })
      .expect(200);
    expect(ok.body.purchase.status).toBe('paid');
    expect(await stockOf(cola)).toBe(before - 2);
    const told = await clientNotices(client, 'client.transfer_approved');
    expect(told.map((n) => n.payload)).toContainEqual(
      expect.objectContaining({ purchaseId, amount: 20900 }),
    );
    const moves = await asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.stockMovement.findMany({ where: { refType: 'client_purchase', refId: purchaseId } }),
    );
    expect(moves.find((m) => m.productId === cola)).toMatchObject({
      kind: 'sale',
      unitPrice: 1500,
    });
    expect(moves.find((m) => m.productId === beef)).toMatchObject({ unitPrice: 11900 });
    const audit = await auditFor(purchaseId, { organizationId: storeId, userId: owner.userId });
    expect(audit.map((a) => a.action)).toContain('client_purchase.approve');
    // Approving twice fails.
    await emp()
      .post(`/checkout/purchases/${purchaseId}/review`)
      .send({ decision: 'approve' })
      .expect(409);
  });

  it('PASS: the token is stored only as a hash; valid once; another store cannot check it', async () => {
    const res = (await cl().post(`/client/purchases/${purchaseId}/pass`).expect(200)).body;
    code = res.code;
    expect(code).toMatch(/^HP1\.[A-Za-z0-9_-]{43}$/);
    const rows = await asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.purchasePass.findMany({ where: { purchaseId } }),
    );
    expect(rows[0]!.tokenHash).toBe(hashPassToken(code.slice(4)));
    expect(JSON.stringify(rows)).not.toContain(code.slice(4));
    // Another store's staff: not valid here.
    const other = await api
      .as(otherAdmin, otherId)
      .post('/checkout/passes/check')
      .send({ code })
      .expect(200);
    expect(other.body).toMatchObject({ valid: false, reason: 'unknown' });
    // A client cannot check passes.
    await cl()
      .post('/checkout/passes/check')
      .set('X-Organization-Id', storeId)
      .send({ code })
      .expect(404);
    const ok = (await emp().post('/checkout/passes/check').send({ code }).expect(200)).body;
    expect(ok).toMatchObject({
      valid: true,
      reason: null,
      ownPass: false,
      purchase: { itemCount: 5, total: 20900, staff: false },
    });
    const again = (await emp().post('/checkout/passes/check').send({ code }).expect(200)).body;
    expect(again).toMatchObject({ valid: false, reason: 'used' });
    expect(again.usedAt).toBeTruthy();
    const p = (await cl().get(`/client/purchases/${purchaseId}`).expect(200)).body.purchase;
    expect(p.status).toBe('checked');
    await cl().post(`/client/purchases/${purchaseId}/pass`).expect(409);
  });

  it('a fresh pass replaces the earlier one; an expired pass is refused', async () => {
    await cl()
      .post(`/client/stores/${storeId}/basket/lines`)
      .send({ productId: samsa })
      .expect(201);
    await adm()
      .put('/checkout/settings')
      .send({
        bankName: 'KB국민은행',
        accountNumber: '123456-01-234567',
        accountHolder: 'Halal Mart',
        autoApproveTransfers: true,
      })
      .expect(200);
    const id = (await cl().post(`/client/stores/${storeId}/basket/pay`).send({}).expect(200)).body
      .purchase.id;
    const sent = (
      await cl()
        .post(`/client/purchases/${id}/sent`)
        .field('senderName', 'KIM TEST')
        .attach('proof', PNG, 'transfer.png')
        .expect(200)
    ).body.purchase;
    // Automatic approval: paid at once, "not checked" for staff.
    expect(sent.status).toBe('paid');
    const t = (await emp().get('/checkout/transfers').expect(200)).body;
    expect(t.notChecked.purchases.map((p: { id: string }) => p.id)).toEqual([id]);
    await emp().post(`/checkout/purchases/${id}/review`).send({ decision: 'checked' }).expect(200);
    expect((await emp().get('/checkout/transfers').expect(200)).body.notChecked.purchases).toEqual(
      [],
    );
    const first = (await cl().post(`/client/purchases/${id}/pass`).expect(200)).body.code;
    const second = (await cl().post(`/client/purchases/${id}/pass`).expect(200)).body.code;
    expect(
      (await emp().post('/checkout/passes/check').send({ code: first }).expect(200)).body.reason,
    ).toBe('replaced');
    await asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.purchasePass.updateMany({
        where: { purchaseId: id, usedAt: null, cancelledAt: null },
        data: { expiresAt: new Date(Date.now() - 1000) },
      }),
    );
    expect(
      (await emp().post('/checkout/passes/check').send({ code: second }).expect(200)).body.reason,
    ).toBe('expired');
    // Refund: stock back, pass stops working; admins only, with a reason.
    await emp().post(`/checkout/purchases/${id}/refund`).send({ reason: 'x' }).expect(403);
    await adm().post(`/checkout/purchases/${id}/refund`).send({}).expect(400);
    const third = (await cl().post(`/client/purchases/${id}/pass`).expect(200)).body.code;
    const r = await adm()
      .post(`/checkout/purchases/${id}/refund`)
      .send({ reason: 'Wrong item' })
      .expect(200);
    expect(r.body.purchase.status).toBe('refunded');
    expect(
      (await emp().post('/checkout/passes/check').send({ code: third }).expect(200)).body.reason,
    ).toBe('refunded');
    const report = (await adm().get('/market/stock').expect(200)).body.items.find(
      (i: { productId: string }) => i.productId === samsa,
    );
    // Samsa was sold with nothing on the shelf, so the refund puts none back (decided 2026-12-15).
    expect(report.onHand).toBe(0);
    await adm()
      .put('/checkout/settings')
      .send({
        bankName: 'KB국민은행',
        accountNumber: '123456-01-234567',
        accountHolder: 'Halal Mart',
        autoApproveTransfers: false,
      })
      .expect(200);
  });

  it('a client cannot read another client’s purchase; a store cannot read another store’s', async () => {
    await cl(client2).get(`/client/purchases/${purchaseId}`).expect(404);
    await api.as(otherAdmin, otherId).get(`/checkout/purchases/${purchaseId}`).expect(404);
    const mine = (await cl().get('/client/purchases').expect(200)).body.purchases;
    expect(mine.length).toBe(2);
    expect((await cl(client2).get('/client/purchases').expect(200)).body.purchases).toEqual([]);
  });
});

describe('CL-15 to CL-17, HC-9, HC-13: coupons', () => {
  let offerId: string;

  it('a coupon is bought by transfer and added only when the store approves', async () => {
    offerId = (
      await adm().post('/checkout/coupon-offers').send({ price: 10000, value: 12000 }).expect(201)
    ).body.offer.id;
    await adm().post('/checkout/coupon-offers').send({ price: 10000, value: 9000 }).expect(400);
    const order = (
      await cl().post(`/client/stores/${storeId}/coupon-orders`).send({ offerId }).expect(201)
    ).body.order;
    await cl()
      .post(`/client/coupon-orders/${order.id}/sent`)
      .field('senderName', 'KIM TEST')
      .attach('proof', PNG, 'transfer.png')
      .expect(200);
    let c = (await cl().get('/client/coupons').expect(200)).body;
    expect(c.balances.reduce((s: number, b: { balance: number }) => s + b.balance, 0)).toBe(0);
    await emp()
      .post(`/checkout/coupon-orders/${order.id}/review`)
      .send({ decision: 'approve' })
      .expect(200);
    c = (await cl().get('/client/coupons').expect(200)).body;
    expect(c.balances).toMatchObject([
      { couponGroupId: null, balance: 12000, stores: [{ id: storeId }] },
    ]);
  });

  it('pays with coupon alone (paid at once) and mixed (held part comes back on reject)', async () => {
    await cl()
      .post(`/client/stores/${storeId}/basket/lines`)
      .send({ productId: samsa })
      .expect(201);
    const paid = (
      await cl()
        .post(`/client/stores/${storeId}/basket/pay`)
        .send({ couponAmount: 3000 })
        .expect(200)
    ).body.purchase;
    expect(paid).toMatchObject({ status: 'paid', couponAmount: 3000, transferAmount: 0 });
    await cl()
      .post(`/client/stores/${storeId}/basket/lines`)
      .send({ productId: samsa, quantity: 5 })
      .expect(201);
    // More than the balance (9,000 left) is refused.
    await cl()
      .post(`/client/stores/${storeId}/basket/pay`)
      .send({ couponAmount: 10000 })
      .expect(422);
    const mixed = (
      await cl()
        .post(`/client/stores/${storeId}/basket/pay`)
        .send({ couponAmount: 9000 })
        .expect(200)
    ).body.purchase;
    expect(mixed).toMatchObject({
      status: 'pending_payment',
      couponAmount: 9000,
      transferAmount: 6000,
    });
    let c = (await cl().get('/client/coupons').expect(200)).body;
    expect(c.balances[0].balance).toBe(0);
    await cl()
      .post(`/client/purchases/${mixed.id}/sent`)
      .field('senderName', 'KIM TEST')
      .attach('proof', PNG, 'transfer.png')
      .expect(200);
    await emp()
      .post(`/checkout/purchases/${mixed.id}/review`)
      .send({ decision: 'reject', reason: 'No transfer arrived' })
      .expect(200);
    c = (await cl().get('/client/coupons').expect(200)).body;
    expect(c.balances[0].balance).toBe(9000);
    const p = (await cl().get(`/client/purchases/${mixed.id}`).expect(200)).body.purchase;
    expect(p).toMatchObject({ status: 'rejected', rejectReason: 'No transfer arrived' });
    // The rejected items can go back into the basket.
    const again = (await cl().post(`/client/purchases/${mixed.id}/again`).expect(200)).body;
    expect(again.basket.itemCount).toBe(5);
  });

  it('two payments at once cannot spend the same balance', async () => {
    const results = await Promise.all(
      [1, 2].map(() =>
        cl().post(`/client/stores/${storeId}/basket/pay`).send({ couponAmount: 9000 }),
      ),
    );
    const ok = results.filter((r) => r.status === 200 && r.body.purchase);
    expect(ok.length).toBe(1);
    const c = (await cl().get('/client/coupons').expect(200)).body;
    expect(c.balances[0].balance).toBe(0);
    // Cancel before sending: the held money comes back.
    await cl().post(`/client/purchases/${ok[0]!.body.purchase.id}/cancel`).expect(200);
    expect((await cl().get('/client/coupons').expect(200)).body.balances[0].balance).toBe(9000);
  });

  it('admins adjust by hand with a reason, never below zero', async () => {
    await emp()
      .post(`/checkout/clients/${client.userId}/coupon-adjust`)
      .send({ amount: 100, reason: 'x' })
      .expect(403);
    await adm()
      .post(`/checkout/clients/${client.userId}/coupon-adjust`)
      .send({ amount: -10000, reason: 'Oops' })
      .expect(422);
    const r = await adm()
      .post(`/checkout/clients/${client.userId}/coupon-adjust`)
      .send({ amount: 1000, reason: 'Gift' })
      .expect(200);
    expect(r.body.balance).toBe(10000);
    const list = (await adm().get('/checkout/clients').expect(200)).body.clients;
    expect(list.find((c: { userId: string }) => c.userId === client.userId)).toMatchObject({
      couponBalance: 10000,
      phone: '+821055556666',
    });
    await emp().get('/checkout/clients').expect(403);
    await api.as(otherAdmin, otherId).get(`/checkout/clients/${client.userId}`).expect(404);
  });

  it('a coupon group: only an owner of every store; the balance works in each, not elsewhere', async () => {
    await api
      .as(otherAdmin, otherId)
      .post('/checkout/coupon-groups')
      .send({ name: 'G', storeIds: [storeId, otherId] })
      .expect(403);
    await emp()
      .post('/checkout/coupon-groups')
      .send({ name: 'G', storeIds: [storeId, store2Id] })
      .expect(403);
    const g = (
      await adm()
        .post('/checkout/coupon-groups')
        .send({ name: 'Halal Marts', storeIds: [storeId, store2Id] })
        .expect(201)
    ).body;
    const group = (await adm().get('/checkout/coupon-groups').expect(200)).body.group;
    expect(group).toMatchObject({ id: g.id, canManage: true });
    expect(group.stores.map((s: { id: string }) => s.id).sort()).toEqual(
      [storeId, store2Id].sort(),
    );
    // A top-up in the group works in the other store.
    const order = (
      await cl().post(`/client/stores/${storeId}/coupon-orders`).send({ offerId }).expect(201)
    ).body.order;
    await cl()
      .post(`/client/coupon-orders/${order.id}/sent`)
      .field('senderName', 'KIM TEST')
      .attach('proof', PNG, 'transfer.png')
      .expect(200);
    await emp()
      .post(`/checkout/coupon-orders/${order.id}/review`)
      .send({ decision: 'approve' })
      .expect(200);
    const link2 = (await api.as(owner, store2Id).post('/checkout/link').expect(201)).body.link;
    await cl().post(`/client/join/${store2Id}/${link2.token}`).send({}).expect(200);
    const page2 = (await cl().get(`/client/stores/${store2Id}`).expect(200)).body;
    // 12,000 from the group plus the 10,000 kept at the first store alone does not count here.
    expect(page2.coupon).toMatchObject({ balance: 12000, couponGroupId: g.id });
    const page1 = (await cl().get(`/client/stores/${storeId}`).expect(200)).body;
    expect(page1.coupon.balance).toBe(22000);
    const c = (await cl().get('/client/coupons').expect(200)).body;
    const groupBal = c.balances.find(
      (b: { couponGroupId: string | null }) => b.couponGroupId === g.id,
    );
    expect(groupBal.stores.length).toBe(2);
    // Another owner's store cannot join it.
    await adm()
      .patch(`/checkout/coupon-groups/${g.id}`)
      .send({ storeIds: [storeId, store2Id, otherId] })
      .expect(403);
  });
});

describe('staff shopping at their own store (decided 2026-12-10)', () => {
  // Decided 2026-12-10 (owner): staff may shop at their own store; it is marked and a self-check warns.
  it('marks a purchase by the store’s own staff and warns when they check their own pass', async () => {
    const me = () => api.as(staff);
    await me().post('/client/me/start-shopping').send({ phone: '010-7777-1212' }).expect(200);
    await me().post(`/client/join/${storeId}/${token}`).send({}).expect(200);
    await me()
      .post(`/client/stores/${storeId}/basket/lines`)
      .send({ productId: samsa })
      .expect(201);
    await adm()
      .put('/checkout/settings')
      .send({
        bankName: 'KB국민은행',
        accountNumber: '123456-01-234567',
        accountHolder: 'Halal Mart',
        autoApproveTransfers: true,
      })
      .expect(200);
    const id = (await me().post(`/client/stores/${storeId}/basket/pay`).send({}).expect(200)).body
      .purchase.id;
    await me()
      .post(`/client/purchases/${id}/sent`)
      .field('senderName', 'KIM TEST')
      .attach('proof', PNG, 'transfer.png')
      .expect(200);
    const listed = (await adm().get(`/checkout/purchases/${id}`).expect(200)).body.purchase;
    expect(listed.client).toMatchObject({ userId: staff.userId, staff: true });
    const code = (await me().post(`/client/purchases/${id}/pass`).expect(200)).body.code;
    const own = (await emp().post('/checkout/passes/check').send({ code }).expect(200)).body;
    expect(own).toMatchObject({ valid: true, ownPass: true, purchase: { staff: true } });
    const audit = await auditFor(id, { organizationId: storeId, userId: owner.userId });
    expect(audit.find((r) => r.action === 'purchase_pass.check')?.after).toMatchObject({
      staff: true,
      ownPass: true,
    });
    await adm()
      .put('/checkout/settings')
      .send({
        bankName: 'KB국민은행',
        accountNumber: '123456-01-234567',
        accountHolder: 'Halal Mart',
        autoApproveTransfers: false,
      })
      .expect(200);
  });
});

describe('coupon approval has its own switch (decided 2026-12-10)', () => {
  // Decided 2026-12-10 (owner): coupons are money held for the client, so they never follow the
  // transfer switch; a store turns on automatic coupon approval separately.
  const base = {
    bankName: 'KB국민은행',
    accountNumber: '123456-01-234567',
    accountHolder: 'Halal Mart',
  };
  const buy = async (offerId: string) => {
    const order = (
      await cl(client2)
        .post(`/client/stores/${storeId}/coupon-orders`)
        .send({ offerId })
        .expect(201)
    ).body.order;
    return (
      await cl(client2)
        .post(`/client/coupon-orders/${order.id}/sent`)
        .field('senderName', 'KIM TEST')
        .attach('proof', PNG, 'transfer.png')
        .expect(200)
    ).body.order;
  };

  it('transfers on leaves coupons for review; coupons on approves them; left out keeps it', async () => {
    const offerId = (
      await adm().post('/checkout/coupon-offers').send({ price: 5000, value: 5500 }).expect(201)
    ).body.offer.id;
    let s = (
      await adm()
        .put('/checkout/settings')
        .send({ ...base, autoApproveTransfers: true })
        .expect(200)
    ).body.settings;
    expect(s).toMatchObject({ autoApproveTransfers: true, autoApproveCoupons: false });
    expect((await buy(offerId)).status).toBe('pending_payment');

    s = (
      await adm()
        .put('/checkout/settings')
        .send({ ...base, autoApproveTransfers: false, autoApproveCoupons: true })
        .expect(200)
    ).body.settings;
    expect(s).toMatchObject({ autoApproveTransfers: false, autoApproveCoupons: true });
    // Left out: the stored value stays.
    s = (
      await adm()
        .put('/checkout/settings')
        .send({ ...base, autoApproveTransfers: false })
        .expect(200)
    ).body.settings;
    expect(s.autoApproveCoupons).toBe(true);
    const auto = await buy(offerId);
    expect(auto.status).toBe('approved');
    const audit = await auditFor(auto.id, { organizationId: storeId, userId: owner.userId });
    expect(audit.map((r) => r.action)).toContain('coupon_order.auto_approve');
    await emp()
      .put('/checkout/settings')
      .send({ ...base, autoApproveTransfers: false, autoApproveCoupons: false })
      .expect(403);
    await adm()
      .put('/checkout/settings')
      .send({ ...base, autoApproveTransfers: false, autoApproveCoupons: 'yes' })
      .expect(400);
    await adm()
      .put('/checkout/settings')
      .send({ ...base, autoApproveTransfers: false, autoApproveCoupons: false })
      .expect(200);
  });
});

describe('transfer proof is required (decided 2026-12-10)', () => {
  // Decided 2026-12-10 (owner): no transfer is marked sent without a screenshot or receipt.
  it('refuses "I have sent it" without a proof or with a file that is not a picture or PDF', async () => {
    await cl(client2)
      .post(`/client/stores/${storeId}/basket/lines`)
      .send({ productId: samsa })
      .expect(201);
    const id = (await cl(client2).post(`/client/stores/${storeId}/basket/pay`).send({}).expect(200))
      .body.purchase.id;
    const none = await cl(client2)
      .post(`/client/purchases/${id}/sent`)
      .field('senderName', 'KIM TEST')
      .expect(400);
    expect(none.body.error.fields.proof).toBeDefined();
    await cl(client2)
      .post(`/client/purchases/${id}/sent`)
      .field('senderName', 'KIM TEST')
      .attach('proof', Buffer.from('GIF89a not a proof'), 'x.gif')
      .expect(400);
    // Still waiting: nothing was marked sent.
    const still = (await cl(client2).get(`/client/purchases/${id}`).expect(200)).body.purchase;
    expect(still).toMatchObject({ status: 'pending_payment', sentAt: null, proof: null });
    // Another client cannot send it, even with a proof.
    await cl()
      .post(`/client/purchases/${id}/sent`)
      .field('senderName', 'KIM TEST')
      .attach('proof', PNG, 'transfer.png')
      .expect(404);

    const sent = (
      await cl(client2)
        .post(`/client/purchases/${id}/sent`)
        .field('senderName', 'KIM TEST')
        .attach('proof', PNG, 'transfer.png')
        .expect(200)
    ).body.purchase;
    expect(sent.proof).toMatchObject({ type: 'image/png' });
    // Staff see the proof on the transfer they review; another store cannot read it.
    const t = (await emp().get('/checkout/transfers').expect(200)).body;
    const row = t.purchases.find((p: { id: string }) => p.id === id);
    expect(row.proof.url).toMatch(/files\/[0-9a-f-]{36}\.transfer\./);
    const u = new URL(row.proof.url, 'http://x');
    await api.http.get(u.pathname + u.search).expect(200);
    await api.as(otherAdmin, otherId).get(`/checkout/purchases/${id}`).expect(404);
    const audit = await auditFor(id, { organizationId: storeId, userId: owner.userId });
    expect(audit.find((r) => r.action === 'client_purchase.sent')?.after).toMatchObject({
      proof: expect.stringContaining('.transfer.'),
    });
    await emp()
      .post(`/checkout/purchases/${id}/review`)
      .send({ decision: 'reject', reason: 'test' });
  });

  it('a coupon transfer needs its proof too; a PDF receipt is accepted', async () => {
    const offerId = (
      await adm().post('/checkout/coupon-offers').send({ price: 7000, value: 7700 }).expect(201)
    ).body.offer.id;
    const order = (
      await cl(client2)
        .post(`/client/stores/${storeId}/coupon-orders`)
        .send({ offerId })
        .expect(201)
    ).body.order;
    await cl(client2)
      .post(`/client/coupon-orders/${order.id}/sent`)
      .field('senderName', 'KIM TEST')
      .expect(400);
    await cl(client2)
      .post(`/client/coupon-orders/${order.id}/sent`)
      .field('senderName', 'KIM TEST')
      .attach('proof', Buffer.from('%PDF-1.4\n%receipt'), 'receipt.pdf')
      .expect(200);
    const t = (await emp().get('/checkout/transfers').expect(200)).body;
    const o = t.couponOrders.find((x: { id: string }) => x.id === order.id);
    expect(o.proof).toMatchObject({ type: 'application/pdf' });
    await emp()
      .post(`/checkout/coupon-orders/${order.id}/review`)
      .send({ decision: 'reject', reason: 'test' })
      .expect(200);
  });
});

describe('transfer history and approving a rejected transfer (decided 2026-12-10)', () => {
  type Item = { kind: string; id: string; status: string; amount: number; proof: unknown };
  const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  const bal = async () =>
    (await cl(client2).get('/client/coupons').expect(200)).body.balances.reduce(
      (s: number, b: { balance: number }) => s + b.balance,
      0,
    );

  it('lists a day of transfers with their outcome; staff read, other stores do not see them', async () => {
    const h = (await emp().get('/checkout/transfers/history').expect(200)).body;
    expect(h.day).toBe(today());
    const rejected = h.items.filter((i: Item) => i.status === 'rejected');
    expect(new Set(rejected.map((i: Item) => i.kind))).toEqual(new Set(['coupon', 'purchase']));
    expect(h.summary.rejected).toBe(rejected.length);
    expect(h.items.every((i: Item) => 'proof' in i)).toBe(true);
    const other = (
      await api
        .as(otherAdmin, otherId)
        .get(`/checkout/transfers/history?day=${today()}`)
        .expect(200)
    ).body;
    expect(other.items).toEqual([]);
    const empty = (await emp().get('/checkout/transfers/history?day=2020-01-01').expect(200)).body;
    expect(empty.items).toEqual([]);
    await emp().get('/checkout/transfers/history?day=yesterday').expect(400);
  });

  it('admins approve a rejected transfer again, with a reason, once', async () => {
    const h = (await emp().get('/checkout/transfers/history').expect(200)).body;
    const p = h.items.find((i: Item) => i.kind === 'purchase' && i.status === 'rejected');
    const c = h.items.find((i: Item) => i.kind === 'coupon' && i.status === 'rejected');
    await emp().post(`/checkout/purchases/${p.id}/reapprove`).send({ reason: 'x' }).expect(403);
    await adm().post(`/checkout/purchases/${p.id}/reapprove`).send({}).expect(400);
    await api
      .as(otherAdmin, otherId)
      .post(`/checkout/purchases/${p.id}/reapprove`)
      .send({ reason: 'x' })
      .expect(404);
    const paid = (
      await adm()
        .post(`/checkout/purchases/${p.id}/reapprove`)
        .send({ reason: 'Rejected by mistake; money is in the bank' })
        .expect(200)
    ).body.purchase;
    expect(paid.status).toBe('paid');
    await adm().post(`/checkout/purchases/${p.id}/reapprove`).send({ reason: 'again' }).expect(409);
    const audit = await auditFor(p.id, { organizationId: storeId, userId: owner.userId });
    expect(audit.find((r) => r.action === 'client_purchase.reapprove')?.after).toMatchObject({
      status: 'paid',
      reason: 'Rejected by mistake; money is in the bank',
    });

    const before = await bal();
    const order = (
      await adm()
        .post(`/checkout/coupon-orders/${c.id}/reapprove`)
        .send({ reason: 'Found it in the bank' })
        .expect(200)
    ).body.order;
    expect(order.status).toBe('approved');
    expect(await bal()).toBe(before + 7700);
    await adm()
      .post(`/checkout/coupon-orders/${c.id}/reapprove`)
      .send({ reason: 'again' })
      .expect(409);
    const after = (await emp().get('/checkout/transfers/history').expect(200)).body;
    expect(after.items.find((i: Item) => i.id === p.id).status).toBe('paid');
  });
});

describe('the sender name on a transfer (decided 2026-12-10)', () => {
  it('is required, shown to staff, and offered next time', async () => {
    await cl(client2)
      .post(`/client/stores/${storeId}/basket/lines`)
      .send({ productId: samsa })
      .expect(201);
    const id = (await cl(client2).post(`/client/stores/${storeId}/basket/pay`).send({}).expect(200))
      .body.purchase.id;
    const res = await cl(client2)
      .post(`/client/purchases/${id}/sent`)
      .attach('proof', PNG, 'transfer.png')
      .expect(400);
    expect(res.body.error.fields.senderName).toBeDefined();
    await cl(client2)
      .post(`/client/purchases/${id}/sent`)
      .field('senderName', 'x'.repeat(61))
      .attach('proof', PNG, 'transfer.png')
      .expect(400);
    const sent = (
      await cl(client2)
        .post(`/client/purchases/${id}/sent`)
        .field('senderName', '  BEKZOD T  ')
        .attach('proof', PNG, 'transfer.png')
        .expect(200)
    ).body.purchase;
    expect(sent.senderName).toBe('BEKZOD T');
    expect((await cl(client2).get('/client/me').expect(200)).body.bankHolderName).toBe('BEKZOD T');
    const t = (await emp().get('/checkout/transfers').expect(200)).body;
    expect(t.purchases.find((p: { id: string }) => p.id === id).senderName).toBe('BEKZOD T');
    const h = (await emp().get('/checkout/transfers/history').expect(200)).body;
    expect(h.items.find((i: { id: string }) => i.id === id).senderName).toBe('BEKZOD T');
    // The client can change the remembered name in Settings.
    const me = (
      await cl(client2).patch('/client/me').send({ bankHolderName: 'TOSHEV BEKZOD' }).expect(200)
    ).body;
    expect(me.bankHolderName).toBe('TOSHEV BEKZOD');
    await emp().post(`/checkout/purchases/${id}/review`).send({ decision: 'approve' }).expect(200);
  });
});

describe('refund requests from clients (decided 2026-12-10)', () => {
  type P = { id: string; status: string; transferAmount: number };
  it('a client asks; admins decline with a reason or approve; the client can ask again', async () => {
    const mine: P[] = (await cl(client2).get('/client/purchases').expect(200)).body.purchases;
    const paid = mine.find((p) => p.status === 'paid' && p.transferAmount > 0)!;
    expect(paid).toBeDefined();
    const ask = (body: object, who = cl(client2)) =>
      who.post(`/client/purchases/${paid.id}/refund-request`).send(body);
    await ask({}).expect(400);
    const noAccount = await ask({ reason: 'Bread was stale' }).expect(400);
    expect(noAccount.body.error.fields.refundAccount).toBeDefined();
    await ask({ reason: 'x', refundAccount: 'KB 1' }, cl()).expect(404);
    const asked = (
      await ask({ reason: 'Bread was stale', refundAccount: '하나은행 748-911-282616' }).expect(200)
    ).body.purchase;
    expect(asked.refundRequest).toMatchObject({ status: 'pending', reason: 'Bread was stale' });
    await ask({ reason: 'again', refundAccount: 'KB 1' }).expect(409);

    await emp().get('/checkout/refund-requests').expect(403);
    const list = (await adm().get('/checkout/refund-requests').expect(200)).body.requests;
    const r = list.find((x: { purchase: { id: string } }) => x.purchase.id === paid.id);
    expect(r).toMatchObject({ refundAccount: '하나은행 748-911-282616', status: 'pending' });
    const other = (await api.as(otherAdmin, otherId).get('/checkout/refund-requests').expect(200))
      .body.requests;
    expect(other).toEqual([]);
    await api
      .as(otherAdmin, otherId)
      .post(`/checkout/refund-requests/${r.id}/decide`)
      .send({ decision: 'approve' })
      .expect(404);
    expect((await adm().get('/checkout/summary').expect(200)).body.refundRequests).toBeGreaterThan(
      0,
    );

    await adm()
      .post(`/checkout/refund-requests/${r.id}/decide`)
      .send({ decision: 'decline' })
      .expect(400);
    await emp()
      .post(`/checkout/refund-requests/${r.id}/decide`)
      .send({ decision: 'decline', reason: 'x' })
      .expect(403);
    await adm()
      .post(`/checkout/refund-requests/${r.id}/decide`)
      .send({ decision: 'decline', reason: 'Eaten already' })
      .expect(200);
    expect(
      (await clientNotices(client2, 'client.refund_decided')).map((n) => n.payload),
    ).toContainEqual(expect.objectContaining({ approved: false, reason: 'Eaten already' }));
    let seen = (await cl(client2).get(`/client/purchases/${paid.id}`).expect(200)).body.purchase;
    expect(seen.refundRequest).toMatchObject({
      status: 'declined',
      declineReason: 'Eaten already',
    });
    expect(seen.status).toBe('paid');
    await adm()
      .post(`/checkout/refund-requests/${r.id}/decide`)
      .send({ decision: 'approve' })
      .expect(409);

    // Asks again, takes it back, asks once more; this time it is approved.
    await ask({ reason: 'Please', refundAccount: 'KB 1' }).expect(200);
    await cl(client2).post(`/client/purchases/${paid.id}/refund-request/cancel`).expect(200);
    await cl(client2).post(`/client/purchases/${paid.id}/refund-request/cancel`).expect(404);
    await ask({ reason: 'Please, really', refundAccount: 'KB 1' }).expect(200);
    const r2 = (await adm().get('/checkout/refund-requests').expect(200)).body.requests.find(
      (x: { purchase: { id: string } }) => x.purchase.id === paid.id,
    );
    const done = (
      await adm()
        .post(`/checkout/refund-requests/${r2.id}/decide`)
        .send({ decision: 'approve' })
        .expect(200)
    ).body.purchase;
    expect(done.status).toBe('refunded');
    seen = (await cl(client2).get(`/client/purchases/${paid.id}`).expect(200)).body.purchase;
    expect(seen.refundRequest.status).toBe('approved');
    const audit = await auditFor(r2.id, { organizationId: storeId, userId: owner.userId });
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(['refund_request.create', 'refund_request.approve']),
    );
    // A refunded purchase cannot be asked again.
    await ask({ reason: 'more', refundAccount: 'KB 1' }).expect(409);
  });
});

describe('chat between clients and stores (decided 2026-12-10)', () => {
  it('a client and staff write, read and see unread counts; nobody else can', async () => {
    // Validation and who may write.
    await cl().post(`/client/stores/${storeId}/messages`).send({}).expect(400);
    await cl()
      .post(`/client/stores/${storeId}/messages`)
      .send({ body: 'x'.repeat(1001) })
      .expect(400);
    const unknown = '00000000-0000-4000-8000-000000000000';
    await cl().post(`/client/stores/${unknown}/messages`).send({ body: 'Hi' }).expect(404);
    await cl(client2).get(`/client/stores/${otherId}/messages`).expect(404);

    const sent = (
      await cl()
        .post(`/client/stores/${storeId}/messages`)
        .send({ body: '  Do you have fresh lavash today?  ' })
        .expect(201)
    ).body;
    expect(sent).toMatchObject({ body: 'Do you have fresh lavash today?', mine: true });

    // Staff see it, unread, in the summary and the list.
    expect((await emp().get('/checkout/summary').expect(200)).body.unreadMessages).toBeGreaterThan(
      0,
    );
    const chats = (await emp().get('/checkout/chats').expect(200)).body;
    const c = chats.items.find((x: { userId: string }) => x.userId === client.userId);
    expect(c).toMatchObject({ clientName: 'Dilnoza', unread: 1 });
    expect(c.last.mine).toBe(false);

    // Another store sees nothing and cannot write to this client.
    const other = api.as(otherAdmin, otherId);
    expect((await other.get('/checkout/chats').expect(200)).body.items).toEqual([]);
    await other.get(`/checkout/chats/${client.userId}/messages`).expect(404);
    await other
      .post(`/checkout/chats/${client.userId}/messages`)
      .send({ body: 'Hello' })
      .expect(404);

    // Staff answer; the client sees it unread, then reads it.
    const thread = (await emp().get(`/checkout/chats/${client.userId}/messages`).expect(200)).body;
    expect(thread.client).toMatchObject({ name: 'Dilnoza', left: false });
    expect(thread.items.map((m: { body: string }) => m.body)).toEqual([
      'Do you have fresh lavash today?',
    ]);
    await emp().post(`/checkout/chats/${client.userId}/read`).expect(200);
    expect(
      (await emp().get('/checkout/chats').expect(200)).body.items.find(
        (x: { userId: string }) => x.userId === client.userId,
      ).unread,
    ).toBe(0);
    const reply = (
      await emp()
        .post(`/checkout/chats/${client.userId}/messages`)
        .send({ body: 'Yes, until 6 pm.' })
        .expect(201)
    ).body;
    expect(reply).toMatchObject({ mine: true, fromClient: false, senderName: staff.name });

    let mine = (await cl().get('/client/chats').expect(200)).body;
    expect(mine.items.find((x: { storeId: string }) => x.storeId === storeId).unread).toBe(1);
    const seen = (await cl().get(`/client/stores/${storeId}/messages`).expect(200)).body;
    expect(seen.items.map((m: { body: string; mine: boolean }) => [m.body, m.mine])).toEqual([
      ['Do you have fresh lavash today?', true],
      ['Yes, until 6 pm.', false],
    ]);
    // The client sees "the store", not which staff member wrote.
    expect(seen.items[1].senderName).toBeNull();
    await cl().post(`/client/stores/${storeId}/messages/read`).expect(200);
    mine = (await cl().get('/client/chats').expect(200)).body;
    expect(mine.unread).toBe(0);

    // Another client sees only their own conversation.
    const theirs = (await cl(client2).get(`/client/stores/${storeId}/messages`).expect(200)).body;
    expect(theirs.items).toEqual([]);

    // Staff cannot write to someone who is not a client of the store.
    await emp()
      .post(`/checkout/chats/${otherAdmin.userId}/messages`)
      .send({ body: 'Hi' })
      .expect(404);
  });
});

describe('points on purchases (decided 2026-12-10)', () => {
  it('a store turns points on; a paid purchase earns them, a refund takes them back', async () => {
    const current = (await adm().get('/checkout/settings').expect(200)).body.settings;
    const base = {
      bankName: current.bankName,
      accountNumber: current.accountNumber,
      accountHolder: current.accountHolder,
      autoApproveTransfers: false,
      autoApproveCoupons: false,
      passMinutes: current.passMinutes,
    };
    expect(current).toMatchObject({ pointsEnabled: false, pointsRate: 1 });
    await adm()
      .put('/checkout/settings')
      .send({ ...base, pointsEnabled: true, pointsRate: 50 })
      .expect(400);
    await emp()
      .put('/checkout/settings')
      .send({ ...base, pointsEnabled: true, pointsRate: 5 })
      .expect(403);
    const on = (
      await adm()
        .put('/checkout/settings')
        .send({ ...base, pointsEnabled: true, pointsRate: 5 })
        .expect(200)
    ).body.settings;
    expect(on).toMatchObject({ pointsEnabled: true, pointsRate: 5 });

    const startPoints = (await cl(client2).get(`/client/stores/${storeId}`).expect(200)).body.points
      .balance;
    await cl(client2)
      .post(`/client/stores/${storeId}/basket/lines`)
      .send({ productId: samsa })
      .expect(201);
    const id = (await cl(client2).post(`/client/stores/${storeId}/basket/pay`).send({}).expect(200))
      .body.purchase.id;
    await cl(client2)
      .post(`/client/purchases/${id}/sent`)
      .field('senderName', 'KIM TEST')
      .attach('proof', PNG, 'transfer.png')
      .expect(200);
    const paid = (
      await emp().post(`/checkout/purchases/${id}/review`).send({ decision: 'approve' }).expect(200)
    ).body.purchase;
    const earned = Math.floor((paid.transferAmount * 5) / 100);
    expect(earned).toBeGreaterThan(0);
    const seen = (await cl(client2).get(`/client/purchases/${id}`).expect(200)).body.purchase;
    expect(seen.points).toBe(earned);
    const page = (await cl(client2).get(`/client/stores/${storeId}`).expect(200)).body.points;
    expect(page).toMatchObject({ enabled: true, rate: 5, balance: startPoints + earned });
    expect(page.history[0]).toMatchObject({ kind: 'earn', amount: earned });

    // Admins add or take points with a reason; not below zero; staff and other stores cannot.
    const who = client2.userId;
    await emp()
      .post(`/checkout/clients/${who}/points-adjust`)
      .send({ amount: -1, reason: 'Used' })
      .expect(403);
    await adm()
      .post(`/checkout/clients/${who}/points-adjust`)
      .send({ amount: 0, reason: 'x' })
      .expect(400);
    await adm().post(`/checkout/clients/${who}/points-adjust`).send({ amount: 5 }).expect(400);
    await api
      .as(otherAdmin, otherId)
      .post(`/checkout/clients/${who}/points-adjust`)
      .send({ amount: 5, reason: 'x' })
      .expect(404);
    const short = await adm()
      .post(`/checkout/clients/${who}/points-adjust`)
      .send({ amount: -(startPoints + earned + 1), reason: 'Too many' })
      .expect(422);
    expect(short.body.error.code).toBe('POINTS_SHORT');
    const used = (
      await adm()
        .post(`/checkout/clients/${who}/points-adjust`)
        .send({ amount: -1, reason: 'Free tea' })
        .expect(200)
    ).body;
    expect(used.points).toBe(startPoints + earned - 1);
    const detail = (await adm().get(`/checkout/clients/${who}`).expect(200)).body;
    expect(detail.client.points).toBe(startPoints + earned - 1);
    expect(detail.pointHistory[0]).toMatchObject({
      kind: 'adjust',
      amount: -1,
      reason: 'Free tea',
    });

    // A refund takes back what the purchase earned.
    await adm().post(`/checkout/purchases/${id}/refund`).send({ reason: 'Stale' }).expect(200);
    const after = (await cl(client2).get(`/client/purchases/${id}`).expect(200)).body.purchase;
    expect(after.points).toBe(0);
    expect(
      (await cl(client2).get(`/client/stores/${storeId}`).expect(200)).body.points.balance,
    ).toBe(startPoints - 1);

    // Turned off: a new purchase earns nothing.
    await adm()
      .put('/checkout/settings')
      .send({ ...base, pointsEnabled: false })
      .expect(200);
  });
});

describe('weighed packs are separate lines (decided 2026-12-10)', () => {
  it('the same scale label scanned twice makes two lines; a pack can go but not be multiplied', async () => {
    const add = () =>
      cl(client2).post(`/client/stores/${storeId}/basket/lines`).send({ code: LABEL }).expect(201);
    await add();
    const b = (await add()).body.basket;
    const packs = b.lines.filter((l: { scaleLabel: string | null }) => l.scaleLabel === LABEL);
    expect(packs).toHaveLength(2);
    expect(packs.map((l: { quantity: number }) => l.quantity)).toEqual([1, 1]);
    const path = (id: string) => `/client/stores/${storeId}/basket/lines/${id}`;
    const plus = await cl(client2).patch(path(packs[0].id)).send({ quantity: 2 }).expect(400);
    expect(plus.body.error.fields.quantity).toBeDefined();
    for (const l of packs) await cl(client2).delete(path(l.id)).expect(200);
  });
});

describe('one barcode in any written form, and Cancel all (decided 2026-12-12)', () => {
  it('finds a UPC-A product read as EAN-13 with a 0 in front, and the other way round', async () => {
    const upc = await product('Apples', 6500, '711844120013');
    const ean = await product('Pears', 7000, '0049000028911');
    const lookup = (code: string) => cl().get(`/client/stores/${storeId}/barcodes/${code}`);
    expect((await lookup('0711844120013').expect(200)).body.productId).toBe(upc);
    expect((await lookup('711844120013').expect(200)).body.productId).toBe(upc);
    // Too short to be a shop barcode: matched only as written.
    await lookup('49000028911').expect(404);
    expect((await lookup('049000028911').expect(200)).body.productId).toBe(ean);
    // A wrong check digit is a misread, never another form of a real code.
    await lookup('0711844120014').expect(404);
    const b = (
      await cl(client2)
        .post(`/client/stores/${storeId}/basket/lines`)
        .send({ code: '0711844120013' })
        .expect(201)
    ).body.basket;
    expect(b.lines.map((l: { productId: string }) => l.productId)).toContain(upc);
  });

  it('Cancel all empties only the caller’s own open basket', async () => {
    await cl(client2)
      .post(`/client/stores/${storeId}/basket/lines`)
      .send({ code: LABEL })
      .expect(201);
    const mine = (await cl().get(`/client/stores/${storeId}/basket`).expect(200)).body.basket;
    const cleared = (await cl(client2).delete(`/client/stores/${storeId}/basket/lines`).expect(200))
      .body.basket;
    expect(cleared).toMatchObject({ lines: [], itemCount: 0, total: 0 });
    // Another client's basket is untouched.
    const after = (await cl().get(`/client/stores/${storeId}/basket`).expect(200)).body.basket;
    expect(after.total).toBe(mine.total);
    // Again with nothing in it: still an empty basket, not an error.
    await cl(client2).delete(`/client/stores/${storeId}/basket/lines`).expect(200);
    // Not a client of that store, a bad id, or no session.
    await cl(client2).delete(`/client/stores/${otherId}/basket/lines`).expect(404);
    await cl(client2).delete(`/client/stores/not-a-uuid/basket/lines`).expect(400);
    await api.http.delete(`/api/v1/client/stores/${storeId}/basket/lines`).expect(401);
  });

  it('gives the phone every barcode with its client price, priced or not', async () => {
    const priced = await product('Dates', 9900, '8802000000019');
    const unpriced = await product('Figs', null, '8803000000023');
    const items = (await cl().get(`/client/stores/${storeId}/scan-catalog`).expect(200)).body
      .items as { productId: string; price: number | null; barcodes: { code: string }[] }[];
    expect(items.find((i) => i.productId === priced)).toMatchObject({
      name: 'Dates',
      price: 9900,
      barcodes: [{ code: '8802000000019', unitsPerScan: 1 }],
    });
    expect(items.find((i) => i.productId === unpriced)).toMatchObject({ price: null });
    await cl(client2).get(`/client/stores/${otherId}/scan-catalog`).expect(404);
    await api.http.get(`/api/v1/client/stores/${storeId}/scan-catalog`).expect(401);
  });

  it('adds a scan sent again with the same key only once', async () => {
    const id = await product('Honey', 12000, '8805000000041');
    await cl(client2).delete(`/client/stores/${storeId}/basket/lines`).expect(200);
    const send = (key: string) =>
      cl(client2)
        .post(`/client/stores/${storeId}/basket/lines`)
        .set('Idempotency-Key', key)
        .send({ code: '8805000000041' })
        .expect(201);
    const qty = (b: { lines: { productId: string; quantity: number }[] }) =>
      b.lines.find((l) => l.productId === id)?.quantity;
    expect(qty((await send('scan-key-0001')).body.basket)).toBe(1);
    expect(qty((await send('scan-key-0001')).body.basket)).toBe(1);
    expect(qty((await send('scan-key-0002')).body.basket)).toBe(2);
    await cl(client2)
      .post(`/client/stores/${storeId}/basket/lines`)
      .set('Idempotency-Key', 'short')
      .send({ code: '8805000000041' })
      .expect(400);
    await cl(client2).delete(`/client/stores/${storeId}/basket/lines`).expect(200);
  });

  it('does not take payment for an item the store deleted after it was scanned', async () => {
    const id = await product('Olives', 4500, '8804000000037');
    await cl(client2).delete(`/client/stores/${storeId}/basket/lines`).expect(200);
    await cl(client2)
      .post(`/client/stores/${storeId}/basket/lines`)
      .send({ code: '8804000000037' })
      .expect(201);
    await asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.product.update({ where: { id }, data: { deletedAt: new Date() } }),
    );
    const res = await cl(client2)
      .post(`/client/stores/${storeId}/basket/pay`)
      .send({ couponAmount: 0 })
      .expect(422);
    expect(res.body.error.code).toBe('ITEM_GONE');
    const items = (await cl().get(`/client/stores/${storeId}/scan-catalog`).expect(200)).body
      .items as { productId: string }[];
    expect(items.some((i) => i.productId === id)).toBe(false);
    await cl(client2).delete(`/client/stores/${storeId}/basket/lines`).expect(200);
  });
});

describe('barcodes the store has not registered (decided 2026-12-12)', () => {
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
  const report = (s: Session, code: string, source = 'camera', photo = true, store = storeId) => {
    const req = cl(s)
      .post(`/client/stores/${store}/unregistered-scans`)
      .field('code', code)
      .field('source', source)
      .field('format', 'ean_13')
      .field(
        'details',
        JSON.stringify({
          forms: [code],
          sent: { code },
          answer: { status: 404, code: 'NOT_FOUND', message: 'Product not found.' },
        }),
      );
    return photo ? req.attach('photo', JPEG, 'scan.jpg') : req;
  };
  const list = async (status = 'open') =>
    (await adm().get(`/checkout/unregistered-scans?status=${status}`).expect(200)).body.reports as {
      id: string;
      code: string;
      status: string;
      scanCount: number;
      photos: string[];
      read: { format: string | null; source: string; answer: { status: number } | null };
      lastShopper: { name: string } | null;
      product: { id: string; name: string } | null;
    }[];
  const notices = () =>
    asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.notification.findMany({
        where: { organizationId: storeId, type: 'checkout.unregistered_scan' },
      }),
    );

  it('reports an unknown scan with its photo once; repeats raise the count, admins hear once', async () => {
    await report(client, '8807000000052').expect(202);
    let r = (await list()).find((x) => x.code === '8807000000052')!;
    expect(r).toMatchObject({
      status: 'open',
      scanCount: 1,
      lastShopper: { name: expect.any(String) },
    });
    expect(r.read).toMatchObject({ format: 'ean_13', source: 'camera', answer: { status: 404 } });
    expect(r.photos).toHaveLength(1);
    expect(r.photos[0]).toMatch(/files\/[0-9a-f-]{36}\.scan\./);
    const u = new URL(r.photos[0]!, 'http://x');
    await api.http.get(u.pathname + u.search).expect(200);

    // The same shopper again counts once; another shopper typing it raises the count.
    await report(client, '8807000000052').expect(202);
    await report(client2, '08807000000052', 'typed', false).expect(202);
    r = (await list()).find((x) => x.code === '08807000000052' || x.code === '8807000000052')!;
    expect(r).toMatchObject({ scanCount: 2, read: { source: 'typed' } });
    expect(r.photos).toHaveLength(1);

    const sent = (await notices()).filter(
      (n) => (n.payload as { reportId: string }).reportId === r.id,
    );
    expect(sent.map((n) => n.userId)).toEqual([owner.userId]);
  });

  it('ignores a barcode the store has, and a store the shopper has not joined', async () => {
    await report(client, '8801234567893').expect(202);
    expect((await list()).some((x) => x.code === '8801234567893')).toBe(false);
    await report(client, '8808000000068', 'camera', true, otherId).expect(404);
    await cl(client)
      .post(`/client/stores/${storeId}/unregistered-scans`)
      .field('code', 'x')
      .field('source', 'somewhere')
      .expect(400);
  });

  it('only the store’s admins see the reports', async () => {
    await emp().get('/checkout/unregistered-scans').expect(403);
    const other = (
      await api.as(otherAdmin, otherId).get('/checkout/unregistered-scans').expect(200)
    ).body.reports;
    expect(other).toEqual([]);
  });

  it('a dismissed report opens again on a new scan; a registered barcode closes it', async () => {
    await report(client, 'BOX-LABEL-1').expect(202);
    const r = (await list()).find((x) => x.code === 'BOX-LABEL-1')!;
    await adm().post(`/checkout/unregistered-scans/${r.id}/dismiss`).expect(200);
    await adm().post(`/checkout/unregistered-scans/${r.id}/dismiss`).expect(409);
    expect((await list('closed')).find((x) => x.id === r.id)).toMatchObject({
      status: 'dismissed',
    });
    await report(client2, 'BOX-LABEL-1').expect(202);
    expect((await list()).find((x) => x.id === r.id)).toMatchObject({
      status: 'open',
      scanCount: 1,
    });
    expect(
      (await notices()).filter((n) => (n.payload as { reportId: string }).reportId === r.id),
    ).toHaveLength(2);

    const id = await product('Box item', 1500, 'BOX-LABEL-1');
    expect((await list()).some((x) => x.id === r.id)).toBe(false);
    expect((await list('closed')).find((x) => x.id === r.id)).toMatchObject({
      status: 'registered',
      product: { id, name: 'Box item' },
    });
  });

  it('keeps the photos of a closed report for 30 days', async () => {
    await report(client, 'OLD-LABEL-1').expect(202);
    const r = (await list()).find((x) => x.code === 'OLD-LABEL-1')!;
    await adm().post(`/checkout/unregistered-scans/${r.id}/dismiss`).expect(200);
    const svc = app.get(UnregisteredScansService);
    await svc.removeOld(new Date(Date.now() + 29 * 86_400_000));
    expect((await list('closed')).find((x) => x.id === r.id)?.photos).toHaveLength(1);
    expect(await svc.removeOld(new Date(Date.now() + 31 * 86_400_000))).toBeGreaterThan(0);
    expect((await list('closed')).find((x) => x.id === r.id)?.photos).toEqual([]);
  });

  it('takes at most a set number of reports an hour from one shopper', async () => {
    const shopper = await signUp('Many Scans', '010-5555-0199');
    await cl(shopper).post(`/client/join/${storeId}/${token}`).send({}).expect(200);
    for (let i = 0; i <= SCANS_PER_HOUR; i++)
      await report(shopper, `MANY-${i}`, 'typed', false).expect(202);
    const mine = (await list()).filter((x) => x.code.startsWith('MANY-'));
    expect(mine).toHaveLength(SCANS_PER_HOUR);
  });

  it('a store admin can turn the reports off and on; off, nothing is kept', async () => {
    const now = (await adm().get('/checkout/settings').expect(200)).body.settings;
    expect(now.unregisteredReports).toBe(true);
    const save = (on: boolean) =>
      adm()
        .put('/checkout/settings')
        .send({
          bankName: now.bankName,
          accountNumber: now.accountNumber,
          accountHolder: now.accountHolder,
          autoApproveTransfers: now.autoApproveTransfers,
          passMinutes: now.passMinutes,
          unregisteredReports: on,
        })
        .expect(200);
    expect((await save(false)).body.settings.unregisteredReports).toBe(false);
    const catalog = async () =>
      (await cl().get(`/client/stores/${storeId}/scan-catalog`).expect(200)).body.reportUnknown;
    expect(await catalog()).toBe(false);
    await report(client, '8809000000070').expect(202);
    expect((await list()).some((x) => x.code === '8809000000070')).toBe(false);

    expect((await save(true)).body.settings.unregisteredReports).toBe(true);
    expect(await catalog()).toBe(true);
    await report(client, '8809000000070').expect(202);
    expect((await list()).some((x) => x.code === '8809000000070')).toBe(true);
  });
});

describe('transfer discount (decided 2026-12-18)', () => {
  const saleMoves = (purchaseId: string) =>
    asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.stockMovement.findMany({
        where: { refId: purchaseId },
        select: { unitPrice: true, quantity: true, refType: true },
      }),
    );

  it('admins set a percent; staff and bad values are refused; the change is audited', async () => {
    const now = (await adm().get('/checkout/settings').expect(200)).body.settings;
    expect(now.transferDiscount).toBe(0);
    const base = {
      bankName: now.bankName,
      accountNumber: now.accountNumber,
      accountHolder: now.accountHolder,
      autoApproveTransfers: false,
      passMinutes: now.passMinutes,
    };
    await emp()
      .put('/checkout/settings')
      .send({ ...base, transferDiscount: 5 })
      .expect(403);
    for (const bad of [31, -1, 3.333, '5']) {
      await adm()
        .put('/checkout/settings')
        .send({ ...base, transferDiscount: bad })
        .expect(400);
    }
    const saved = (
      await adm()
        .put('/checkout/settings')
        .send({ ...base, transferDiscount: 5 })
        .expect(200)
    ).body.settings;
    expect(saved.transferDiscount).toBe(5);
    // Left out keeps it.
    const kept = (await adm().put('/checkout/settings').send(base).expect(200)).body.settings;
    expect(kept.transferDiscount).toBe(5);
    // Another store is not touched.
    const other = (await api.as(otherAdmin, otherId).get('/checkout/settings').expect(200)).body
      .settings;
    expect(other.transferDiscount).toBe(0);
    const rows = await asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.auditLog.findMany({
        where: { organizationId: storeId, action: 'checkout_settings.update' },
        orderBy: { at: 'asc' },
      }),
    );
    expect(
      rows.some(
        (r) =>
          (r.before as { transferDiscount?: number } | null)?.transferDiscount === 0 &&
          (r.after as { transferDiscount?: number }).transferDiscount === 5,
      ),
    ).toBe(true);
  });

  it('takes the percent off the transfer part only, and books sales at what was paid', async () => {
    const page = (await cl(client2).get(`/client/stores/${storeId}`).expect(200)).body;
    expect(page.transferDiscount).toBe(5);
    const basket = (
      await cl(client2)
        .post(`/client/stores/${storeId}/basket/lines`)
        .send({ productId: samsa })
        .expect(201)
    ).body.basket;
    expect(basket).toMatchObject({ total: 3000, transferDiscount: 5 });
    const p = (await cl(client2).post(`/client/stores/${storeId}/basket/pay`).send({}).expect(200))
      .body.purchase;
    expect(p).toMatchObject({
      total: 3000,
      couponAmount: 0,
      transferAmount: 2850,
      transferDiscount: 150,
      transferDiscountRate: 5,
    });
    const audit = await auditFor(p.id, { organizationId: storeId, userId: owner.userId });
    expect(audit.find((r) => r.action === 'client_purchase.pay')?.after).toMatchObject({
      total: 3000,
      transfer: 2850,
      transferDiscount: 150,
    });
    await cl(client2)
      .post(`/client/purchases/${p.id}/sent`)
      .field('senderName', 'KIM TEST')
      .attach('proof', PNG, 'transfer.png')
      .expect(200);
    const paid = (
      await emp()
        .post(`/checkout/purchases/${p.id}/review`)
        .send({ decision: 'approve' })
        .expect(200)
    ).body.purchase;
    expect(paid).toMatchObject({ transferAmount: 2850, transferDiscount: 150 });
    expect(await saleMoves(p.id)).toEqual([
      { unitPrice: 2850, quantity: -1, refType: 'client_purchase' },
    ]);
    // A refund books the same price back, so the sales report nets to zero.
    await adm().post(`/checkout/purchases/${p.id}/refund`).send({ reason: 'Stale' }).expect(200);
    const moves = await saleMoves(p.id);
    expect(moves.map((m) => m.unitPrice)).toEqual([2850, 2850]);
  });

  it('a mixed payment: the coupon part is not discounted again', async () => {
    await adm()
      .post(`/checkout/clients/${client2.userId}/coupon-adjust`)
      .send({ amount: 3000, reason: 'Gift' })
      .expect(200);
    await cl(client2)
      .post(`/client/stores/${storeId}/basket/lines`)
      .send({ productId: samsa, quantity: 3 })
      .expect(201);
    const p = (
      await cl(client2)
        .post(`/client/stores/${storeId}/basket/pay`)
        .send({ couponAmount: 3000 })
        .expect(200)
    ).body.purchase;
    // 9,000 total: 3,000 coupon, then 5% off the 6,000 transfer part.
    expect(p).toMatchObject({ couponAmount: 3000, transferAmount: 5700, transferDiscount: 300 });
    // Cancelled before paying: the held coupon part comes back in full.
    await cl(client2).post(`/client/purchases/${p.id}/cancel`).expect(200);
  });

  it('turned off (0): the full transfer is asked again', async () => {
    const now = (await adm().get('/checkout/settings').expect(200)).body.settings;
    await adm()
      .put('/checkout/settings')
      .send({
        bankName: now.bankName,
        accountNumber: now.accountNumber,
        accountHolder: now.accountHolder,
        autoApproveTransfers: false,
        passMinutes: now.passMinutes,
        transferDiscount: 0,
      })
      .expect(200);
    await cl()
      .post(`/client/stores/${storeId}/basket/lines`)
      .send({ productId: samsa })
      .expect(201);
    const p = (await cl().post(`/client/stores/${storeId}/basket/pay`).send({}).expect(200)).body
      .purchase;
    expect(p).toMatchObject({ transferAmount: 3000, transferDiscount: 0, transferDiscountRate: 0 });
  });
});

describe('Transfer speaker (decided 2026-12-18)', () => {
  let link: string;
  const pub = () => api.http;
  const tokenOf = (path: string) => path.replace('/speaker/', '');

  it('admins make the link; staff and other stores cannot; it is audited', async () => {
    await emp().get('/checkout/speaker').expect(403);
    await emp().post('/checkout/speaker/link').expect(403);
    await api.http.get('/api/v1/checkout/speaker').expect(401);
    const none = (await adm().get('/checkout/speaker').expect(200)).body;
    expect(none).toMatchObject({ path: null, notices: [], noticeMinutes: 15, version: 0 });
    const made = (await adm().post('/checkout/speaker/link').expect(200)).body;
    expect(made.path).toMatch(/^\/speaker\/[A-Za-z0-9_-]{38}$/);
    link = tokenOf(made.path);
    // Another store sees its own (none), never this one.
    const other = (await api.as(otherAdmin, otherId).get('/checkout/speaker').expect(200)).body;
    expect(other.path).toBeNull();
    const rows = await asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.auditLog.findMany({ where: { organizationId: storeId, entity: 'transfer_speaker' } }),
    );
    expect(rows.map((r) => r.action)).toContain('transfer_speaker.link_made');
  });

  it('the page opens without sign-in; a wrong link answers 404', async () => {
    const page = (await pub().get(`/api/v1/public/speaker/${link}`).expect(200)).body;
    expect(page).toMatchObject({ store: 'Halal Mart', notices: [], noticeMinutes: 15 });
    expect(typeof page.now).toBe('string');
    await pub().get('/api/v1/public/speaker/nope').expect(404);
    const forged = Buffer.concat([
      Buffer.from(otherId.replace(/-/g, ''), 'hex'),
      Buffer.from(link, 'base64url').subarray(16),
    ]).toString('base64url');
    await pub().get(`/api/v1/public/speaker/${forged}`).expect(404);
  });

  it('a received transfer comes with the first name, amount and the customer language', async () => {
    await cl(client2).patch('/me').send({ locale: 'uz' }).expect(200);
    const before = (await pub().get(`/api/v1/public/speaker/${link}/transfers`).expect(200)).body;
    await cl(client2)
      .post(`/client/stores/${storeId}/basket/lines`)
      .send({ productId: samsa })
      .expect(201);
    const p = (await cl(client2).post(`/client/stores/${storeId}/basket/pay`).send({}).expect(200))
      .body.purchase;
    await cl(client2)
      .post(`/client/purchases/${p.id}/sent`)
      .field('senderName', 'BEKZOD')
      .attach('proof', PNG, 'transfer.png')
      .expect(200);
    // Not yet received: nothing to say.
    const waiting = (
      await pub()
        .get(`/api/v1/public/speaker/${link}/transfers`)
        .query({ after: before.now })
        .expect(200)
    ).body;
    expect(waiting.transfers.find((t: { id: string }) => t.id === p.id)).toBeUndefined();
    await emp()
      .post(`/checkout/purchases/${p.id}/review`)
      .send({ decision: 'approve' })
      .expect(200);
    const got = (
      await pub()
        .get(`/api/v1/public/speaker/${link}/transfers`)
        .query({ after: before.now })
        .expect(200)
    ).body;
    expect(got.transfers).toContainEqual(
      expect.objectContaining({
        id: p.id,
        firstName: 'Bekzod',
        locale: 'uz',
        amount: p.transferAmount,
      }),
    );
    // Asked again from its time: said once.
    const again = (
      await pub()
        .get(`/api/v1/public/speaker/${link}/transfers`)
        .query({ after: got.now })
        .expect(200)
    ).body;
    expect(again.transfers.find((t: { id: string }) => t.id === p.id)).toBeUndefined();
    // Nothing else about the customer leaves the store.
    const one = got.transfers.find((t: { id: string }) => t.id === p.id);
    expect(Object.keys(one).sort()).toEqual(['amount', 'at', 'firstName', 'id', 'locale']);
    await pub()
      .get(`/api/v1/public/speaker/${link}/transfers`)
      .query({ after: 'yesterday' })
      .expect(400);
  });

  it('notices are saved from the page or the app, validated, versioned and audited', async () => {
    const notices = [
      { text: 'Fresh samsa every morning at 9.', locale: 'en' },
      { text: 'Har kuni ertalab soat 9 da yangi somsa.', locale: 'uz' },
    ];
    for (const bad of [
      { notices: [{ text: '', locale: 'en' }], noticeMinutes: 15, version: 1 },
      { notices: [{ text: 'x', locale: 'fr' }], noticeMinutes: 15, version: 1 },
      { notices: [{ text: 'x'.repeat(301), locale: 'en' }], noticeMinutes: 15, version: 1 },
      { notices: [], noticeMinutes: 0, version: 1 },
      { notices: Array(11).fill({ text: 'x', locale: 'en' }), noticeMinutes: 15, version: 1 },
    ]) {
      await pub().put(`/api/v1/public/speaker/${link}/notices`).send(bad).expect(400);
    }
    const v = (await pub().get(`/api/v1/public/speaker/${link}`).expect(200)).body.version;
    const saved = (
      await pub()
        .put(`/api/v1/public/speaker/${link}/notices`)
        .send({ notices, noticeMinutes: 10, version: v })
        .expect(200)
    ).body;
    expect(saved).toMatchObject({ notices, noticeMinutes: 10, version: v + 1 });
    // A stale page is told to reload, not overwritten.
    await pub()
      .put(`/api/v1/public/speaker/${link}/notices`)
      .send({ notices: [], noticeMinutes: 10, version: v })
      .expect(409);
    await emp()
      .put('/checkout/speaker/notices')
      .send({ notices: [], noticeMinutes: 10, version: v + 1 })
      .expect(403);
    const app2 = (
      await adm()
        .put('/checkout/speaker/notices')
        .send({ notices: notices.slice(0, 1), noticeMinutes: 20, version: v + 1 })
        .expect(200)
    ).body;
    expect(app2).toMatchObject({ noticeMinutes: 20, notices: notices.slice(0, 1) });
    const rows = await asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.auditLog.findMany({
        where: { organizationId: storeId, action: 'transfer_speaker.notices' },
        orderBy: { at: 'asc' },
      }),
    );
    expect(rows.map((r) => (r.after as { via: string }).via)).toEqual(['speaker_link', 'app']);
  });

  it('a new link stops the old one, and Turn off stops the page', async () => {
    const fresh = (await adm().post('/checkout/speaker/link').expect(200)).body;
    await pub().get(`/api/v1/public/speaker/${link}`).expect(404);
    await pub()
      .get(`/api/v1/public/speaker/${tokenOf(fresh.path)}`)
      .expect(200);
    const off = (await adm().post('/checkout/speaker/link/off').expect(200)).body;
    expect(off.path).toBeNull();
    expect(off.noticeMinutes).toBe(20);
    await pub()
      .get(`/api/v1/public/speaker/${tokenOf(fresh.path)}/transfers`)
      .expect(404);
  });
});
