/** Store platform M0: the system admin console API and its database guard rails. */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { appDb, asApp, disconnectDatabases, ownerDb, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let stranger: Session;
let storeOwner: Session;
let storeId: string;
let distributorId: string;

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Platform Admin');
  stranger = await api.register('Stranger');
  storeOwner = await api.register('Store Owner');
  storeId = await api.createOrganization(storeOwner, 'Halal Corner', 'contractor');
  distributorId = await api.createOrganization(storeOwner, 'Seoul Wholesale', 'distributor');
  await ownerDb().$executeRaw`INSERT INTO platform_admins (user_id) VALUES (${admin.userId}::uuid)`;
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('distributor organizations (M0)', () => {
  it('can be created and show in the owner’s organizations', async () => {
    const me = await api.as(storeOwner).get('/me').expect(200);
    const types = me.body.memberships.map(
      (m: { organization: { type: string } }) => m.organization.type,
    );
    expect(types.sort()).toEqual(['contractor', 'distributor']);
  });
});

describe('/platform-admin', () => {
  it('is 404 for a person who is not a system admin', async () => {
    await api.as(stranger).get('/platform-admin/me').expect(404);
    await api.as(storeOwner).get('/platform-admin/organizations').expect(404);
    await api.as(stranger).get(`/platform-admin/organizations/${storeId}`).expect(404);
  });

  it('is 401 without a token', async () => {
    await api.http.get('/api/v1/platform-admin/me').expect(401);
  });

  it('shows the admin, the overview and every organization', async () => {
    const me = await api.as(admin).get('/platform-admin/me').expect(200);
    expect(me.body).toMatchObject({ userId: admin.userId, role: 'owner' });
    const overview = await api.as(admin).get('/platform-admin/overview').expect(200);
    expect(overview.body.organizations).toEqual({ provider: 0, contractor: 1, distributor: 1 });
    expect(overview.body).toMatchObject({ newOrganizations30d: 2, suspended: 0 });
    const list = await api.as(admin).get('/platform-admin/organizations').expect(200);
    expect(list.body.items.map((o: { typeLabel: string }) => o.typeLabel).sort()).toEqual([
      'Distributor',
      'Store',
    ]);
    const only = await api
      .as(admin)
      .get('/platform-admin/organizations?type=distributor')
      .expect(200);
    expect(only.body.items).toHaveLength(1);
    expect(only.body.items[0]).toMatchObject({
      id: distributorId,
      activeMembers: 1,
      owner: { id: storeOwner.userId },
    });
  });

  it('opens an organization and an account, and logs each view', async () => {
    const org = await api.as(admin).get(`/platform-admin/organizations/${storeId}`).expect(200);
    expect(org.body.members).toHaveLength(1);
    expect(org.body.members[0]).toMatchObject({ role: 'admin', owner: true });
    const user = await api.as(admin).get(`/platform-admin/users/${storeOwner.userId}`).expect(200);
    expect(user.body).toMatchObject({ hasPassword: true, telegramLinked: false });
    expect(user.body).not.toHaveProperty('passwordHash');
    expect(user.body.memberships).toHaveLength(2);
    const log = await api.as(admin).get('/platform-admin/access-log').expect(200);
    expect(log.body.items.map((e: { action: string }) => e.action)).toEqual([
      'user.view',
      'organization.view',
    ]);
    const forOrg = await api
      .as(admin)
      .get(`/platform-admin/access-log?organization_id=${storeId}`)
      .expect(200);
    expect(forOrg.body.items).toHaveLength(1);
  });

  it('lists accounts and finds them by email', async () => {
    const res = await api
      .as(admin)
      .get(`/platform-admin/users?q=${encodeURIComponent(stranger.email)}`)
      .expect(200);
    expect(res.body.items.map((u: { id: string }) => u.id)).toEqual([stranger.userId]);
  });

  it('stops working when the admin row is revoked', async () => {
    await ownerDb()
      .$executeRaw`UPDATE platform_admins SET revoked_at = now() WHERE user_id = ${admin.userId}::uuid`;
    await api.as(admin).get('/platform-admin/me').expect(404);
    await ownerDb()
      .$executeRaw`UPDATE platform_admins SET revoked_at = NULL WHERE user_id = ${admin.userId}::uuid`;
  });
});

describe('database guard rails', () => {
  const ctx = () => ({ organizationId: null, userId: admin.userId });

  it('the app role cannot make anyone a system admin', async () => {
    await expect(
      appDb().$executeRaw`INSERT INTO platform_admins (user_id) VALUES (${stranger.userId}::uuid)`,
    ).rejects.toThrow();
  });

  it('a system admin outside admin mode sees only their own memberships', async () => {
    const rows = await asApp(ctx(), (tx) => tx.membership.findMany());
    expect(rows).toEqual([]);
  });

  it('admin mode needs an admin row, not just the setting', async () => {
    const rows = await asApp({ organizationId: null, userId: stranger.userId }, async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.platform_admin', 'on', true)`;
      return tx.membership.findMany();
    });
    expect(rows).toEqual([]);
  });

  it('the access log is append-only for the app role', async () => {
    await expect(
      asApp(ctx(), async (tx) => {
        await tx.$queryRaw`SELECT set_config('app.platform_admin', 'on', true)`;
        await tx.platformAccessLog.deleteMany({});
      }),
    ).rejects.toThrow();
  });
});
