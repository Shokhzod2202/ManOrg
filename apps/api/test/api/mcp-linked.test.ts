/**
 * Decided 2026-12-08 (owner): one ChatGPT or Claude connection for several businesses. The owner
 * ticks the businesses on the consent screen; each gets its own connection under its own rules
 * and row-level security, and every tool names the business it acts in. Removing the connection
 * in one business leaves the others working; the app disconnecting ends all of them.
 */
import { type INestApplication } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, createTestApp, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

let app: INestApplication;
let api: Api;
let owner: Session;
let stranger: Session;
let storeId: string;
let distId: string;
let bakeryId: string;
let foreignId: string;
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';

const http = () => request(app.getHttpServer());
const verifier = () => randomBytes(32).toString('base64url');
const challenge = (v: string) => createHash('sha256').update(v).digest('base64url');

let rpcId = 0;
function rpc(token: string, method: string, params?: object) {
  rpcId += 1;
  return http()
    .post('/api/v1/mcp')
    .set('Authorization', `Bearer ${token}`)
    .send({ jsonrpc: '2.0', id: rpcId, method, ...(params ? { params } : {}) });
}
const call = (token: string, name: string, args: object = {}) =>
  rpc(token, 'tools/call', { name, arguments: args });
const text = (res: request.Response) => res.body.result.content[0].text as string;

async function register() {
  return (
    await http()
      .post('/api/v1/oauth/register')
      .send({ client_name: 'Claude', redirect_uris: [REDIRECT] })
      .expect(201)
  ).body as { client_id: string };
}

function consent(client: string, v: string, organizationIds: string[], header = storeId) {
  return api
    .as(owner, header)
    .post('/oauth/authorize')
    .send({
      clientId: client,
      redirectUri: REDIRECT,
      codeChallenge: challenge(v),
      codeChallengeMethod: 'S256',
      access: 'write',
      organizationIds,
    });
}

