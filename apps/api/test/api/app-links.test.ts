import { type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { envIssues } from '../../src/config/env';
import { createTestApp } from '../helpers/app';
import { disconnectDatabases } from '../helpers/db';

const apps: INestApplication[] = [];
const get = async (vars: Record<string, string>, path: string) => {
  const app = await createTestApp(vars);
  apps.push(app);
  return request(app.getHttpServer()).get(`/api/v1/.well-known/${path}`);
};
const PRINT = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, '0')).join(':');

afterAll(async () => {
  await Promise.all(apps.map((a) => a.close()));
  await disconnectDatabases();
});

describe('links that open the phone apps (native apps plan)', () => {
  it('are off until the store accounts exist', async () => {
    const off = {
      APPLE_TEAM_ID: '',
      HAYPAY_ANDROID_CERT_SHA256: '',
      SYSTEMS_ANDROID_CERT_SHA256: '',
    };
    expect((await get(off, 'apple-app-site-association')).status).toBe(404);
    expect((await get(off, 'assetlinks.json')).status).toBe(404);
  });

  it('name each app and only its own addresses, without signing in', async () => {
    const on = { APPLE_TEAM_ID: 'ABCDE12345', HAYPAY_ANDROID_CERT_SHA256: ` ${PRINT} ` };
    const apple = await get(on, 'apple-app-site-association');
    expect(apple.status).toBe(200);
    expect(apple.headers['content-type']).toContain('application/json');
    expect(apple.body.applinks.details).toEqual([
      {
        appIDs: ['ABCDE12345.store.haydar.haypay'],
        components: [{ '/': '/client/join/*' }, { '/': '/client/app/*' }],
      },
      {
        appIDs: ['ABCDE12345.store.haydar.systems'],
        components: [
          { '/': '/app' },
          { '/': '/app/*' },
          { '/': '/join' },
          { '/': '/bakery/app' },
          { '/': '/bakery/app/*' },
          { '/': '/bakery/join' },
        ],
      },
    ]);
    expect(apple.body.webcredentials.apps).toHaveLength(2);
    const android = await get(on, 'assetlinks.json');
    expect(android.body).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'store.haydar.haypay',
          sha256_cert_fingerprints: [PRINT.toUpperCase()],
        },
      },
    ]);
  });

  it('name an Android app only once its own fingerprint is known', async () => {
    const both = { HAYPAY_ANDROID_CERT_SHA256: PRINT, SYSTEMS_ANDROID_CERT_SHA256: PRINT };
    const names = async (vars: Record<string, string>) =>
      (await get(vars, 'assetlinks.json')).body.map(
        (x: { target: { package_name: string } }) => x.target.package_name,
      );
    expect(await names(both)).toEqual(['store.haydar.haypay', 'store.haydar.systems']);
    expect(await names({ ...both, HAYPAY_ANDROID_CERT_SHA256: '' })).toEqual([
      'store.haydar.systems',
    ]);
  });

  it('refuse a mistyped value at startup, by name only', () => {
    const base = process.env as Record<string, string>;
    expect(envIssues({ ...base, HAYPAY_ANDROID_CERT_SHA256: 'AA:BB' }).join()).toContain(
      'HAYPAY_ANDROID_CERT_SHA256',
    );
    expect(envIssues({ ...base, SYSTEMS_ANDROID_CERT_SHA256: 'AA' }).join()).toContain(
      'SYSTEMS_ANDROID_CERT_SHA256',
    );
    expect(envIssues({ ...base, APPLE_TEAM_ID: 'x' })).toContain('APPLE_TEAM_ID');
  });
});
