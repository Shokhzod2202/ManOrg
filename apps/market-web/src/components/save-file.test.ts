import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveFile } from './invoices';

afterEach(() => vi.unstubAllGlobals());

describe('saveFile on a phone (decided 2026-12-15)', () => {
  it('shares the PDF alone, so the share sheet "Copy" copies the file, not its name', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    vi.stubGlobal('navigator', { canShare: () => true, share });
    const file = new File(['%PDF-1.4'], 'INV-1.pdf', { type: 'application/pdf' });
    await saveFile(file);
    expect(share).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith({ files: [file] });
  });

  it('is given to the Haydar Systems app, which opens the share sheet', async () => {
    const postMessage = vi.fn();
    vi.stubGlobal('window', { __HAYDAR_APP__: true, ReactNativeWebView: { postMessage } });
    await saveFile(new File(['hello'], 'a.txt', { type: 'text/plain' }));
    expect(JSON.parse(postMessage.mock.calls[0]![0] as string)).toEqual({
      type: 'file',
      name: 'a.txt',
      mime: 'text/plain',
      base64: btoa('hello'),
    });
  });
});
