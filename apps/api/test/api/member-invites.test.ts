/**
 * Decided 2026-12-12 (owner): Add by email on the Staff page. An email with an account is added
 * at once; one without gets an emailed one-time invite link that joins whoever signs up or in
 * with that same email. Only owners add or invite admins.
 */
import { createHash } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MailService } from '../../src/mail/mail.service';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

let app: INestApplication;
let api: Api;
let w: World;
let n = 0;

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

const newEmail = () => `invitee.${++n}.${Date.now()}@test.local`;

/** The link in the last invite email, and its one-time code. */
function lastInvite() {
  const mail = app.get(MailService).outbox.at(-1)!;
  const match = /\/join\?org=([0-9a-f-]{36})&invite=([\w-]+)/.exec(mail.text);
  return { mail, org: match?.[1], token: match?.[2] ?? '' };
}

async function signUp(email: string, name = 'Invited Person'): Promise<Session> {
  const res = await api.http
    .post('/api/v1/auth/register')
    .send({ name, email, password: 'Password123!' })
    .expect(201);
  return {
    userId: res.body.user.id,
    email,
    name,
    accessToken: res.body.tokens.accessToken,
    refreshToken: res.body.tokens.refreshToken,
  };
}

const invite = (session: Session, orgId: string, email: string, role: 'admin' | 'employee') =>
  api.as(session, orgId).post('/members/invite').send({ email, role });

const accept = (session: Session, orgId: string, token: string) =>
  api.as(session).post(`/organizations/${orgId}/invites/accept`).send({ token });

/** The error code of an accept that is refused (422). */
const refused = async (session: Session, orgId: string, token: string) =>
  (await accept(session, orgId, token).expect(422)).body.error.code as string;

