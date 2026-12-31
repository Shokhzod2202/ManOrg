import { Controller, Get, Header } from '@nestjs/common';
import { Public } from '../common/request-context';
import { env } from '../config/env';
import { Errors } from '../common/errors';

/**
 * The addresses each app opens instead of the browser. HayPay: store posters and message links.
 * HAYDAR SYSTEMS: links in messages to staff, and join links, on both websites. The same paths are
 * in each app's app.json.
 */
const HAYPAY = { id: 'store.haydar.haypay', paths: ['/client/join/*', '/client/app/*'] };
const SYSTEMS = {
  id: 'store.haydar.systems',
  paths: ['/app', '/app/*', '/join', '/bakery/app', '/bakery/app/*', '/bakery/join'],
};

/**
 * Decided 2026-12-29 (owner, native apps plan): a store's QR poster opens the HayPay app when it is
 * installed, and a link to staff opens HAYDAR SYSTEMS. Apple and Google only allow it when the
 * website names the app, with the company's team ID and the app's signing fingerprint. All are public
 * values, set once the store accounts exist; until then the links open the website, as today.
 */
@Controller()
export class AppLinksController {
  private readonly team = env().APPLE_TEAM_ID;
  /** An Android app is named only once its own fingerprint is known. */
  private readonly signed = [
    { id: HAYPAY.id, prints: env().HAYPAY_ANDROID_CERT_SHA256 },
    { id: SYSTEMS.id, prints: env().SYSTEMS_ANDROID_CERT_SHA256 },
  ].filter((a) => a.prints.length);

  /** iPhone (Universal Links). */
  @Get('.well-known/apple-app-site-association')
  @Public()
  @Header('Content-Type', 'application/json')
  @Header('Cache-Control', 'public, max-age=3600')
  apple() {
    const team = this.team;
    if (!team) throw Errors.notFound('App links');
    return {
      applinks: {
        details: [HAYPAY, SYSTEMS].map((a) => ({
          appIDs: [`${team}.${a.id}`],
          components: a.paths.map((p) => ({ '/': p })),
        })),
      },
      webcredentials: { apps: [HAYPAY, SYSTEMS].map((a) => `${team}.${a.id}`) },
    };
  }

  /** Android (App Links). The paths are in the app itself. */
  @Get('.well-known/assetlinks.json')
  @Public()
  @Header('Cache-Control', 'public, max-age=3600')
  android() {
    if (!this.signed.length) throw Errors.notFound('App links');
    return this.signed.map((a) => ({
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: a.id,
        sha256_cert_fingerprints: a.prints,
      },
    }));
  }
}
