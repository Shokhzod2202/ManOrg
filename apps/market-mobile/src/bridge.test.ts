import { describe, expect, it } from 'vitest';
import { cleanCode, deliverScript, parseMessage } from './bridge';

const WEB = 'https://store.haydar.store';

describe('phone app bridge', () => {
  it('takes a scan request from our own site only', () => {
    expect(parseMessage('{"type":"scan"}', `${WEB}/app/inventory`, WEB)).toEqual({ type: 'scan' });
    expect(parseMessage('{"type":"scan"}', 'https://evil.example/app', WEB)).toBeNull();
    expect(parseMessage('not json', `${WEB}/app`, WEB)).toBeNull();
    expect(parseMessage('{"type":"other"}', `${WEB}/app`, WEB)).toBeNull();
  });

  it('passes on barcodes only', () => {
    expect(cleanCode(' 8801234567890 ')).toBe('8801234567890');
    expect(cleanCode('</script><script>alert(1)')).toBeNull();
    expect(cleanCode('12')).toBeNull();
  });

  it('hands the code to the page as data, not code', () => {
    expect(deliverScript('8801234567890')).toContain('"8801234567890"');
  });
});
