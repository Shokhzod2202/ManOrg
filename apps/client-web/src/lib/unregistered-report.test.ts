import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ApiError } from './api';
import {
  forgetReports,
  reportDetails,
  reportForm,
  reportUnregistered,
  type ReportSend,
  SAME_CODE_MS,
  setReportsAllowed,
  TYPED,
  unregisteredAnswer,
} from './unregistered-report';

const notFound = new ApiError(404, 'NOT_FOUND', 'Product not found.');
const offline = () => new ApiError(0, 'NETWORK', 'No connection');
const noWait = async () => undefined;

beforeEach(() => {
  setReportsAllowed('s', true);
  setReportsAllowed('t', true);
});
afterEach(() => forgetReports());

describe('barcodes the store has not registered go to its admins (decided 2026-12-12)', () => {
  it('starts a report only on the server saying the product is not there', () => {
    expect(unregisteredAnswer(notFound)).toBe(true);
    expect(unregisteredAnswer(new ApiError(404, 'NOT_FOUND', 'Store not found.'))).toBe(false);
    expect(unregisteredAnswer(new ApiError(422, 'NO_PRICE', 'No price'))).toBe(false);
    expect(unregisteredAnswer(offline())).toBe(false);
    expect(unregisteredAnswer(new Error('x'))).toBe(false);
  });

  it('says what was read, the forms looked up, what was sent and the answer', () => {
    const d = JSON.parse(reportDetails('0711844120013', { code: '0711844120013' }, notFound));
    expect(d).toEqual({
      forms: ['0711844120013', '711844120013'],
      sent: { code: '0711844120013' },
      answer: { status: 404, code: 'NOT_FOUND', message: 'Product not found.' },
    });
  });

  it('sends the photo with a camera read and a safe format name', () => {
    const photo = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' });
    const f = reportForm(' 123 ', { source: 'camera', format: 'EAN-13' }, '{}', photo);
    expect(f.get('code')).toBe('123');
    expect(f.get('source')).toBe('camera');
    expect(f.get('format')).toBe('EAN-13');
    expect(f.get('photo')).toBeInstanceOf(Blob);
    const typed = reportForm('123', { source: 'typed', format: 'a b/c' }, '{}', null);
    expect(typed.get('format')).toBe('a_b_c');
    expect(typed.get('photo')).toBeNull();
  });

  it('sends quietly, tries again without a connection, and never throws', async () => {
    const paths: string[] = [];
    let calls = 0;
    const send: ReportSend = async (path) => {
      calls += 1;
      paths.push(path);
      if (calls < 3) throw offline();
      return { received: true };
    };
    const ok = await reportUnregistered('s', '0007', TYPED, notFound, { send, wait: noWait });
    expect(ok).toBe(true);
    expect(calls).toBe(3);
    expect(paths[0]).toBe('/client/stores/s/unregistered-scans');

    const refuse: ReportSend = async () => {
      throw new ApiError(400, 'VALIDATION_FAILED', 'bad');
    };
    expect(await reportUnregistered('s', '0008', TYPED, notFound, { send: refuse })).toBe(false);
    const broken = { source: 'camera' as const, format: null, photo: () => Promise.reject(1) };
    let got: FormData | null = null;
    const keep: ReportSend = async (_p, body) => {
      got = body;
    };
    expect(await reportUnregistered('s', '0009', broken, notFound, { send: keep })).toBe(true);
    expect((got as FormData | null)?.get('photo')).toBeNull();
  });

  it('reports the same code at the same store once in ten minutes from one phone', async () => {
    let calls = 0;
    const send: ReportSend = async () => {
      calls += 1;
    };
    let now = 1_000_000;
    const opts = { send, now: () => now };
    expect(await reportUnregistered('s', '0711844120013', TYPED, notFound, opts)).toBe(true);
    expect(await reportUnregistered('s', '711844120013', TYPED, notFound, opts)).toBe(false);
    expect(await reportUnregistered('t', '711844120013', TYPED, notFound, opts)).toBe(true);
    now += SAME_CODE_MS + 1;
    expect(await reportUnregistered('s', '711844120013', TYPED, notFound, opts)).toBe(true);
    expect(calls).toBe(3);
  });

  it('sends nothing for a store whose admins turned the reports off, or not known yet', async () => {
    let calls = 0;
    const send: ReportSend = async () => {
      calls += 1;
    };
    setReportsAllowed('s', false);
    expect(await reportUnregistered('s', '0007', TYPED, notFound, { send })).toBe(false);
    expect(await reportUnregistered('unknown', '0007', TYPED, notFound, { send })).toBe(false);
    expect(calls).toBe(0);
  });
});
