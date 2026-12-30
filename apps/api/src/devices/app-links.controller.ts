import { Controller, Get, Header } from '@nestjs/common';
import { Public } from '../common/request-context';
import { env } from '../config/env';
import { Errors } from '../common/errors';

/** The addresses the HayPay app opens instead of the browser: store posters and message links. */
const HAYPAY = { id: 'store.haydar.haypay', paths: ['/client/join/*', '/client/app/*'] };

/**
 * Decided 2026-12-29 (owner, native apps plan): a store's QR poster opens the HayPay app when it is
 * installed. Apple and Google only allow it when the website names the app, with the company's team
 * ID and the app's signing fingerprint. Both are public values, set once the store accounts exist;
 * until then the links open the website, as today.
 */
@Controller()
export class AppLinksController {
  private readonly team = env().APPLE_TEAM_ID;
  private readonly prints = env().HAYPAY_ANDROID_CERT_SHA256;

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
        details: [
          { appIDs: [`${team}.${HAYPAY.id}`], components: HAYPAY.paths.map((p) => ({ '/': p })) },
        ],
      },
      webcredentials: { apps: [`${team}.${HAYPAY.id}`] },
    };
  }

  /** Android (App Links). The paths are in the app itself. */
  @Get('.well-known/assetlinks.json')
  @Public()
  @Header('Cache-Control', 'public, max-age=3600')
  android() {
    if (!this.prints.length) throw Errors.notFound('App links');
    return [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: HAYPAY.id,
          sha256_cert_fingerprints: this.prints,
        },
      },
    ];
  }
}