describe('POST /members/invite', () => {
  it('emails a one-time link to an email without an account; only its hash is stored', async () => {
    const email = newEmail();
    const res = await invite(w.a.admin, w.a.id, email, 'admin').expect(201);
    expect(res.body).toEqual({
      result: 'invited',
      member: null,
      invite: {
        id: expect.any(String),
        email,
        role: 'admin',
        manager: false,
        invitedBy: w.a.admin.userId,
        expiresAt: expect.any(String),
        createdAt: expect.any(String),
        version: 1,
      },
    });
    const days = (Date.parse(res.body.invite.expiresAt) - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(14);

    const { mail, org, token } = lastInvite();
    expect(mail.to).toBe(email);
    expect(org).toBe(w.a.id);
    expect(token.length).toBeGreaterThanOrEqual(16);
    const row = await asOwner({ organizationId: w.a.id, userId: null }, (tx) =>
      tx.organizationInvite.findUniqueOrThrow({ where: { id: res.body.invite.id } }),
    );
    expect(row.tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(JSON.stringify(row)).not.toContain(token);

    const list = await api.as(w.a.admin, w.a.id).get('/members/invites').expect(200);
    expect(list.body.items.map((i: { id: string }) => i.id)).toContain(res.body.invite.id);

    const audit = await auditFor(res.body.invite.id, {
      organizationId: w.a.id,
      userId: w.a.admin.userId,
    });
    expect(audit.map((a) => a.action)).toEqual(['organization_invite.create']);
    expect(JSON.stringify(audit)).not.toContain(token);
  });

  it('adds an email that already has an account at once, and tells them', async () => {
    const person = await api.register('Existing Person');
    const res = await invite(w.a.admin, w.a.id, person.email, 'employee').expect(201);
    expect(res.body).toMatchObject({
      result: 'added',
      invite: null,
      member: { role: 'employee', status: 'active', user: { id: person.userId } },
    });
    expect(app.get(MailService).outbox.at(-1)).toMatchObject({
      to: person.email,
      subject: expect.stringContaining('added'),
    });
  });

  it('lets an admin who is not an owner add employees, but not admins', async () => {
    const second = await api.register('Second Admin');
    await api
      .as(w.b.admin, w.b.id)
      .post('/members')
      .send({ email: second.email, role: 'admin' })
      .expect(201);
    await invite(second, w.b.id, newEmail(), 'admin').expect(403);
    await invite(second, w.b.id, newEmail(), 'employee').expect(201);
  });

  it('is forbidden to employees and answers 404 for another organization', async () => {
    await invite(w.a.employee, w.a.id, newEmail(), 'employee').expect(403);
    await invite(w.a.admin, w.b.id, newEmail(), 'employee').expect(404);
    await api.as(w.a.employee, w.a.id).get('/members/invites').expect(403);
  });

  it('refuses a bad email or role (400)', async () => {
    await invite(w.a.admin, w.a.id, 'not-an-email', 'employee').expect(400);
    await api
      .as(w.a.admin, w.a.id)
      .post('/members/invite')
      .send({ email: newEmail(), role: 'owner' })
      .expect(400);
  });
});

describe('POST /organizations/:id/invites/accept', () => {
  it('joins with the invite’s role when signed in with the invited email, once', async () => {
    const email = newEmail();
    await invite(w.a.admin, w.a.id, email, 'admin').expect(201);
    const { token } = lastInvite();

    const stranger = await api.register('Someone Else');
    expect(await refused(stranger, w.a.id, token)).toBe('INVITE_OTHER_EMAIL');

    const person = await signUp(email);
    // The code only works for its own organization.
    expect(await refused(person, w.b.id, token)).toBe('INVITE_INVALID');

    const res = await accept(person, w.a.id, token).expect(200);
    expect(res.body).toEqual({
      organization: { id: w.a.id, name: expect.any(String), type: 'provider' },
      membership: { id: expect.any(String), role: 'admin', status: 'active' },
    });
    const members = await api.as(w.a.admin, w.a.id).get('/members').expect(200);
    expect(members.body.items.map((m: { user: { id: string } }) => m.user.id)).toContain(
      person.userId,
    );
    expect(await refused(person, w.a.id, token)).toBe('INVITE_INVALID');
    const list = await api.as(w.a.admin, w.a.id).get('/members/invites').expect(200);
    expect(list.body.items.map((i: { email: string }) => i.email)).not.toContain(email);

    const audit = await asOwner({ organizationId: w.a.id, userId: null }, (tx) =>
      tx.auditLog.findMany({ where: { organizationId: w.a.id, actorId: person.userId } }),
    );
    expect(audit.map((a) => a.action).sort()).toEqual([
      'membership.create',
      'organization_invite.accept',
    ]);
  });

  it('approves the person’s own waiting request to join', async () => {
    const email = newEmail();
    await invite(w.a.admin, w.a.id, email, 'employee').expect(201);
    const { token } = lastInvite();
    const person = await signUp(email);
    await api.as(person).post(`/organizations/${w.a.id}/applications`).expect(201);
    const res = await accept(person, w.a.id, token).expect(200);
    expect(res.body.membership).toMatchObject({ role: 'employee', status: 'active' });
  });

  it('stops an earlier link when the same email is invited again', async () => {
    const email = newEmail();
    await invite(w.a.admin, w.a.id, email, 'employee').expect(201);
    const first = lastInvite().token;
    await invite(w.a.admin, w.a.id, email, 'employee').expect(201);
    const second = lastInvite().token;
    const person = await signUp(email);
    expect(await refused(person, w.a.id, first)).toBe('INVITE_INVALID');
    await accept(person, w.a.id, second).expect(200);
  });

  it('does not work once expired', async () => {
    const email = newEmail();
    const res = await invite(w.a.admin, w.a.id, email, 'employee').expect(201);
    const { token } = lastInvite();
    await asOwner({ organizationId: w.a.id, userId: null }, (tx) =>
      tx.organizationInvite.update({
        where: { id: res.body.invite.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      }),
    );
    const person = await signUp(email);
    expect(await refused(person, w.a.id, token)).toBe('INVITE_INVALID');
  });

  it('refuses a malformed code (400)', async () => {
    const person = await api.register('Code Typist');
    await accept(person, w.a.id, 'short').expect(400);
  });
});

describe('POST /members/invites/:id/revoke', () => {
  it('cancels an invite and its link; only owners cancel an admin invite', async () => {
    const second = await api.register('Another Admin');
    await api
      .as(w.a.admin, w.a.id)
      .post('/members')
      .send({ email: second.email, role: 'admin' })
      .expect(201);

    const email = newEmail();
    const res = await invite(w.a.admin, w.a.id, email, 'admin').expect(201);
    const { token } = lastInvite();
    const id = res.body.invite.id as string;

    await api.as(second, w.a.id).post(`/members/invites/${id}/revoke`).expect(403);
    await api.as(w.a.admin, w.b.id).post(`/members/invites/${id}/revoke`).expect(404);
    const revoked = await api
      .as(w.a.admin, w.a.id)
      .post(`/members/invites/${id}/revoke`)
      .expect(200);
    expect(revoked.body).toMatchObject({ id, version: 2 });
    await api.as(w.a.admin, w.a.id).post(`/members/invites/${id}/revoke`).expect(409);

    const person = await signUp(email);
    expect(await refused(person, w.a.id, token)).toBe('INVITE_INVALID');
    const audit = await auditFor(id, { organizationId: w.a.id, userId: w.a.admin.userId });
    expect(audit.map((a) => a.action)).toEqual([
      'organization_invite.create',
      'organization_invite.revoke',
    ]);
  });
});
