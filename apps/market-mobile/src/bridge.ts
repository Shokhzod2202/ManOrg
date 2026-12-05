/**
 * The bridge between store.haydar.store and the phone app, kept pure so it is tested without a
 * phone. The page asks for a scan; the app answers with the code it read.
 */
export type BridgeMessage = { type: 'scan' };

/** Same scheme, host and port: a page from anywhere else cannot ask for the camera. */
export function sameSite(pageUrl: string, webUrl: string): boolean {
  try {
    return new URL(pageUrl).origin === new URL(webUrl).origin;
  } catch {
    return false;
  }
}

export function parseMessage(data: string, pageUrl: string, webUrl: string): BridgeMessage | null {
  if (!sameSite(pageUrl, webUrl)) return null;
  try {
    const m = JSON.parse(data) as { type?: unknown } | null;
    return m?.type === 'scan' ? { type: 'scan' } : null;
  } catch {
    return null;
  }
}

/** Barcodes are short runs of letters, digits and a few marks; anything else is not sent. */
export function cleanCode(raw: string): string | null {
  const code = raw.trim();
  return /^[0-9A-Za-z\-.]{4,64}$/.test(code) ? code : null;
}

/** Script the app runs in the page to hand over a scanned code (see market-web Scanner). */
export function deliverScript(code: string): string {
  return `window.dispatchEvent(new CustomEvent('haydar:barcode', { detail: ${JSON.stringify(code)} })); true;`;
}
