/** Decided 2026-12-30: the hourly check really orders and cancels, and never outside its test organizations. */
import { type INestApplication } from '@nestjs/common';
import { type AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../src/common/time';
import { Api, createTestApp, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

let app: INestApplication;
let api: Api;
let robot: Session;
let person: Session;
let url: string;
let storeId: string;
let supplierId: string;
let itemId: string;
let healthCheck: (o: Record<string, unknown>) => Promise<void>;
const said: string[] = [];

const run = (who: Session, more: object = {}) =>
  healthCheck({
    url,
    email: who.email,
    password: 'Password123!',
    log: (line: string) => said.push(line),
    ...more,
  });
const orders = () =>
  asOwner({ organizationId: supplierId, userId: null }, (tx) =>
    tx.order.findMany({ where: { organizationId: supplierId }, orderBy: { createdAt: 'asc' } }),
  );
const pair = async (who: Session, store: string, supplier: string) => {
  const s = await api.createOrganization(who, store, 'contractor');
  const d = await api.createOrganization(who, supplier, 'distributor');
  await asOwner({ organizationId: d, userId: who.userId }, (tx) =>
    tx.contractorLink.create({
      data: {
        organizationId: d,
        contractorOrgId: s,
        status: 'approved',
        requestedById: who.userId,
        cutoffDaysBefore: 0,
        cutoffTime: '23:59',
      },
    }),
  );
  return [s, d] as const;
};

beforeAll(async () => {
  const script = pathToFileURL(resolve(process.cwd(), '../../scripts/health-check.mjs')).href;
  ({ healthCheck } = (await import(script)) as { healthCheck: typeof healthCheck });
  await resetDatabase();
  app = await createTestApp();
  await app.listen(0, '127.0.0.1');
  url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  api = new Api(app);
  robot = await api.register('Robot');
  person = await api.register('Real Person');
  [storeId, supplierId] = await pair(robot, 'Health check store', 'Health check supplier');
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('the hourly health check', () => {
  it('says which step failed', async () => {
    await expect(run(robot)).rejects.toThrow('place an order: the test distributor has no product');
    await expect(run(robot, { password: 'wrong' })).rejects.toThrow('sign in: answered 401');
    await expect(run(robot, { pages: ['/nowhere'] })).rejects.toThrow(
      'page /nowhere: answered 404',
    );
    expect(await orders()).toEqual([]);
  });

  it('places an order, sees it at the distributor and cancels it, again and again', async () => {
    itemId = (
      await api
        .as(robot, supplierId)
        .post('/market/products')
        .send({ name: 'Test item', anchorPrice: 1000 })
        .expect(201)
    ).body.id;
    await run(robot);
    await run(robot);
    expect((await orders()).map((o) => o.status)).toEqual(['cancelled', 'cancelled']);
  });

  it('clears an order that an interrupted check left', async () => {
    await api
      .as(robot, storeId)
      .post('/orders')
      .send({
        providerId: supplierId,
        deliveryDate: addDays(localDate('Asia/Seoul'), 14),
        lines: [{ productId: itemId, quantity: 1 }],
      })
      .expect(201);
    await run(robot);
    expect((await orders()).filter((o) => o.status === 'placed')).toEqual([]);
  });

  it('never orders for a real business', async () => {
    await pair(person, 'Shohona Mart', 'Health check supplier 2');
    await expect(run(person)).rejects.toThrow('must have a name that starts with "Health check"');
    const extra = await api.createOrganization(robot, 'Real Mart', 'contractor');
    const before = (await orders()).length;
    await expect(run(robot)).rejects.toThrow('one test store and one test distributor');
    expect((await orders()).length).toBe(before);
    expect(extra).toBeTruthy();
  });

  it('prints steps only, no names, addresses or tokens', () => {
    const all = said.join('\n');
    expect(all).toContain('cancel it');
    for (const secret of [robot.email, url, storeId, 'Test item', 'Bearer'])
      expect(all).not.toContain(secret);
  });
});
