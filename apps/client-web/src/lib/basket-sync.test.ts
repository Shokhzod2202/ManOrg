import { afterEach, describe, expect, it } from 'vitest';
import { ApiError } from './api';
import {
  addScan,
  dropWaiting,
  type Send,
  sendWaiting,
  transient,
  waitingScans,
  withRetries,
} from './basket-sync';
import type { Basket } from './types';

const basket = (n: number): { basket: Basket } => ({
  basket: { id: 'b', storeId: 's', total: n * 1000, itemCount: n, lines: [] },
});
const offline = () => new ApiError(0, 'NETWORK', 'No connection');
const noDelays: number[] = [0, 0];

afterEach(() => {
  dropWaiting('s');
  dropWaiting('t');
});

describe('scans when the connection is poor (decided 2026-12-12)', () => {
  it('counts only "no answer" as worth sending again', () => {
    expect(transient(offline())).toBe(true);
    expect(transient(new ApiError(503, 'ERROR', 'busy'))).toBe(true);
    expect(transient(new ApiError(404, 'ERROR', 'page'))).toBe(true);
    expect(transient(new TypeError('Failed to fetch'))).toBe(true);
    expect(transient(new ApiError(404, 'NOT_FOUND', 'Product not found.'))).toBe(false);
    expect(transient(new ApiError(422, 'NO_PRICE', 'No price'))).toBe(false);
  });

  it('sends again quietly, and stops at a real answer', async () => {
    let calls = 0;
    const waits: number[] = [];
    const ok = await withRetries(
      async () => {
        calls += 1;
        if (calls < 3) throw offline();
        return 'ok';
      },
      [500, 1500],
      async (ms) => void waits.push(ms),
    );
    expect(ok).toBe('ok');
    expect(waits).toEqual([500, 1500]);
    calls = 0;
    await expect(
      withRetries(async () => {
        calls += 1;
        throw new ApiError(404, 'NOT_FOUND', 'Product not found.');
      }, noDelays),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(calls).toBe(1);
  });

  it('keeps a scan as Checking with no connection, then adds it with the same key', async () => {
    const keys: string[] = [];
    let online = false;
    const send: Send = async (_body, key) => {
      keys.push(key);
      if (!online) throw offline();
      return basket(1);
    };
    const first = await addScan(
      's',
      { code: '711844120013' },
      { name: 'Apples', price: 6500 },
      send,
      noDelays,
    );
    expect(first).toEqual({ kind: 'waiting' });
    expect(waitingScans('s')).toMatchObject([{ name: 'Apples', price: 6500 }]);
    // A later scan waits behind it, so the order stays as scanned.
    expect(await addScan('s', { code: '0007' }, null, send, noDelays)).toEqual({ kind: 'waiting' });
    expect(waitingScans('s')).toHaveLength(2);

    online = true;
    const answers: string[] = [];
    await sendWaiting(
      's',
      (scan, outcome) => answers.push(`${scan.name}:${outcome.kind}`),
      send,
      noDelays,
    );
    expect(answers).toEqual(['Apples:added', 'null:added']);
    expect(waitingScans('s')).toEqual([]);
    // Every try of the first scan used one key, so the server adds it once.
    const firstKey = keys[0]!;
    expect(keys.filter((k) => k === firstKey).length).toBe(4);
  });

  it('drops a waiting scan the server refuses, and stops at one still without an answer', async () => {
    let mode: 'off' | 'on' = 'off';
    const send: Send = async (body) => {
      if (mode === 'off') throw offline();
      if ('code' in body && body.code === 'bad')
        throw new ApiError(404, 'NOT_FOUND', 'Product not found.');
      if ('code' in body && body.code === 'later') throw offline();
      return basket(1);
    };
    await addScan('t', { code: 'bad' }, null, send, noDelays);
    await addScan('t', { code: 'later' }, null, send, noDelays);
    mode = 'on';
    const answers: string[] = [];
    await sendWaiting('t', (_s, o) => answers.push(o.kind), send, noDelays);
    expect(answers).toEqual(['refused']);
    expect(waitingScans('t')).toHaveLength(1);
  });

  it('answers at once when the server is reachable', async () => {
    const send: Send = async () => basket(2);
    expect(await addScan('s', { productId: 'p', quantity: 1 }, null, send, noDelays)).toEqual({
      kind: 'added',
      basket: basket(2).basket,
    });
    expect(
      await addScan(
        's',
        { code: 'x' },
        null,
        async () => {
          throw new ApiError(422, 'NO_PRICE', 'No price');
        },
        noDelays,
      ),
    ).toMatchObject({ kind: 'refused' });
    expect(waitingScans('s')).toEqual([]);
  });
});