async function connectAll() {
  const client = await register();
  const v = verifier();
  const ok = await consent(client.client_id, v, [storeId, distId, bakeryId]).expect(201);
  const code = new URL(ok.body.redirectTo).searchParams.get('code')!;
  const tokens = await http()
    .post('/api/v1/oauth/token')
    .type('form')
    .send({
      grant_type: 'authorization_code',
      code,
      code_verifier: v,
      redirect_uri: REDIRECT,
      client_id: client.client_id,
    })
    .expect(200);
  return { client, ...(tokens.body as { access_token: string; refresh_token: string }) };
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  owner = await api.register('Owner Of Three');
  storeId = await api.createOrganization(owner, 'Halal Mart', 'contractor');
  distId = await api.createOrganization(owner, 'Wholesalers', 'distributor');
  bakeryId = await api.createOrganization(owner, 'Bakery', 'provider');
  stranger = await api.register('Someone Else');
  foreignId = await api.createOrganization(stranger, 'Not Yours', 'distributor');
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('consent for several businesses', () => {
  it('only businesses you own, and the header business must be one of them', async () => {
    const client = await register();
    await consent(client.client_id, verifier(), [storeId, foreignId]).expect(403);
    await consent(client.client_id, verifier(), [distId, bakeryId]).expect(400);
    await consent(client.client_id, verifier(), [storeId, storeId]).expect(400);
  });
});

describe('a linked connection', () => {
  let c: Awaited<ReturnType<typeof connectAll>>;
  beforeAll(async () => {
    c = await connectAll();
  });

  it('gets its own token kinds', () => {
    expect(c.access_token).toMatch(/^mol_/);
    expect(c.refresh_token).toMatch(/^mos_/);
  });

  it('lists the tools of every business, each naming the business', async () => {
    const init = await rpc(c.access_token, 'initialize', { protocolVersion: '2025-06-18' });
    expect(init.body.result.instructions).toMatch(/3 businesses/);
    const tools = (await rpc(c.access_token, 'tools/list').expect(200)).body.result.tools as {
      name: string;
      inputSchema: { required?: string[] };
    }[];
    const names = tools.map((t) => t.name);
    // A store's and a distributor's tools together.
    expect(names).toEqual(expect.arrayContaining(['list_suppliers', 'list_customers']));
    expect(names).not.toContain('delete_product');
    for (const t of tools) {
      if (t.name === 'whoami')
        expect(t.inputSchema.required ?? []).not.toContain('organization_id');
      else expect(t.inputSchema.required).toContain('organization_id');
    }
  });

  it('whoami lists every business', async () => {
    const who = JSON.parse(text(await call(c.access_token, 'whoami').expect(200)));
    expect(
      who.organizations.map((o: { organization: { id: string } }) => o.organization.id),
    ).toEqual([storeId, distId, bakeryId]);
  });

  it('acts in the business it names, and only there', async () => {
    const made = await call(c.access_token, 'create_product', {
      organization_id: distId,
      name: 'Linked rice',
    }).expect(200);
    expect(made.body.result.isError).toBe(false);
    const inDist = await api.as(owner, distId).get('/market/products?q=Linked').expect(200);
    expect(inDist.body.items.map((p: { name: string }) => p.name)).toContain('Linked rice');
    const inStore = await api.as(owner, storeId).get('/market/products?q=Linked').expect(200);
    expect(inStore.body.items).toEqual([]);
    // Logged in the distributor's audit log, not the store's.
    const logs = (orgId: string) =>
      asOwner({ organizationId: orgId, userId: owner.userId }, (tx) =>
        tx.auditLog.findMany({ where: { organizationId: orgId, action: 'mcp.tool_call' } }),
      );
    const distCalls = await logs(distId);
    expect(distCalls.some((r) => (r.after as { tool: string }).tool === 'create_product')).toBe(
      true,
    );
    const storeCalls = await logs(storeId);
    expect(storeCalls.some((r) => (r.after as { tool: string }).tool === 'create_product')).toBe(
      false,
    );
  });

  it('asks which business when none or a wrong one is named', async () => {
    const none = await call(c.access_token, 'list_products', {}).expect(200);
    expect(none.body.result.isError).toBe(true);
    expect(text(none)).toMatch(/organization_id/);
    const foreign = await call(c.access_token, 'list_products', {
      organization_id: foreignId,
    }).expect(200);
    expect(foreign.body.result.isError).toBe(true);
    // A store-only tool in the distributor.
    const wrong = await call(c.access_token, 'list_suppliers', { organization_id: distId });
    expect(wrong.body.result.isError).toBe(true);
    expect(text(wrong)).toMatch(/does not work for Wholesalers/);
  });

  it('works straight through the API with the business in the header', async () => {
    const get = (org?: string) => {
      const r = http().get('/api/v1/agent/whoami').set('Authorization', `Bearer ${c.access_token}`);
      return org ? r.set('X-Organization-Id', org) : r;
    };
    expect((await get(distId).expect(200)).body.organization.id).toBe(distId);
    await get(foreignId).expect(403);
    await get().expect(400);
    await http()
      .delete(`/api/v1/market/products/${randomBytesUuid()}`)
      .set('Authorization', `Bearer ${c.access_token}`)
      .set('X-Organization-Id', distId)
      .expect((r) => expect([403, 404]).toContain(r.status));
  });

  it('refresh tokens rotate', async () => {
    const next = await http()
      .post('/api/v1/oauth/token')
      .type('form')
      .send({
        grant_type: 'refresh_token',
        refresh_token: c.refresh_token,
        client_id: c.client.client_id,
      })
      .expect(200);
    expect(next.body.access_token).toMatch(/^mol_/);
    await http()
      .post('/api/v1/oauth/token')
      .type('form')
      .send({
        grant_type: 'refresh_token',
        refresh_token: c.refresh_token,
        client_id: c.client.client_id,
      })
      .expect(400);
    c = { ...c, ...next.body };
  });

  it('removed in one business, it keeps working in the others', async () => {
    const keys = await api.as(owner, storeId).get('/agent-keys').expect(200);
    const mine = keys.body.items.filter((k: { kind: string }) => k.kind === 'oauth');
    expect(mine).toHaveLength(1);
    await api.as(owner, storeId).delete(`/agent-keys/${mine[0].id}`).expect(204);
    const who = JSON.parse(text(await call(c.access_token, 'whoami').expect(200)));
    expect(who.organizations).toHaveLength(2);
    const inStore = await call(c.access_token, 'list_products', { organization_id: storeId });
    expect(inStore.body.result.isError).toBe(true);
    const inDist = await call(c.access_token, 'list_products', { organization_id: distId });
    expect(inDist.body.result.isError).toBe(false);
  });

  it('the app disconnecting ends it in every business', async () => {
    await http()
      .post('/api/v1/oauth/revoke')
      .type('form')
      .send({ token: c.refresh_token, client_id: c.client.client_id })
      .expect(200);
    await rpc(c.access_token, 'ping').expect(401);
    for (const org of [distId, bakeryId]) {
      const keys = await api.as(owner, org).get('/agent-keys').expect(200);
      expect(keys.body.items.filter((k: { kind: string }) => k.kind === 'oauth')).toEqual([]);
    }
  });
});

function randomBytesUuid() {
  const h = randomBytes(16).toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20)}`;
}
