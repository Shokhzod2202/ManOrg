/**
 * Decided 2026-12-29 (owner, native apps plan): a stock change a phone sends again after a broken
 * connection is counted once. Without a key everything works as before.
 */
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let storeId: string;
let otherStoreId: string;
let product: string;

const send = (path: string, body: object, key?: string, store = storeId) => {
  const r = api.as(admin, store).post(`/market/stock/${path}`);
  return (key ? r.set('Idempotency-Key', key) : r).send(body);
};
const onHand = async () => {
  const list = (await api.as(admin, storeId).get('/market/stock').expect(200)).body.items;
  return (
    list.find((r: { productId: string }) => r.productId === product) as
      { onHand: number } | undefined
  )?.onHand;
};
const line = (quantity: number) => ({ lines: [{ productId: product, quantity }] });

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Once Admin');
  storeId = await api.createOrganization(admin, 'Once Mart', 'contractor');
  otherStoreId = await api.createOrganization(admin, 'Second Mart', 'contractor');
  product = (
    await api
      .as(admin, storeId)
      .post('/market/products')
      .send({ name: 'Tea', anchorPrice: 1000 })
      .expect(201)
  ).body.id;
});
afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('a stock change sent twice', () => {
  it('is counted once for stock in, sold and a count, with the same answer', async () => {
    const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
    const first = (await send('receive', line(10), a).expect(200)).body;
    expect((await send('receive', line(10), a).expect(200)).body).toEqual(first);
    expect(await onHand()).toBe(10);

    const sold = (await send('out', { kind: 'sale', ...line(3) }, b).expect(200)).body;
    expect((await send('out', { ...line(3), kind: 'sale' }, b).expect(200)).body).toEqual(sold);
    expect(await onHand()).toBe(7);

    const count = { lines: [{ productId: product, counted: 5 }] };
    const counted = (await send('count', count, c).expect(200)).body;
    await send('receive', line(1)).expect(200);
    // Sent again later: the count is not applied over what came in since.
    expect((await send('count', count, c).expect(200)).body).toEqual(counted);
    expect(await onHand()).toBe(6);
  });

  it('is counted once also when both arrive at the same moment', async () => {
    const before = (await onHand())!;
    const key = randomUUID();
    const both = await Promise.all([1, 2, 3].map(() => send('receive', line(4), key)));
    expect(both.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await onHand()).toBe(before + 4);
  });

  it('without a key, or with a new one, is a new change', async () => {
    const before = (await onHand())!;
    await send('receive', line(1)).expect(200);
    await send('receive', line(1)).expect(200);
    await send('receive', line(1), randomUUID()).expect(200);
    expect(await onHand()).toBe(before + 3);
  });

  it('that failed may be tried again with its key', async () => {
    const key = randomUUID();
    await send('receive', { lines: [{ productId: randomUUID(), quantity: 1 }] }, key).expect(400);
    const saved = await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
      tx.requestKey.count({ where: { key } }),
    );
    expect(saved).toBe(0);
    await send('receive', line(1), key).expect(200);
  });
});

describe('a key', () => {
  it('used for a different change is refused', async () => {
    const before = await onHand();
    const key = randomUUID();
    await send('receive', line(2), key).expect(200);
    const other = await send('receive', line(20), key).expect(409);
    expect(other.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    await send('out', { kind: 'waste', ...line(2) }, key).expect(409);
    expect(await onHand()).toBe(before! + 2);
  });
  it('must be 8 to 100 characters', async () => {
    const r = await send('receive', line(1), 'short').expect(400);
    expect(r.body.error.code).toBe('INVALID_IDEMPOTENCY_KEY');
  });
  it('belongs to one organization', async () => {
    const key = randomUUID();
    await send('receive', line(1), key).expect(200);
    // The other store does not know this item: it is told so, not given the first store's answer.
    await send('receive', line(1), key, otherStoreId).expect(400);
  });
});
